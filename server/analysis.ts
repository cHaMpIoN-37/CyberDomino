import { randomUUID } from 'node:crypto';
import type {
  EcosystemStats,
  GraphLink,
  GraphNode,
  MitigationRecommendation,
  RiskLevel,
  SBOMAnalysis,
  SimulationResult,
  VulnerabilityFinding,
} from '../src/types';
import type { ParsedSBOM, SBOMComponent } from './sbom';
import { logFailure } from './logger';

const OSV_CACHE_TTL_MS = 15 * 60 * 1000;
const OSV_REQUEST_TIMEOUT_MS = 4000;
const OSV_MAX_ATTEMPTS = 3;
const MAX_OSV_PACKAGES = 500;
const OSV_BATCH_SIZE = 100;
const osvCache = new Map<string, { expiresAt: number; vulnerabilities: Record<string, unknown>[] }>();

export interface OsvCache {
  getOsvCacheBatch(purls: string[]): Promise<Map<string, Record<string, unknown>[]>>;
  setOsvCacheBatch(
    entries: Array<{ purl: string; vulnerabilities: Record<string, unknown>[] }>,
    ttlMs: number,
  ): Promise<void>;
}

export interface AnalysisServices {
  osvApiUrl?: string;
  osvTimeoutMs?: number;
  cache?: OsvCache;
  onOsvStatus?: (status: 'up' | 'down') => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const stringValue = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const stringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const validScore = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10
    ? value
    : null;

const severityWeight = (severity: string | null): number => {
  switch (severity?.toUpperCase()) {
    case 'CRITICAL':
      return 90;
    case 'HIGH':
      return 75;
    case 'MODERATE':
    case 'MEDIUM':
      return 50;
    case 'LOW':
      return 25;
    default:
      return 35;
  }
};

const riskLevel = (score: number, assessed: boolean): RiskLevel => {
  if (!assessed) return 'UNKNOWN';
  if (score >= 85) return 'CRITICAL';
  if (score >= 70) return 'HIGH';
  if (score >= 40) return 'MEDIUM';
  return 'LOW';
};

const asOsvPurl = (purl: string | null, version: string): string | null => {
  if (!purl?.startsWith('pkg:') || purl.length > 2048 || version === 'UNKNOWN') return null;
  const [base, suffix = ''] = purl.match(/^([^?#]*)(.*)$/)!.slice(1);
  const lastSegment = base.slice(base.lastIndexOf('/') + 1);
  const versioned = lastSegment.includes('@')
    ? base
    : `${base}@${encodeURIComponent(version)}`;
  return versioned.length <= 2048 ? `${versioned}${suffix}` : null;
};

const parseOsvVulnerability = (
  vulnerability: Record<string, unknown>,
  component: SBOMComponent,
  nodeId: string,
): VulnerabilityFinding | null => {
  const id = stringValue(vulnerability.id);
  if (!id) return null;
  const database = isRecord(vulnerability.database_specific)
    ? vulnerability.database_specific
    : {};
  const severity = stringValue(database.severity) || null;
  const cvss = validScore(database.cvss_score) ?? validScore(database.cvss);
  const references = Array.isArray(vulnerability.references)
    ? vulnerability.references
        .filter(isRecord)
        .map((reference) => stringValue(reference.url))
        .filter((url) => /^https?:\/\//i.test(url))
    : [];
  const affected = Array.isArray(vulnerability.affected)
    ? vulnerability.affected.filter(isRecord)
    : [];
  const fixedVersions = affected.flatMap((entry) => {
    const ranges = Array.isArray(entry.ranges) ? entry.ranges.filter(isRecord) : [];
    return ranges.flatMap((range) => {
      const events = Array.isArray(range.events) ? range.events.filter(isRecord) : [];
      return events.map((event) => stringValue(event.fixed)).filter(Boolean);
    });
  });
  return {
    id,
    packageId: nodeId,
    packageName: component.name,
    packageVersion: component.version,
    source: 'OSV',
    severity,
    cvss,
    summary: stringValue(vulnerability.summary) || stringValue(vulnerability.details),
    aliases: stringArray(vulnerability.aliases),
    references: [...new Set(references)],
    fixedVersions: [...new Set(fixedVersions)],
  };
};

interface OsvEnrichment {
  findings: VulnerabilityFinding[];
  checkedNodeIds: Set<string>;
  packagesChecked: number;
  packagesFailed: number;
  packagesSkipped: number;
  batchesAttempted: number;
  failedBatches: number;
  failureReason: 'upstream_unavailable' | 'partial_upstream_failure' | null;
}

class OsvResponseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs = 0,
  ) {
    super(message);
  }
}

const retryDelay = (attempt: number, retryAfterMs: number): number =>
  Math.min(1500, retryAfterMs || 200 * 2 ** (attempt - 1));

const fetchOsvBatch = async (
  purls: string[],
  endpoint: string,
  timeoutMs: number,
): Promise<Array<Record<string, unknown>[]>> => {
  for (let attempt = 1; attempt <= OSV_MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          queries: purls.map((purl) => ({ package: { purl } })),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        const retryAfter = response.headers.get('retry-after');
        let retryAfterMs = retryAfter && /^\d+$/.test(retryAfter)
          ? Number(retryAfter) * 1000
          : 0;
        if (retryAfter && !/^\d+$/.test(retryAfter)) {
          const date = Date.parse(retryAfter);
          if (Number.isFinite(date)) retryAfterMs = Math.max(0, date - Date.now());
        }
        throw new OsvResponseError(
          `OSV returned HTTP ${response.status}.`,
          retryable ? response.status : 0,
          retryAfterMs,
        );
      }
      const payload: unknown = await response.json();
      if (!isRecord(payload) || !Array.isArray(payload.results) || payload.results.length !== purls.length) {
        throw new OsvResponseError('OSV returned an invalid batch response.', 0);
      }
      return payload.results.map((result) =>
        isRecord(result) && Array.isArray(result.vulns)
          ? result.vulns.filter(isRecord)
          : [],
      );
    } catch (error) {
      const canRetry =
        attempt < OSV_MAX_ATTEMPTS &&
        (!(error instanceof OsvResponseError) || error.status !== 0);
      if (!canRetry) throw error;
      const delay = error instanceof OsvResponseError
        ? retryDelay(attempt, error.retryAfterMs)
        : retryDelay(attempt, 0);
      await new Promise((resolve) => setTimeout(resolve, delay));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error('OSV request attempts were exhausted.');
};

const enrichWithOsv = async (
  components: SBOMComponent[],
  refToNodeId: Map<string, string>,
  services: AnalysisServices,
  rootRefs: ReadonlySet<string>,
): Promise<OsvEnrichment> => {
  const findings: VulnerabilityFinding[] = [];
  const checkedNodeIds = new Set<string>();
  const byPurl = new Map<string, Array<{ component: SBOMComponent; nodeId: string }>>();
  let packagesSkipped = 0;

  for (const component of components) {
    if (rootRefs.has(component.ref)) continue;
    const nodeId = refToNodeId.get(component.ref);
    if (!nodeId) continue;
    const purl = asOsvPurl(component.purl, component.version);
    if (!purl) {
      packagesSkipped += 1;
      continue;
    }
    checkedNodeIds.add(nodeId);
    const entries = byPurl.get(purl) ?? [];
    entries.push({ component, nodeId });
    byPurl.set(purl, entries);
  }

  const purls = [...byPurl.keys()];
  const activePurls = purls.slice(0, MAX_OSV_PACKAGES);
  if (purls.length > activePurls.length) packagesSkipped += purls.length - activePurls.length;

  const pending: string[] = [];
  let packagesChecked = 0;
  const cachedResults = services.cache
    ? await services.cache.getOsvCacheBatch(activePurls)
    : new Map<string, Record<string, unknown>[]>();
  for (const purl of activePurls) {
    const entry = osvCache.get(purl);
    const cached = services.cache
      ? cachedResults.get(purl) || null
      : entry && entry.expiresAt > Date.now()
        ? entry.vulnerabilities
        : null;
    if (!services.cache && entry && entry.expiresAt <= Date.now()) osvCache.delete(purl);
    if (cached) {
      packagesChecked += 1;
      for (const { component, nodeId } of byPurl.get(purl) || []) {
        checkedNodeIds.add(nodeId);
        for (const vulnerability of cached) {
          const finding = parseOsvVulnerability(vulnerability, component, nodeId);
          if (finding) findings.push(finding);
        }
      }
    } else {
      pending.push(purl);
    }
  }

  const batches: string[][] = [];
  for (let index = 0; index < pending.length; index += OSV_BATCH_SIZE) {
    batches.push(pending.slice(index, index + OSV_BATCH_SIZE));
  }
  const results = await Promise.all(
    batches.map(async (batch) => {
      try {
        const vulns = await fetchOsvBatch(
          batch,
          services.osvApiUrl || 'https://api.osv.dev/v1/querybatch',
          services.osvTimeoutMs || OSV_REQUEST_TIMEOUT_MS,
        );
        return { batch, vulns, ok: true };
      } catch (error) {
        logFailure('OSV enrichment batch failed', error);
        return { batch, vulns: [] as Record<string, unknown>[][], ok: false };
      }
    }),
  );

  let failedBatches = 0;
  let packagesFailed = 0;
  for (const result of results) {
    if (!result.ok) {
      failedBatches += 1;
      packagesFailed += result.batch.length;
      for (const purl of result.batch) {
        for (const { nodeId } of byPurl.get(purl) || []) checkedNodeIds.delete(nodeId);
      }
      continue;
    }
    packagesChecked += result.batch.length;
    services.onOsvStatus?.('up');
    const cacheEntries = result.batch.map((purl, index) => ({
      purl,
      vulnerabilities: result.vulns[index] || [],
    }));
    if (services.cache) {
      try {
        await services.cache.setOsvCacheBatch(cacheEntries, OSV_CACHE_TTL_MS);
      } catch (error) {
        logFailure('OSV cache persistence failed', error);
      }
    } else {
      cacheEntries.forEach(({ purl, vulnerabilities }) => {
        osvCache.set(purl, {
          expiresAt: Date.now() + OSV_CACHE_TTL_MS,
          vulnerabilities,
        });
      });
    }
    for (let index = 0; index < result.batch.length; index += 1) {
      const purl = result.batch[index];
      const vulnerabilities = result.vulns[index] || [];
      for (const { component, nodeId } of byPurl.get(purl) || []) {
        checkedNodeIds.add(nodeId);
        for (const vulnerability of vulnerabilities) {
          const finding = parseOsvVulnerability(vulnerability, component, nodeId);
          if (finding) findings.push(finding);
        }
      }
    }
  }
  if (failedBatches > 0) services.onOsvStatus?.('down');
  if (osvCache.size > 5000) {
    for (const [purl, entry] of osvCache) {
      if (entry.expiresAt <= Date.now()) osvCache.delete(purl);
    }
  }
  return {
    findings,
    checkedNodeIds,
    packagesChecked,
    packagesFailed,
    packagesSkipped,
    batchesAttempted: batches.length,
    failedBatches,
    failureReason: failedBatches === 0
      ? null
      : packagesChecked === 0
        ? 'upstream_unavailable'
        : 'partial_upstream_failure',
  };
};

const createStats = (nodes: GraphNode[], findings: VulnerabilityFinding[]): EcosystemStats => {
  const packages = nodes.filter((node) => node.type === 'direct_dep' || node.type === 'transitive_dep');
  const apps = nodes.filter((node) => node.type === 'application');
  const assessed = nodes.filter((node) => node.riskAssessmentStatus === 'assessed');
  const affected = assessed.filter((node) => node.vulnerabilityCount > 0);
  const maximumRisk = assessed.reduce((max, node) => Math.max(max, node.rippleRisk), 0);
  const level = riskLevel(maximumRisk, assessed.length > 0);
  const averageReach =
    affected.length > 0
      ? (affected.reduce((sum, node) => sum + node.dependentsCount, 0) / affected.length).toFixed(1)
      : 'N/A';
  return {
    totalDependencies: packages.length,
    dependenciesTrend: 'From uploaded SBOM',
    totalVulnerabilities: findings.length,
    vulnerabilitiesImmediate: findings.filter(
      (finding) => ['CRITICAL', 'HIGH'].includes(finding.severity?.toUpperCase() || ''),
    ).length,
    criticalNodesCount: assessed.filter((node) => node.risk === 'CRITICAL').length,
    totalApplications: apps.length,
    averageBlastRadius: averageReach,
    riskExposureLevel: level,
    riskExposureTrend: assessed.length > 0 ? 'Current SBOM assessment' : 'Not assessed',
    ecosystemRiskScore: maximumRisk,
  };
};

const createRecommendations = (
  findings: VulnerabilityFinding[],
  nodesById: Map<string, GraphNode>,
): MitigationRecommendation[] => {
  const recommendations = new Map<string, MitigationRecommendation>();
  for (const finding of findings) {
    const node = nodesById.get(finding.packageId);
    if (!node) continue;
    const existing = recommendations.get(node.id);
    const fixedVersion = finding.fixedVersions[0] || null;
    const priority = node.risk;
    const reason = fixedVersion
      ? `${finding.id} identifies ${fixedVersion} as a fixed version for this affected package.`
      : `${finding.id} is associated with this package; no fixed version was supplied by the source.`;
    const evidence = [finding.id, ...finding.references];
    if (existing) {
      existing.evidence = [...new Set([...existing.evidence, ...evidence])];
      if (!existing.recommendedVersion && fixedVersion) {
        existing.recommendedVersion = fixedVersion;
        existing.reason = reason;
      }
      continue;
    }
    recommendations.set(node.id, {
      packageId: node.id,
      packageName: node.name,
      currentVersion: node.version,
      recommendedVersion: fixedVersion,
      priority,
      reason,
      expectedBenefit: fixedVersion
        ? 'Moving to this advisory-listed version addresses the affected version condition; validate compatibility and rescan.'
        : 'Review the affected dependency path and track the source for a verified remediation before claiming a fix.',
      evidence: [...new Set(evidence)],
    });
  }
  return [...recommendations.values()].sort((a, b) => {
    const priorityOrder: Record<RiskLevel, number> = {
      CRITICAL: 0,
      HIGH: 1,
      MEDIUM: 2,
      LOW: 3,
      UNKNOWN: 4,
    };
    return priorityOrder[a.priority] - priorityOrder[b.priority] ||
      a.packageName.localeCompare(b.packageName);
  });
};

export const buildAnalysis = async (
  parsed: ParsedSBOM,
  sourceName: string,
  services: AnalysisServices = {},
): Promise<SBOMAnalysis> => {
  const refToNodeId = new Map<string, string>();
  parsed.components.forEach((component, index) => refToNodeId.set(component.ref, `sbom-node-${index + 1}`));
  const nodeById = new Map<string, GraphNode>();
  const nodeIdByRef = new Map<string, string>();
  const nodes: GraphNode[] = parsed.components.map((component, index) => {
    const id = `sbom-node-${index + 1}`;
    nodeIdByRef.set(component.ref, id);
    const isRoot = parsed.rootRefs.has(component.ref);
    const node: GraphNode = {
      id,
      name: component.name,
      version: component.version,
      type: isRoot ? 'application' : 'transitive_dep',
      risk: 'UNKNOWN',
      rippleRisk: 0,
      cvss: null,
      epss: null,
      dependentsCount: 0,
      dependenciesCount: 0,
      propagationDepth: 0,
      criticalServicesCount: 0,
      criticalityAvailable: false,
      applicationsAffectedCount: 0,
      license: component.licenses.join(', ') || 'Unknown',
      ecosystem: component.ecosystem,
      vulnerabilityCount: 0,
      cves: [],
      explanation: {
        summary: 'Risk is calculated from SBOM advisories and directed dependency reach.',
        exploitability: 'EPSS and KEV data are not included in this integration.',
        dependencyReach: 'Reach is derived only from dependency relationships present in the uploaded SBOM.',
        criticality: 'Business-critical service metadata was not supplied by this SBOM.',
        propagation: 'Propagation uses shortest dependency depth and cycle-safe downstream traversal.',
        exposure: 'No network exposure data is inferred from package metadata.',
      },
    };
    nodeById.set(id, node);
    return node;
  });

  const links: GraphLink[] = [];
  const seenLinks = new Set<string>();
  for (const [parentRef, dependencyRefs] of parsed.dependencies) {
    const parentId = nodeIdByRef.get(parentRef);
    if (!parentId) continue;
    for (const dependencyRef of dependencyRefs) {
      const dependencyId = nodeIdByRef.get(dependencyRef);
      if (!dependencyId || dependencyId === parentId) continue;
      const key = `${dependencyId}\u0000${parentId}`;
      if (seenLinks.has(key)) continue;
      seenLinks.add(key);
      links.push({
        source: dependencyId,
        target: parentId,
        type: 'depends_on',
      });
    }
  }

  const outgoing = new Map<string, Set<string>>();
  const incoming = new Map<string, Set<string>>();
  for (const node of nodes) {
    outgoing.set(node.id, new Set());
    incoming.set(node.id, new Set());
  }
  for (const link of links) {
    outgoing.get(link.source)?.add(link.target);
    incoming.get(link.target)?.add(link.source);
  }

  const depth = new Map<string, number>();
  const dependencyRoots = nodes.filter((node) => node.type === 'application');
  const roots = dependencyRoots.length > 0
    ? dependencyRoots
    : nodes.filter((node) => (outgoing.get(node.id)?.size || 0) === 0);
  const queue = roots.map((node) => ({ id: node.id, depth: 0 }));
  for (const root of roots) depth.set(root.id, 0);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    for (const childId of incoming.get(current.id) || []) {
      if (depth.has(childId)) continue;
      depth.set(childId, current.depth + 1);
      queue.push({ id: childId, depth: current.depth + 1 });
    }
  }
  for (const node of nodes) {
    const nodeDepth = depth.get(node.id);
    if (nodeDepth !== undefined) {
      node.propagationDepth = nodeDepth;
      if (node.type !== 'application') node.type = nodeDepth === 1 ? 'direct_dep' : 'transitive_dep';
    }
    node.dependenciesCount = incoming.get(node.id)?.size || 0;
  }

  const downstream = (startId: string): Set<string> => {
    const reached = new Set<string>();
    const pending = [...(outgoing.get(startId) || [])];
    for (let cursor = 0; cursor < pending.length; cursor += 1) {
      const id = pending[cursor];
      if (reached.has(id)) continue;
      reached.add(id);
      for (const next of outgoing.get(id) || []) pending.push(next);
    }
    return reached;
  };
  for (const node of nodes) {
    const impacted = downstream(node.id);
    node.dependentsCount = impacted.size;
    node.applicationsAffectedCount = [...impacted]
      .filter((id) => nodeById.get(id)?.type === 'application').length;
  }

  const osv = await enrichWithOsv(parsed.components, refToNodeId, services, parsed.rootRefs);
  const findingsByKey = new Map<string, VulnerabilityFinding>();
  const allFindings = [
    ...parsed.findings.map((finding) => {
      const mappedNodeId = nodeIdByRef.get(finding.packageId);
      return mappedNodeId
        ? { ...finding, packageId: mappedNodeId, packageName: nodeById.get(mappedNodeId)?.name || finding.packageName }
        : finding;
    }),
    ...osv.findings,
  ];
  for (const finding of allFindings) {
    const key = `${finding.packageId}\u0000${finding.id}`;
    const previous = findingsByKey.get(key);
    if (!previous || finding.source === 'OSV') {
      findingsByKey.set(key, finding);
    } else {
      previous.aliases = [...new Set([...previous.aliases, ...finding.aliases])];
      previous.references = [...new Set([...previous.references, ...finding.references])];
    }
  }
  const findings = [...findingsByKey.values()];
  const findingsByPackage = new Map<string, VulnerabilityFinding[]>();
  for (const finding of findings) {
    if (!finding.packageId) continue;
    const list = findingsByPackage.get(finding.packageId) || [];
    list.push(finding);
    findingsByPackage.set(finding.packageId, list);
  }

  for (const node of nodes) {
    const packageFindings = findingsByPackage.get(node.id) || [];
    const isAssessed = packageFindings.length > 0 || osv.checkedNodeIds.has(node.id);
    node.riskAssessmentStatus = isAssessed ? 'assessed' : 'unavailable';
    node.vulnerabilityCount = packageFindings.length;
    node.cves = packageFindings.flatMap((finding) => [finding.id, ...finding.aliases]);
    node.cvss = packageFindings.reduce<number | null>(
      (max, finding) => (finding.cvss === null ? max : Math.max(max ?? 0, finding.cvss)),
      null,
    );
    if (packageFindings.length === 0) {
      node.rippleRisk = 0;
      node.risk = isAssessed ? 'LOW' : 'UNKNOWN';
      node.riskScoreKind = isAssessed ? 'estimated' : 'not_assessed';
      node.explanation.summary = isAssessed
        ? 'No matching advisory was returned for the available package identity; this is not a guarantee of safety.'
        : 'Vulnerability data is unavailable for this component; its risk is not assessed.';
      node.explanation.evidence = isAssessed
        ? ['The version-specific OSV query completed and returned no matching advisory.', 'A zero finding count is not proof that the component is safe.']
        : ['No completed vulnerability check is available for this component.', 'The risk score is not assessed; missing data is not treated as zero risk.'];
    } else {
      const base = Math.max(
        ...packageFindings.map((finding) =>
          finding.cvss === null ? severityWeight(finding.severity) : finding.cvss * 10,
        ),
      );
      const reachBonus = Math.min(20, node.dependentsCount * 2);
      const applicationBonus = Math.min(10, node.applicationsAffectedCount * 3);
      const depthBonus = Math.min(10, Math.max(0, node.propagationDepth - 1) * 2);
      node.rippleRisk = Math.min(100, Math.round(base + reachBonus + applicationBonus + depthBonus));
      node.risk = riskLevel(node.rippleRisk, true);
      node.riskScoreKind = 'estimated';
      const leadFinding = packageFindings[0];
      node.explanation.summary =
        `${leadFinding.id} has ${leadFinding.severity || 'unrated'} severity; ` +
        `${node.dependentsCount} downstream components and ${node.applicationsAffectedCount} applications are reachable. ` +
        `Score = severity base + ${reachBonus} reach + ${applicationBonus} application impact + ${depthBonus} depth.`;
      node.explanation.evidence = [
        ...packageFindings.map((finding) =>
          `${finding.source} finding ${finding.id}: ${finding.severity || 'severity not supplied'}${finding.cvss === null ? '' : `, CVSS ${finding.cvss.toFixed(1)}`}.`,
        ),
        `${node.dependentsCount} downstream component(s), ${node.applicationsAffectedCount} application(s), depth ${node.propagationDepth}.`,
        'The displayed score is an estimate from this SBOM and these sources, not an industry-standard security rating.',
      ];
    }
    node.explanation.exploitability =
      node.cvss === null ? 'CVSS score, EPSS, and KEV status were not provided by the available sources.' : `Highest source-provided CVSS score: ${node.cvss.toFixed(1)}. EPSS and KEV data were not queried.`;
    node.explanation.dependencyReach =
      `${node.dependentsCount} downstream components; ${node.applicationsAffectedCount} application nodes reached through SBOM dependency edges.`;
    node.explanation.propagation = `Shortest dependency depth from the SBOM root: ${node.propagationDepth}. Cycles do not cause repeated traversal.`;
  }

  const layoutGroups = new Map<number, GraphNode[]>();
  for (const node of nodes) {
    const depth = node.propagationDepth;
    const group = layoutGroups.get(depth) || [];
    group.push(node);
    layoutGroups.set(depth, group);
  }
  for (const [depth, group] of layoutGroups.entries()) {
    group.sort((left, right) => left.name.localeCompare(right.name));
    const tier = depth === 0 ? 0 : depth === 1 ? 1 : depth === 2 ? 2 : depth === 3 ? 3 : 4;
    const x = depth === 0 ? 820 : depth === 1 ? 640 : depth === 2 ? 440 : depth === 3 ? 280 : 140;
    const verticalSpacing = group.length === 1 ? 0 : 520 / (group.length - 1);
    group.forEach((node, index) => {
      node.tier = tier;
      node.x = x;
      node.y = group.length === 1 ? 400 : 120 + index * verticalSpacing;
    });
  }

  const enrichmentStatus: SBOMAnalysis['enrichmentStatus'] =
    osv.batchesAttempted > 0 && osv.packagesChecked === 0
      ? 'failed'
      : osv.failedBatches > 0 || osv.packagesSkipped > 0
        ? 'partial'
        : 'completed';
  const warnings = [...parsed.warnings];
  if (enrichmentStatus !== 'completed') {
    warnings.push(
      enrichmentStatus === 'failed'
        ? 'OSV enrichment failed; components without source findings are not assessed.'
        : 'OSV enrichment was partial; some components may not have vulnerability data.',
    );
  }
  if (osv.packagesSkipped > 0) {
    warnings.push(`${osv.packagesSkipped} component(s) were not queried because their version/PURL was unusable or the lookup limit was reached.`);
  }
  if (osv.packagesChecked === 0 && parsed.components.length > 0) {
    warnings.push('No version-specific package URLs were available for OSV lookups.');
  }

  const stats = createStats(nodes, findings);
  const recommendations = createRecommendations(findings, nodeById);
  return {
    id: randomUUID(),
    name: sourceName,
    format: parsed.format,
    analyzedAt: new Date().toISOString(),
    nodes,
    links,
    findings,
    recommendations,
    stats,
    enrichmentStatus,
    enrichment: {
      packagesEligible: osv.packagesChecked + osv.packagesFailed,
      packagesChecked: osv.packagesChecked,
      packagesFailed: osv.packagesFailed,
      packagesSkipped: osv.packagesSkipped,
      batchesAttempted: osv.batchesAttempted,
      batchesFailed: osv.failedBatches,
      failureReason: osv.failureReason,
    },
    warnings,
  };
};

export const runCompromiseSimulation = (
  analysis: SBOMAnalysis,
  targetNodeId: string,
  scenario: SimulationResult['scenario'] = 'compromised',
): SimulationResult => {
  const byId = new Map(analysis.nodes.map((node) => [node.id, node]));
  const target = byId.get(targetNodeId);
  if (!target) throw new Error('Selected component was not found in this SBOM.');
  const outgoing = new Map<string, string[]>();
  for (const link of analysis.links) {
    const next = outgoing.get(link.source) || [];
    next.push(link.target);
    outgoing.set(link.source, next);
  }
  const paths = new Map<string, string[]>();
  const queue: string[] = scenario === 'compromised' ? [target.id] : [];
  if (scenario === 'compromised') paths.set(target.id, [target.id]);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const currentId = queue[cursor];
    for (const nextId of (outgoing.get(currentId) || []).sort()) {
      if (paths.has(nextId)) continue;
      paths.set(nextId, [...(paths.get(currentId) || []), nextId]);
      queue.push(nextId);
    }
  }
  const impactedNodes = [...paths.keys()]
    .filter((id) => id !== target.id)
    .map((id) => byId.get(id))
    .filter((node): node is GraphNode => Boolean(node))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const affectedApplications = impactedNodes.filter((node) => node.type === 'application');
  const impactedPaths = affectedApplications.map((application) => ({
    target: application,
    nodes: (paths.get(application.id) || [])
      .map((id) => byId.get(id))
      .filter((node): node is GraphNode => Boolean(node)),
  }));
  const maximumDepth = Math.max(0, ...impactedPaths.map((path) => path.nodes.length - 1));
  const baselineRiskScore = analysis.stats.ecosystemRiskScore;
  const scenarioRiskScore = scenario === 'patched'
    ? analysis.nodes
        .filter((node) => node.id !== target.id && node.riskAssessmentStatus === 'assessed')
        .reduce((max, node) => Math.max(max, node.rippleRisk), 0)
    : [target, ...impactedNodes]
        .filter((node) => node.riskAssessmentStatus === 'assessed')
        .reduce((max, node) => Math.max(max, node.rippleRisk), 0);
  return {
    scenario,
    target,
    impactedNodes,
    affectedApplications,
    paths: impactedPaths,
    maximumDepth,
    baselineRiskScore,
    scenarioRiskScore,
    riskReductionPercentage:
      scenario === 'patched' && baselineRiskScore > 0
        ? Math.round(((baselineRiskScore - scenarioRiskScore) / baselineRiskScore) * 100)
        : null,
    explanation: scenario === 'patched'
      ? 'Hypothetical scenario that excludes this component from the current risk ranking. It does not modify the SBOM or verify that a fix exists.'
      : 'Hypothetical compromise scenario based solely on the uploaded SBOM dependency relationships; it is not evidence of an incident.',
  };
};

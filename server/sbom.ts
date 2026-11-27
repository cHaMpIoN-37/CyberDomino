import type { VulnerabilityFinding } from '../src/types';

export const MAX_SBOM_ENTRIES = 20_000;

export type SBOMFormat = 'cyclonedx' | 'spdx';

export interface SBOMComponent {
  ref: string;
  name: string;
  version: string;
  purl: string | null;
  ecosystem: string;
  licenses: string[];
  externalReferences: string[];
}

export interface ParsedSBOM {
  format: SBOMFormat;
  name: string;
  components: SBOMComponent[];
  rootRefs: Set<string>;
  dependencies: Map<string, Set<string>>;
  findings: VulnerabilityFinding[];
  warnings: string[];
}

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const versionOf = (value: unknown): string => asString(value) || 'UNKNOWN';

const validateEntries = (value: unknown, label: string): unknown[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`SBOM field "${label}" must be an array.`);
  }
  if (value.length > MAX_SBOM_ENTRIES) {
    throw new Error(`SBOM field "${label}" exceeds ${MAX_SBOM_ENTRIES} entries.`);
  }
  return value;
};

const componentName = (record: JsonRecord, fallback: string): string =>
  asString(record.name) || asString(record.purl) || fallback;

const ecosystemOf = (purl: string | null): string => {
  if (!purl?.startsWith('pkg:')) return 'unknown';
  return purl.slice(4).split(/[\/@?#]/, 1)[0]?.toLowerCase() || 'unknown';
};

const licenseStrings = (value: unknown): string[] => {
  const licenses: string[] = [];
  for (const entry of asArray(value)) {
    if (!isRecord(entry)) continue;
    const license = isRecord(entry.license) ? entry.license : entry;
    const name = asString(license.id) || asString(license.name);
    if (name && !licenses.includes(name)) licenses.push(name);
  }
  return licenses;
};

const externalReferences = (value: unknown): string[] => {
  const references: string[] = [];
  for (const entry of asArray(value)) {
    if (!isRecord(entry)) continue;
    const url = asString(entry.url) || asString(entry.referenceLocator);
    if (url && /^https?:\/\//i.test(url) && !references.includes(url)) {
      references.push(url);
    }
  }
  return references;
};

const numericScore = (value: unknown): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10) {
    return null;
  }
  return value;
};

const uniqueFinding = (
  id: string,
  packageRef: string,
  component: SBOMComponent | undefined,
  source: VulnerabilityFinding['source'],
  severity: string | null,
  cvss: number | null,
  summary: string,
  aliases: string[],
  references: string[],
  fixedVersions: string[] = [],
): VulnerabilityFinding | null => {
  if (!id) return null;
  return {
    id,
    packageId: packageRef,
    packageName: component?.name || 'Unmapped component',
    packageVersion: component?.version || 'UNKNOWN',
    source,
    severity,
    cvss,
    summary,
    aliases: [...new Set(aliases.filter(Boolean))],
    references: [...new Set(references.filter((url) => /^https?:\/\//i.test(url)))],
    fixedVersions: [...new Set(fixedVersions.filter(Boolean))],
  };
};

const parseCycloneFindings = (
  values: unknown[],
  components: Map<string, SBOMComponent>,
  warnings: string[],
): VulnerabilityFinding[] => {
  const findings: VulnerabilityFinding[] = [];
  for (const raw of values) {
    if (!isRecord(raw)) {
      warnings.push('Skipped a CycloneDX vulnerability entry that was not an object.');
      continue;
    }
    const id = asString(raw.id);
    if (!id) {
      warnings.push('Skipped a CycloneDX vulnerability without an ID.');
      continue;
    }
    const ratings = asArray(raw.ratings);
    const rating = isRecord(ratings[0]) ? ratings[0] : {};
    const source = isRecord(raw.source) ? raw.source : {};
    const references = [
      ...externalReferences(raw.references),
      asString(source.url),
    ];
    const affects = asArray(raw.affects);
    for (const affected of affects) {
      if (!isRecord(affected)) continue;
      const ref = asString(affected.ref);
      if (!ref) continue;
      const finding = uniqueFinding(
        id,
        ref,
        components.get(ref),
        'SBOM',
        asString(rating.severity) || null,
        numericScore(rating.score),
        asString(raw.description) || asString(raw.detail),
        asArray(raw.aliases).map(asString),
        references,
      );
      if (finding) findings.push(finding);
    }
    if (affects.length === 0) {
      const finding = uniqueFinding(
        id,
        '',
        undefined,
        'SBOM',
        asString(rating.severity) || null,
        numericScore(rating.score),
        asString(raw.description) || asString(raw.detail),
        asArray(raw.aliases).map(asString),
        references,
      );
      if (finding) findings.push(finding);
    }
  }
  return findings;
};

const parseSpdxFindings = (
  values: unknown[],
  components: Map<string, SBOMComponent>,
  warnings: string[],
): VulnerabilityFinding[] => {
  const findings: VulnerabilityFinding[] = [];
  for (const raw of values) {
    if (!isRecord(raw)) {
      warnings.push('Skipped an SPDX vulnerability entry that was not an object.');
      continue;
    }
    const id = asString(raw.id);
    if (!id) {
      warnings.push('Skipped an SPDX vulnerability without an ID.');
      continue;
    }
    const ratings = asArray(raw.ratings);
    const rating = isRecord(ratings[0]) ? ratings[0] : {};
    const source = isRecord(raw.source) ? raw.source : {};
    const references = [
      ...externalReferences(raw.references),
      asString(source.url),
    ];
    const affects = asArray(raw.affects);
    for (const affected of affects) {
      if (!isRecord(affected)) continue;
      const ref = asString(affected.ref);
      if (!ref) continue;
      const finding = uniqueFinding(
        id,
        ref,
        components.get(ref),
        'SBOM',
        asString(rating.severity) || null,
        numericScore(rating.score),
        asString(raw.description),
        asArray(raw.aliases).map(asString),
        references,
      );
      if (finding) findings.push(finding);
    }
    if (affects.length === 0) {
      const finding = uniqueFinding(
        id,
        '',
        undefined,
        'SBOM',
        asString(rating.severity) || null,
        numericScore(rating.score),
        asString(raw.description),
        asArray(raw.aliases).map(asString),
        references,
      );
      if (finding) findings.push(finding);
    }
  }
  return findings;
};

const parseCycloneDX = (document: JsonRecord): ParsedSBOM => {
  if (asString(document.bomFormat) && asString(document.bomFormat).toLowerCase() !== 'cyclonedx') {
    throw new Error('The selected format is not a CycloneDX document.');
  }
  const metadata = isRecord(document.metadata) ? document.metadata : null;
  const rootRaw = metadata && isRecord(metadata.component) ? metadata.component : null;
  if (!rootRaw || !componentName(rootRaw, '')) {
    throw new Error('CycloneDX SBOM must include metadata.component with a name or PURL.');
  }

  const warnings: string[] = [];
  const components = new Map<string, SBOMComponent>();
  const rootRef =
    asString(rootRaw['bom-ref']) ||
    asString(rootRaw.purl) ||
    `${componentName(rootRaw, 'root')}@${versionOf(rootRaw.version)}`;
  const normalize = (raw: JsonRecord, fallback: string): SBOMComponent => {
    const ref =
      asString(raw['bom-ref']) ||
      asString(raw.purl) ||
      `${componentName(raw, fallback)}@${versionOf(raw.version)}`;
    const purl = asString(raw.purl) || null;
    return {
      ref,
      name: componentName(raw, fallback),
      version: versionOf(raw.version),
      purl,
      ecosystem: ecosystemOf(purl),
      licenses: licenseStrings(raw.licenses),
      externalReferences: externalReferences(raw.externalReferences),
    };
  };
  components.set(rootRef, normalize(rootRaw, 'root component'));

  const rawComponents = validateEntries(document.components, 'components');
  for (let index = 0; index < rawComponents.length; index += 1) {
    const raw = rawComponents[index];
    if (!isRecord(raw)) {
      throw new Error(`CycloneDX components[${index}] must be an object.`);
    }
    const component = normalize(raw, `component-${index + 1}`);
    const previous = components.get(component.ref);
    if (previous) {
      components.set(component.ref, {
        ...previous,
        ...component,
        licenses: [...new Set([...previous.licenses, ...component.licenses])],
        externalReferences: [
          ...new Set([...previous.externalReferences, ...component.externalReferences]),
        ],
      });
    } else {
      components.set(component.ref, component);
    }
  }
  if (components.size > MAX_SBOM_ENTRIES) {
    throw new Error(`SBOM exceeds ${MAX_SBOM_ENTRIES} unique components.`);
  }

  const dependencies = new Map<string, Set<string>>();
  const rawDependencies = validateEntries(document.dependencies, 'dependencies');
  for (let index = 0; index < rawDependencies.length; index += 1) {
    const raw = rawDependencies[index];
    if (!isRecord(raw) || !Array.isArray(raw.dependsOn)) {
      warnings.push(`Skipped malformed CycloneDX dependency entry ${index + 1}.`);
      continue;
    }
    const parent = asString(raw.ref);
    if (!parent || !components.has(parent)) {
      warnings.push(`Skipped dependency entry ${index + 1} with an unknown component reference.`);
      continue;
    }
    const children = dependencies.get(parent) ?? new Set<string>();
    for (const childValue of raw.dependsOn) {
      const child = asString(childValue);
      if (child && components.has(child)) children.add(child);
      else if (child) warnings.push(`Ignored unknown dependency reference "${child}".`);
    }
    dependencies.set(parent, children);
  }

  const findings = parseCycloneFindings(
    validateEntries(document.vulnerabilities, 'vulnerabilities'),
    components,
    warnings,
  );
  return {
    format: 'cyclonedx',
    name: componentName(rootRaw, 'CycloneDX SBOM'),
    components: [...components.values()],
    rootRefs: new Set([rootRef]),
    dependencies,
    findings,
    warnings,
  };
};

const parseSPDX = (document: JsonRecord): ParsedSBOM => {
  const version = asString(document.spdxVersion);
  if (!version.startsWith('SPDX-2.')) {
    throw new Error('SPDX SBOM must declare an SPDX-2.x spdxVersion.');
  }
  if (!asString(document.SPDXID) || !asString(document.name)) {
    throw new Error('SPDX SBOM must include SPDXID and name.');
  }
  const warnings: string[] = [];
  const components = new Map<string, SBOMComponent>();
  const packages = validateEntries(document.packages, 'packages');
  for (let index = 0; index < packages.length; index += 1) {
    const raw = packages[index];
    if (!isRecord(raw)) throw new Error(`SPDX packages[${index}] must be an object.`);
    const ref = asString(raw.SPDXID);
    const name = asString(raw.name);
    if (!ref || !name) {
      throw new Error(`SPDX packages[${index}] must include SPDXID and name.`);
    }
    const refs = [
      ...asArray(raw.externalRefs),
      ...asArray(raw.externalReferences),
    ];
    const purlRef = refs.find(
      (entry) =>
        isRecord(entry) &&
        ['purl', 'purl-type'].includes(asString(entry.referenceType).toLowerCase()),
    );
    const purl = isRecord(purlRef)
      ? asString(purlRef.referenceLocator) || asString(raw.packageUrl) || null
      : asString(raw.packageUrl) || null;
    const licenses = [
      ...asString(raw.licenseConcluded).split(/\s+(?:AND|OR|WITH)\s+|[()]/i),
      ...asString(raw.licenseDeclared).split(/\s+(?:AND|OR|WITH)\s+|[()]/i),
    ].map((license) => license.trim()).filter((license) => license && !['NONE', 'NOASSERTION'].includes(license));
    const urls = externalReferences(refs);
    const download = asString(raw.downloadLocation);
    if (/^https?:\/\//i.test(download)) urls.push(download);
    components.set(ref, {
      ref,
      name,
      version: versionOf(raw.versionInfo),
      purl,
      ecosystem: ecosystemOf(purl),
      licenses: [...new Set(licenses)],
      externalReferences: [...new Set(urls)],
    });
  }
  if (components.size === 0) {
    throw new Error('SPDX SBOM must include at least one package.');
  }
  if (components.size > MAX_SBOM_ENTRIES) {
    throw new Error(`SBOM exceeds ${MAX_SBOM_ENTRIES} unique packages.`);
  }

  const relationships = validateEntries(document.relationships, 'relationships');
  const dependencies = new Map<string, Set<string>>();
  const rootRefs = new Set<string>();
  const directTypes = new Set(['DEPENDS_ON', 'HAS_PREREQUISITE', 'CONTAINS']);
  const inverseTypes = new Set(['DEPENDENCY_OF', 'PREREQUISITE_FOR', 'CONTAINED_BY']);
  const docRef = asString(document.SPDXID) || 'SPDXRef-DOCUMENT';
  for (let index = 0; index < relationships.length; index += 1) {
    const raw = relationships[index];
    if (!isRecord(raw)) {
      warnings.push(`Skipped malformed SPDX relationship ${index + 1}.`);
      continue;
    }
    const source = asString(raw.spdxElementId);
    const target = asString(raw.relatedSpdxElement);
    const type = asString(raw.relationshipType).toUpperCase();
    if (type === 'DESCRIBES' && source === docRef && components.has(target)) {
      rootRefs.add(target);
      continue;
    }
    let parent = '';
    let child = '';
    if (directTypes.has(type)) {
      parent = source;
      child = target;
    } else if (inverseTypes.has(type)) {
      parent = target;
      child = source;
    } else {
      continue;
    }
    if (!components.has(parent) || !components.has(child)) {
      warnings.push(`Ignored SPDX relationship ${index + 1} with an unknown package reference.`);
      continue;
    }
    const children = dependencies.get(parent) ?? new Set<string>();
    children.add(child);
    dependencies.set(parent, children);
  }

  const findings = parseSpdxFindings(
    validateEntries(document.vulnerabilities, 'vulnerabilities'),
    components,
    warnings,
  );
  const rootName = rootRefs.values().next().value;
  return {
    format: 'spdx',
    name: rootName ? components.get(rootName)?.name || asString(document.name) : asString(document.name),
    components: [...components.values()],
    rootRefs,
    dependencies,
    findings,
    warnings,
  };
};

export const parseSBOM = (format: SBOMFormat, value: unknown): ParsedSBOM => {
  if (!isRecord(value)) throw new Error('SBOM document must be a JSON object.');
  return format === 'cyclonedx' ? parseCycloneDX(value) : parseSPDX(value);
};

export const isSBOMFormat = (value: unknown): value is SBOMFormat =>
  value === 'cyclonedx' || value === 'spdx';

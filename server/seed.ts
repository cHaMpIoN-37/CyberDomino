import { randomUUID } from 'node:crypto';
import {
  ECOSYSTEM_STATS,
  MOCK_LINKS,
  MOCK_NODES,
  MITIGATION_OPTIONS_FOLLOW_REDIRECTS,
  RISK_TABLE_DATA,
} from '../src/data/mockDataset';
import type { MitigationRecommendation, SBOMAnalysis, VulnerabilityFinding } from '../src/types';

export const MOCK_ANALYSIS_NAME = 'CyberDomino Demo Dataset.json';

export const buildMockAnalysis = (): SBOMAnalysis => {
  const findings: VulnerabilityFinding[] = RISK_TABLE_DATA
    .filter((entry) => entry.cvss !== null)
    .map((entry, index) => ({
      id: `mock-finding-${index + 1}-${entry.id}`,
      packageId: `pkg:npm/${entry.name.split(' ')[0]}@${entry.version}`,
      packageName: entry.name.split(' ')[0],
      packageVersion: entry.version,
      source: 'SBOM',
      severity: entry.status,
      cvss: entry.cvss,
      summary: entry.explanationText,
      aliases: entry.inKev ? ['KEV'] : [],
      references: [],
      fixedVersions: [],
    }));

  const recommendations: MitigationRecommendation[] = MITIGATION_OPTIONS_FOLLOW_REDIRECTS.map((option) => ({
    packageId: `pkg:npm/${option.targetPackage}@${option.currentVersion}`,
    packageName: option.targetPackage,
    currentVersion: option.currentVersion,
    recommendedVersion: option.recommendedVersion,
    priority: option.priority === 'IMMEDIATE' ? 'CRITICAL' : option.priority,
    reason: option.explanation,
    expectedBenefit: `${option.riskReductionPercentage}% estimated risk reduction`,
    evidence: [option.pullRequestSnippet],
  }));

  return {
    id: randomUUID(),
    name: MOCK_ANALYSIS_NAME,
    format: 'cyclonedx',
    analyzedAt: new Date().toISOString(),
    nodes: MOCK_NODES,
    links: MOCK_LINKS,
    findings,
    recommendations,
    stats: ECOSYSTEM_STATS,
    enrichmentStatus: 'completed',
    enrichment: {
      packagesEligible: MOCK_NODES.length,
      packagesChecked: MOCK_NODES.length,
      packagesFailed: 0,
      packagesSkipped: 0,
      batchesAttempted: 1,
      batchesFailed: 0,
      failureReason: null,
    },
    warnings: ['Seeded from the CyberDomino demo mock dataset.'],
  };
};

export type RiskLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export type NodeType = 
  | 'application' 
  | 'service' 
  | 'direct_dep' 
  | 'transitive_dep';

export interface GraphNode {
  id: string;
  name: string;
  version: string;
  type: NodeType;
  risk: RiskLevel;
  rippleRisk: number; // 0 - 100
  riskScoreKind?: 'estimated' | 'not_assessed';
  cvss: number | null;
  epss: number | null;
  inKev?: boolean;
  riskAssessmentStatus?: 'assessed' | 'unavailable';
  dependentsCount: number; // Downstream reach
  dependenciesCount: number; // Upstream
  propagationDepth: number;
  criticalServicesCount: number;
  criticalityAvailable?: boolean;
  applicationsAffectedCount: number;
  license: string;
  ecosystem: string;
  vulnerabilityCount: number;
  cves: string[];
  isBusinessCritical?: boolean;
  dataSensitivity?: string;
  explanation: {
    summary: string;
    exploitability: string;
    dependencyReach: string;
    criticality: string;
    propagation: string;
    exposure: string;
    evidence?: string[];
  };
  // Coords for deterministic graph layout
  x?: number;
  y?: number;
  tier?: number; // 0: App, 1: Service, 2: Direct, 3: Transitive Tier 1, 4: Transitive Deep
}

export interface GraphLink {
  source: string;
  target: string;
  isCriticalPath?: boolean;
  type?: 'depends_on' | 'embeds' | 'calls';
}

export interface ImpactStep {
  nodeId: string;
  name: string;
  type: string;
  detail: string;
}

export interface ImpactPath {
  id: string;
  title: string;
  severity: RiskLevel;
  targetAsset: string;
  steps: ImpactStep[];
}

export interface MitigationOption {
  id: string;
  title: string;
  targetPackage: string;
  recommendedVersion: string;
  currentVersion: string;
  changesRequired: number;
  servicesProtected: number;
  initialRisk: number;
  projectedRisk: number;
  riskReductionPercentage: number;
  priority: 'IMMEDIATE' | 'HIGH' | 'MEDIUM';
  explanation: string;
  isRecommended: boolean;
  pullRequestSnippet: string;
}

export interface SimulationState {
  targetNodeId: string;
  isRunning: boolean;
  currentStep: number; // 0: Idle, 1: Source, 2: Direct, 3: Transitive, 4: Apps, 5: Critical Services, 6: Complete
  activeAffectedNodeIds: Set<string>;
  activeAffectedLinkKeys: Set<string>;
  counterfactualMode: 'current' | 'what_if_compromised' | 'what_if_patched';
}

export interface EcosystemStats {
  totalDependencies: number;
  dependenciesTrend: string;
  totalVulnerabilities: number;
  vulnerabilitiesImmediate: number;
  criticalNodesCount: number;
  totalApplications: number;
  averageBlastRadius: string;
  riskExposureLevel: RiskLevel;
  riskExposureTrend: string;
  ecosystemRiskScore: number;
}

export interface VulnerabilityFinding {
  id: string;
  packageId: string;
  packageName: string;
  packageVersion: string;
  source: 'SBOM' | 'OSV';
  severity: string | null;
  cvss: number | null;
  summary: string;
  aliases: string[];
  references: string[];
  fixedVersions: string[];
}

export interface MitigationRecommendation {
  packageId: string;
  packageName: string;
  currentVersion: string;
  recommendedVersion: string | null;
  priority: RiskLevel;
  reason: string;
  expectedBenefit: string;
  evidence: string[];
}

export interface SBOMAnalysis {
  id: string;
  name: string;
  format: 'cyclonedx' | 'spdx';
  analyzedAt: string;
  nodes: GraphNode[];
  links: GraphLink[];
  findings: VulnerabilityFinding[];
  recommendations: MitigationRecommendation[];
  stats: EcosystemStats;
  enrichmentStatus: 'pending' | 'completed' | 'partial' | 'failed';
  enrichment: {
    packagesEligible: number;
    packagesChecked: number;
    packagesFailed: number;
    packagesSkipped: number;
    batchesAttempted: number;
    batchesFailed: number;
    failureReason: 'upstream_unavailable' | 'partial_upstream_failure' | null;
  };
  warnings: string[];
}

export interface SimulationResult {
  scenario: 'compromised' | 'patched';
  target: GraphNode;
  impactedNodes: GraphNode[];
  affectedApplications: GraphNode[];
  paths: Array<{ target: GraphNode; nodes: GraphNode[] }>;
  maximumDepth: number;
  baselineRiskScore: number;
  scenarioRiskScore: number;
  riskReductionPercentage: number | null;
  explanation: string;
}

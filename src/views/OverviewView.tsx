import React from 'react';
import {
  GraphNode,
  GraphLink,
  EcosystemStats,
  MitigationRecommendation
} from '../types';
import { DependencyGraph } from '../components/graph/DependencyGraph';
import {
  Layers,
  ShieldAlert,
  Server,
  Radio,
  TrendingDown,
  Activity,
  ArrowUpRight,
  Zap,
  Lock,
  ChevronRight
} from 'lucide-react';
import { RiskBadge } from '../components/common/RiskBadge';

interface OverviewViewProps {
  stats: EcosystemStats;
  nodes: GraphNode[];
  links: GraphLink[];
  recommendations: MitigationRecommendation[];
  onSelectNode: (node: GraphNode) => void;
  onNavigateToSimulator: (nodeId?: string) => void;
  onNavigateToMitigation: () => void;
  onNavigateToRiskIntel: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  stats,
  nodes,
  links,
  recommendations,
  onSelectNode,
  onNavigateToSimulator,
  onNavigateToMitigation,
  onNavigateToRiskIntel,
}) => {
  const firstDependency = nodes.find(
    (node) => node.type === 'direct_dep' || node.type === 'transitive_dep',
  );
  const packageNodes = nodes.filter(
    (node) => node.type === 'direct_dep' || node.type === 'transitive_dep',
  );
  const highestRiskNode = [...packageNodes].sort(
    (a, b) =>
      Number(b.riskAssessmentStatus !== 'unavailable') -
        Number(a.riskAssessmentStatus !== 'unavailable') ||
      b.rippleRisk - a.rippleRisk ||
      b.dependentsCount - a.dependentsCount,
  )[0];
  const topRecommendation = recommendations[0];
  const kpis = [
    {
      label: 'DEPENDENCIES',
      value: stats.totalDependencies,
      trend: stats.dependenciesTrend,
      trendPositive: false,
      icon: Layers,
      color: 'text-blue-400',
      bg: 'bg-blue-500/10',
      border: 'border-blue-500/20',
      subtext: 'Direct & transitive packages',
    },
    {
      label: 'VULNERABILITIES',
      value: stats.totalVulnerabilities,
      trend: `${stats.vulnerabilitiesImmediate} immediate attention`,
      trendPositive: false,
      icon: ShieldAlert,
      color: 'text-amber-400',
      bg: 'bg-amber-500/10',
      border: 'border-amber-500/20',
      subtext: 'Known CVE security advisories',
    },
    {
      label: 'CRITICAL NODES',
      value: stats.criticalNodesCount,
      trend: 'High downstream exposure',
      trendPositive: false,
      icon: Radio,
      color: 'text-red-400',
      bg: 'bg-red-500/10',
      border: 'border-red-500/20',
      subtext: 'Multi-service cascade roots',
    },
    {
      label: 'APPLICATIONS',
      value: stats.totalApplications,
      trend: 'Connected applications',
      trendPositive: true,
      icon: Server,
      color: 'text-cyan-400',
      bg: 'bg-cyan-500/10',
      border: 'border-cyan-500/20',
      subtext: 'Microservices & internal apps',
    },
    {
      label: 'BLAST RADIUS',
      value: stats.averageBlastRadius,
      trend: 'Avg downstream reach of critical nodes',
      trendPositive: false,
      icon: Zap,
      color: 'text-orange-400',
      bg: 'bg-orange-500/10',
      border: 'border-orange-500/20',
      subtext: 'Consequence multiplier',
    },
    {
      label: 'RISK EXPOSURE',
      value: stats.riskExposureLevel,
      trend: stats.riskExposureTrend,
      trendPositive: true,
      icon: Activity,
      color: 'text-red-400',
      bg: 'bg-red-500/10',
      border: 'border-red-500/20',
      subtext: 'Ecosystem severity index',
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-6 pb-8">
      {/* Top Banner: Problem Statement & Value Proposition */}
      <div className="p-3.5 sm:p-4 rounded-lg bg-[#111925] border border-[#263244] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 rounded bg-blue-500/10 border border-blue-500/30 text-cyan-400 shrink-0 mt-0.5 sm:mt-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="text-[11px] sm:text-xs font-mono font-bold tracking-wider text-cyan-400">
                PARADIGM SHIFT: CONSEQUENCE-AWARE
              </span>
              <span className="px-1.5 py-0.5 rounded bg-blue-950 text-[9px] sm:text-[10px] font-mono text-blue-300 border border-blue-800">
                MAP → ASSESS → SIMULATE → PRIORITIZE → MITIGATE
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Traditional tools ask: <span className="text-slate-400 italic">"Which dependency is vulnerable?"</span>{' '}
              <strong className="text-slate-100">CyberDomino asks:</strong>{' '}
              <span className="text-cyan-300 font-semibold">"What happens if it fails? How large is the downstream blast radius?"</span>
            </p>
          </div>
        </div>

        <div className="w-full sm:w-auto flex items-center justify-end">
          <button
            onClick={() => onNavigateToSimulator(firstDependency?.id)}
            disabled={!firstDependency}
            className="w-full sm:w-auto justify-center px-3 py-2 sm:py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-mono font-semibold transition-colors flex items-center gap-1.5 shadow-md shadow-blue-600/20"
          >
            <Activity className="w-3.5 h-3.5" />
            Launch Ripple Simulation
          </button>
        </div>
      </div>

      {/* KPI Cards Grid: 2 columns on mobile, 3 on tablet, 6 on desktop */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3.5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="p-3 sm:p-4 rounded-lg bg-[#111925] border border-[#263244] hover:border-slate-600 transition-colors flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between text-slate-400 mb-1.5">
                  <span className="text-[9px] sm:text-[10px] font-mono tracking-wider uppercase font-semibold truncate">
                    {kpi.label}
                  </span>
                  <div className={`p-1 sm:p-1.5 rounded ${kpi.bg} ${kpi.color} shrink-0`}>
                    <Icon className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-slate-100 tracking-tight">
                  {kpi.value}
                </div>
              </div>

              <div className="mt-2.5 sm:mt-3 pt-2 border-t border-[#263244]/60">
                <p className="text-[10px] sm:text-[11px] font-mono text-slate-400 flex items-center gap-1 leading-tight truncate">
                  {kpi.trendPositive ? (
                    <TrendingDown className="w-3 h-3 text-emerald-400 inline shrink-0" />
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block shrink-0" />
                  )}
                  <span className={`truncate ${kpi.trendPositive ? 'text-emerald-400' : 'text-slate-300'}`}>
                    {kpi.trend}
                  </span>
                </p>
                <span className="text-[9px] sm:text-[9.5px] text-slate-500 block mt-0.5 truncate">
                  {kpi.subtext}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Centerpiece Visualization: Dependency Ecosystem Graph */}
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2">
          <div>
            <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-100 font-display flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
              DEPENDENCY ECOSYSTEM
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400">
              Interactive topological network. Node size indicates downstream blast radius.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[10px] sm:text-xs font-mono text-slate-400">
            <span>
              {nodes.length} components · {links.length} dependency links · {nodes.reduce((maxDepth, node) => Math.max(maxDepth, node.propagationDepth), 0)} maximum dependency depth
            </span>
          </div>
        </div>

        {/* Network Graph */}
        <DependencyGraph
          nodes={nodes}
          links={links}
          onSelectNode={onSelectNode}
          height={typeof window !== 'undefined' && window.innerWidth < 640 ? 400 : 560}
          showControls={true}
        />
      </div>

      {/* Bottom Row: Critical Hotspots & Quick Simulator Callouts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
        {/* Highest-risk component from current data */}
        <div className="p-4 rounded-lg bg-[#111925] border border-red-500/30 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-red-400 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                HIGHEST PRIORITY COMPONENT
              </span>
              <RiskBadge level={highestRiskNode?.risk || 'UNKNOWN'} size="sm" />
            </div>
            <h3 className="text-sm font-bold text-slate-100 font-mono">
              {highestRiskNode?.name || 'No package components'}
              {highestRiskNode && <span className="text-slate-400 font-normal"> v{highestRiskNode.version}</span>}
            </h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed">
              {highestRiskNode?.riskAssessmentStatus === 'unavailable'
                ? 'Vulnerability intelligence is unavailable for this component; the displayed position is based on graph reach only.'
                : highestRiskNode
                  ? `Reaches ${highestRiskNode.dependentsCount} downstream components and ${highestRiskNode.applicationsAffectedCount} application(s).`
                  : 'Upload an SBOM containing packages to calculate downstream impact.'}
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-[#263244] flex items-center justify-between">
            <span className="font-mono text-xs text-slate-400">
              Modeled score:{' '}
              <strong className="text-red-400 text-sm">
                {highestRiskNode?.riskAssessmentStatus === 'unavailable'
                  ? 'Not assessed'
                  : highestRiskNode
                    ? `${highestRiskNode.rippleRisk}/100`
                    : 'N/A'}
              </strong>
            </span>
            <button
              onClick={() => highestRiskNode && onNavigateToSimulator(highestRiskNode.id)}
              disabled={!highestRiskNode}
              className="px-2.5 py-1 rounded bg-red-950/60 hover:bg-red-900/60 border border-red-500/40 text-red-300 text-xs font-mono font-semibold transition-colors flex items-center gap-1"
            >
              Simulate Ripple
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Best supported mitigation recommendation */}
        <div className="p-4 rounded-lg bg-[#111925] border border-cyan-500/30 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-400">
                TOP EVIDENCE-BACKED RECOMMENDATION
              </span>
              {topRecommendation && <RiskBadge level={topRecommendation.priority} size="sm" />}
            </div>
            <h3 className="text-sm font-bold text-slate-100 font-display">
              {topRecommendation?.packageName || 'No recommendation available'}
            </h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed">
              {topRecommendation
                ? `${topRecommendation.reason} ${topRecommendation.expectedBenefit}`
                : 'No package-specific recommendation is available from the current source data.'}
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-[#263244] flex items-center justify-between">
            <span className="font-mono text-xs text-slate-400">
              Version evidence:{' '}
              <strong className="text-slate-200">
                {topRecommendation?.recommendedVersion || 'Not provided'}
              </strong>
            </span>
            <button
              onClick={onNavigateToMitigation}
              className="px-2.5 py-1 rounded bg-cyan-950/60 hover:bg-cyan-900/60 border border-cyan-500/40 text-cyan-300 text-xs font-mono font-semibold transition-colors flex items-center gap-1"
            >
              Mitigation Center
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Prioritized risk table link */}
        <div className="p-4 rounded-lg bg-[#111925] border border-[#263244] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                PRIORITIZATION ENGINE
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {packageNodes.filter((node) => node.riskAssessmentStatus !== 'unavailable').length} assessed
              </span>
            </div>
            <h3 className="text-sm font-bold text-slate-100 font-display">
              Dependency reach and advisory severity
            </h3>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed">
              Scores use the available source-provided severity and graph relationships. Unavailable intelligence is not reported as zero risk.
            </p>
          </div>

          <div className="mt-4 pt-3 border-t border-[#263244] flex items-center justify-between">
            <span className="font-mono text-xs text-slate-400">
              Sort by: <strong className="text-slate-200">Downstream Impact</strong>
            </span>
            <button
              onClick={onNavigateToRiskIntel}
              className="px-2.5 py-1 rounded bg-[#192333] hover:bg-[#202c40] border border-[#263244] text-slate-300 text-xs font-mono font-semibold transition-colors flex items-center gap-1"
            >
              View Ranking
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

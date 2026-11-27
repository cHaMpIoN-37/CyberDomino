import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, ShieldAlert, Wrench } from 'lucide-react';
import type { EcosystemStats, GraphNode, MitigationRecommendation } from '../types';
import { RiskBadge } from '../components/common/RiskBadge';
import { runSimulation } from '../services/api';

interface MitigationCenterViewProps {
  nodes: GraphNode[];
  recommendations: MitigationRecommendation[];
  stats: EcosystemStats;
  analysisId?: string;
  enrichmentStatus?: 'pending' | 'completed' | 'partial' | 'failed';
  onSelectNode: (node: GraphNode) => void;
}

export const MitigationCenterView: React.FC<MitigationCenterViewProps> = ({
  nodes,
  recommendations,
  stats,
  analysisId,
  enrichmentStatus = 'failed',
  onSelectNode,
}) => {
  const [selectedPackageId, setSelectedPackageId] = useState(recommendations[0]?.packageId || '');
  const [isComparing, setIsComparing] = useState(false);
  const [comparison, setComparison] = useState<Awaited<ReturnType<typeof runSimulation>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = recommendations.find((item) => item.packageId === selectedPackageId);
  const selectedNode = nodes.find((node) => node.id === selectedPackageId);
  const riskAssessed = stats.riskExposureLevel !== 'UNKNOWN';

  useEffect(() => {
    if (!recommendations.some((item) => item.packageId === selectedPackageId)) {
      setSelectedPackageId(recommendations[0]?.packageId || '');
      setComparison(null);
    }
  }, [recommendations, selectedPackageId]);

  const compareHypotheticalPatch = async () => {
    if (!analysisId || !selected) {
      setError('Upload and load an SBOM before comparing a mitigation scenario.');
      return;
    }
    setIsComparing(true);
    setError(null);
    try {
      setComparison(await runSimulation(analysisId, selected.packageId, 'patched'));
    } catch (compareError) {
      setError(compareError instanceof Error ? compareError.message : 'Mitigation scenario could not be calculated.');
    } finally {
      setIsComparing(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 pb-8">
      <div className="p-4 rounded-lg bg-[#111925] border border-[#263244] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100 font-display">
              EVIDENCE-BASED MITIGATION
            </h2>
            <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/40 text-[10px] font-mono text-cyan-300 font-bold">
              Advisory-linked
            </span>
          </div>
          <p className="text-xs text-slate-300 mt-1">
            Recommendations use source-provided affected package and fixed-version data; compatibility must be validated before upgrading.
          </p>
        </div>
        <div className="bg-[#0B111A] border border-[#263244] p-2.5 rounded-lg font-mono text-xs">
          <span className="text-slate-400 text-[10px] uppercase block">Current analyzed risk</span>
          <span className="text-xl font-bold text-slate-100">
            {riskAssessed ? `${stats.ecosystemRiskScore} / 100` : 'Not assessed'}
          </span>
        </div>
      </div>

      {recommendations.length === 0 ? (
        <div className="p-6 rounded-lg bg-[#111925] border border-[#263244] text-center">
          <AlertCircle className="w-6 h-6 text-slate-400 mx-auto mb-2" />
          <h3 className="text-sm font-semibold text-slate-200">No evidence-backed recommendations</h3>
          <p className="text-xs text-slate-400 mt-2 max-w-xl mx-auto">
            {enrichmentStatus === 'completed'
              ? 'No matching findings with a package association were returned for this SBOM.'
              : 'No package-specific findings were available. Vulnerability data may be incomplete; this is not a clean bill of health.'}
          </p>
        </div>
      ) : (
        <>
          <div>
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400 font-semibold mb-3">
              Source-backed recommendations ({recommendations.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {recommendations.map((recommendation) => {
                const isSelected = recommendation.packageId === selectedPackageId;
                return (
                  <button
                    key={recommendation.packageId}
                    type="button"
                    onClick={() => {
                      setSelectedPackageId(recommendation.packageId);
                      setComparison(null);
                      setError(null);
                    }}
                    className={`p-4 rounded-lg border text-left transition-colors ${
                      isSelected
                        ? 'bg-[#151E2B] border-cyan-400 shadow-lg shadow-cyan-500/10'
                        : 'bg-[#111925] border-[#263244] hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <RiskBadge level={recommendation.priority} size="sm" />
                      <span className="text-[10px] font-mono text-slate-400">
                        {recommendation.currentVersion}
                        {recommendation.recommendedVersion
                          ? ` → ${recommendation.recommendedVersion}`
                          : ' → version not provided'}
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-100">{recommendation.packageName}</h4>
                    <p className="text-xs text-slate-400 mt-2 leading-relaxed">{recommendation.reason}</p>
                    <p className="text-xs text-cyan-200 mt-2 leading-relaxed">{recommendation.expectedBenefit}</p>
                    <p className="text-[10px] text-slate-500 font-mono mt-3">
                      Evidence: {recommendation.evidence.slice(0, 3).join(', ')}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {selected && selectedNode && (
            <div className="p-4 sm:p-5 rounded-lg bg-[#111925] border border-[#263244] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      Hypothetical remediation: {selected.packageName}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">
                    {selected.recommendedVersion
                      ? `The source lists ${selected.recommendedVersion} as a fixed version.`
                      : 'The source does not identify a fixed version; review the advisory before choosing an upgrade.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectNode(selectedNode)}
                  className="px-3 py-2 rounded bg-[#0B111A] border border-[#263244] text-xs text-cyan-300 flex items-center gap-1.5"
                >
                  Inspect dependency <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={compareHypotheticalPatch}
                disabled={isComparing || !analysisId}
                className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-mono font-semibold flex items-center gap-2"
              >
                {isComparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                Compare hypothetical patch scenario
              </button>

              {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
              {comparison && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded bg-[#0B111A] border border-[#263244]">
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase block">Baseline modeled risk</span>
                    <span className="text-lg font-mono text-slate-100">
                      {riskAssessed ? comparison.baselineRiskScore : 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase block">Scenario modeled risk</span>
                    <span className="text-lg font-mono text-cyan-300">
                      {riskAssessed ? comparison.scenarioRiskScore : 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase block">Modeled reduction</span>
                    <span className="text-lg font-mono text-emerald-300">
                      {comparison.riskReductionPercentage === null
                        ? 'N/A'
                        : `${comparison.riskReductionPercentage}%`}
                    </span>
                  </div>
                  <p className="sm:col-span-3 text-xs text-amber-200">{comparison.explanation}</p>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

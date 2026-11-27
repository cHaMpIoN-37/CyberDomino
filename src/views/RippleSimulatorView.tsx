import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, Loader2, Play, RotateCcw, ShieldAlert, Sparkles, Wrench } from 'lucide-react';
import type { GraphLink, GraphNode, SimulationResult } from '../types';
import { DependencyGraph } from '../components/graph/DependencyGraph';
import { RiskBadge } from '../components/common/RiskBadge';
import { runSimulation } from '../services/api';

interface RippleSimulatorViewProps {
  nodes: GraphNode[];
  links: GraphLink[];
  analysisId?: string;
  selectedNode: GraphNode | null;
  onSelectNode: (node: GraphNode) => void;
  onNavigateToMitigation: () => void;
}

type Scenario = SimulationResult['scenario'];

const simulateLocally = (
  nodes: GraphNode[],
  links: GraphLink[],
  targetNodeId: string,
  scenario: Scenario,
): SimulationResult => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const target = byId.get(targetNodeId);
  if (!target) throw new Error('Select a component in the current graph.');
  const outgoing = new Map<string, string[]>();
  for (const link of links) {
    const adjacent = outgoing.get(link.source) || [];
    adjacent.push(link.target);
    outgoing.set(link.source, adjacent);
  }
  const paths = new Map<string, string[]>();
  const queue = scenario === 'compromised' ? [target.id] : [];
  if (scenario === 'compromised') paths.set(target.id, [target.id]);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    for (const next of (outgoing.get(current) || []).sort()) {
      if (paths.has(next)) continue;
      paths.set(next, [...(paths.get(current) || []), next]);
      queue.push(next);
    }
  }
  const impactedNodes = [...paths.keys()]
    .filter((id) => id !== target.id)
    .map((id) => byId.get(id))
    .filter((node): node is GraphNode => Boolean(node))
    .sort((a, b) => a.name.localeCompare(b.name));
  const affectedApplications = impactedNodes.filter((node) => node.type === 'application');
  const resultPaths = affectedApplications.map((application) => ({
    target: application,
    nodes: (paths.get(application.id) || [])
      .map((id) => byId.get(id))
      .filter((node): node is GraphNode => Boolean(node)),
  }));
  const assessedRisk = nodes.filter((node) => node.riskAssessmentStatus !== 'unavailable');
  const baselineRiskScore = assessedRisk.reduce((max, node) => Math.max(max, node.rippleRisk), 0);
  const scenarioRiskScore = scenario === 'patched'
    ? assessedRisk
        .filter((node) => node.id !== target.id)
        .reduce((max, node) => Math.max(max, node.rippleRisk), 0)
    : [target, ...impactedNodes]
        .filter((node) => node.riskAssessmentStatus !== 'unavailable')
        .reduce((max, node) => Math.max(max, node.rippleRisk), 0);
  return {
    scenario,
    target,
    impactedNodes,
    affectedApplications,
    paths: resultPaths,
    maximumDepth: Math.max(0, ...resultPaths.map((path) => path.nodes.length - 1)),
    baselineRiskScore,
    scenarioRiskScore,
    riskReductionPercentage:
      scenario === 'patched' && baselineRiskScore > 0
        ? Math.round(((baselineRiskScore - scenarioRiskScore) / baselineRiskScore) * 100)
        : null,
    explanation: scenario === 'patched'
      ? 'Hypothetical scenario that excludes this component from the current risk ranking. It does not modify the SBOM or verify that a fix exists.'
      : 'Hypothetical compromise scenario based solely on the displayed dependency graph; it is not evidence of an incident.',
  };
};

export const RippleSimulatorView: React.FC<RippleSimulatorViewProps> = ({
  nodes,
  links,
  analysisId,
  selectedNode,
  onSelectNode,
  onNavigateToMitigation,
}) => {
  const firstDependency = nodes.find(
    (node) => node.type === 'direct_dep' || node.type === 'transitive_dep',
  );
  const [selectedPackageId, setSelectedPackageId] = useState(
    selectedNode?.id || firstDependency?.id || nodes[0]?.id || '',
  );
  const [scenario, setScenario] = useState<Scenario>('compromised');
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (selectedNode && selectedNode.id !== selectedPackageId) {
      setSelectedPackageId(selectedNode.id);
      setResult(null);
    }
  }, [selectedNode, selectedPackageId]);

  const reset = () => {
    setResult(null);
    setError(null);
    setScenario('compromised');
  };

  const startSimulation = async () => {
    if (!selectedPackageId) {
      setError('This SBOM does not contain a component to simulate.');
      return;
    }
    setIsRunning(true);
    setError(null);
    try {
      const simulation = analysisId
        ? await runSimulation(analysisId, selectedPackageId, scenario)
        : simulateLocally(nodes, links, selectedPackageId, scenario);
      setResult(simulation);
    } catch (simulationError) {
      setError(simulationError instanceof Error ? simulationError.message : 'Simulation could not be completed.');
    } finally {
      setIsRunning(false);
    }
  };

  const riskAssessed = result?.target.riskAssessmentStatus !== 'unavailable';
  const highlightedIds = result
    ? new Set([result.target.id, ...result.impactedNodes.map((node) => node.id)])
    : new Set<string>();

  return (
    <div className="space-y-4 sm:space-y-6 pb-10">
      <div className="p-4 rounded-lg bg-[#111925] border border-[#263244] flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100 font-display">
              RIPPLE IMPACT SIMULATOR
            </h2>
            <span className="px-2 py-0.5 rounded bg-blue-950/60 border border-blue-500/40 text-[10px] font-mono text-cyan-300 font-bold">
              Graph-derived
            </span>
          </div>
          <p className="text-xs text-slate-300 mt-1">
            Model propagation using only the dependency links in the current SBOM.
          </p>
        </div>
        {result && (
          <button
            type="button"
            onClick={reset}
            className="px-3 py-2 rounded text-xs font-mono text-slate-300 border border-[#263244] flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset scenario
          </button>
        )}
      </div>

      <div className="p-4 rounded-lg bg-[#111925] border border-[#263244] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <label htmlFor="simulation-target" className="text-xs font-mono uppercase tracking-wider text-slate-400 font-semibold">
            Target component
          </label>
          <select
            id="simulation-target"
            value={selectedPackageId}
            onChange={(event) => {
              setSelectedPackageId(event.target.value);
              setResult(null);
              setError(null);
            }}
            disabled={isRunning}
            className="bg-[#0B111A] border border-[#263244] text-xs font-mono text-cyan-300 rounded px-3 py-2"
          >
            {nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.name} {node.version !== 'UNKNOWN' ? `v${node.version}` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setScenario('compromised')}
            className={`px-3 py-2 rounded text-xs font-mono border ${
              scenario === 'compromised'
                ? 'bg-red-950/60 border-red-500/50 text-red-200'
                : 'bg-[#0B111A] border-[#263244] text-slate-400'
            }`}
          >
            Assume compromised
          </button>
          <button
            type="button"
            onClick={() => setScenario('patched')}
            className={`px-3 py-2 rounded text-xs font-mono border ${
              scenario === 'patched'
                ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
                : 'bg-[#0B111A] border-[#263244] text-slate-400'
            }`}
          >
            What if excluded?
          </button>
          <button
            type="button"
            onClick={startSimulation}
            disabled={isRunning || nodes.length === 0}
            className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-mono font-bold flex items-center gap-2"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            Run simulation
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded bg-red-950/30 border border-red-500/30 text-xs text-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      <DependencyGraph
        nodes={nodes}
        links={links}
        selectedNodeId={selectedPackageId}
        onSelectNode={onSelectNode}
        simulatingNodeId={scenario === 'compromised' && result ? result.target.id : null}
        simulationStep={result ? 5 : 0}
        height={typeof window !== 'undefined' && window.innerWidth < 640 ? 400 : 560}
        showControls
      />

      {result && (
        <div className="space-y-4">
          <div className="p-4 rounded-lg bg-[#111925] border border-[#263244]">
            <div className="flex items-center gap-2 mb-3">
              {scenario === 'compromised'
                ? <ShieldAlert className="w-4 h-4 text-red-400" />
                : <Sparkles className="w-4 h-4 text-emerald-400" />}
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-200 font-semibold">
                {scenario === 'compromised' ? 'Hypothetical blast-radius results' : 'Hypothetical exclusion comparison'}
              </h3>
              <RiskBadge level={result.target.risk} size="sm" />
            </div>
            <p className="text-xs text-slate-400 mb-4">{result.explanation}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Metric label="Components reached" value={scenario === 'compromised' ? result.impactedNodes.length : 0} />
              <Metric label="Applications reached" value={scenario === 'compromised' ? result.affectedApplications.length : 0} />
              <Metric label="Maximum path depth" value={scenario === 'compromised' ? result.maximumDepth : 0} />
              <Metric
                label="Modeled risk"
                value={!riskAssessed ? 'N/A' : `${result.scenarioRiskScore}/100`}
              />
            </div>
            {scenario === 'patched' && (
              <div className="mt-4 p-3 rounded bg-amber-950/20 border border-amber-500/30 text-xs text-amber-200">
                This what-if excludes the selected component from the risk ranking. It does not change the SBOM or confirm that a fixed version exists.
              </div>
            )}
          </div>

          {scenario === 'compromised' && (
            <div className="p-4 rounded-lg bg-[#111925] border border-[#263244]">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-200 font-semibold">
                    Dependency paths to applications
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Paths follow recorded dependency edges from {result.target.name}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onNavigateToMitigation}
                  className="px-3 py-2 rounded bg-cyan-950/50 border border-cyan-500/30 text-xs text-cyan-200 flex items-center gap-1.5"
                >
                  Review recommendations <Wrench className="w-3.5 h-3.5" />
                </button>
              </div>
              {result.paths.length > 0 ? (
                <div className="space-y-2">
                  {result.paths.map((path) => (
                    <div key={path.target.id} className="p-3 rounded bg-[#0B111A] border border-[#263244]">
                      <p className="text-xs font-semibold text-slate-100">{path.target.name}</p>
                      <p className="text-[11px] text-cyan-200 mt-1 flex flex-wrap items-center gap-1">
                        {path.nodes.map((node, index) => (
                          <React.Fragment key={node.id}>
                            {index > 0 && <ArrowRight className="w-3 h-3" />}
                            <span>{node.name}</span>
                          </React.Fragment>
                        ))}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">No downstream application path was found in the SBOM graph.</p>
              )}
            </div>
          )}
          {highlightedIds.size > 0 && (
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              <Activity className="w-3 h-3" />
              Simulation result includes {highlightedIds.size} graph nodes, including the selected target.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const Metric: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="p-3 rounded bg-[#0B111A] border border-[#263244]">
    <span className="text-xl font-mono font-bold text-cyan-300 block">{value}</span>
    <span className="text-[11px] text-slate-400">{label}</span>
  </div>
);

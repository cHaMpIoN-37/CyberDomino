import React from 'react';
import { Download, FileText } from 'lucide-react';
import type { SBOMAnalysis } from '../types';
import { RiskBadge } from '../components/common/RiskBadge';

interface ReportsViewProps {
  analysis: SBOMAnalysis | null;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ analysis }) => {
  const downloadReport = () => {
    if (!analysis) return;
    const blob = new Blob([JSON.stringify(analysis, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cyberdomino-${analysis.format}-analysis.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="p-4 rounded-lg bg-[#111925] border border-[#263244] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100 font-display flex items-center gap-2">
            <FileText className="w-4 h-4 text-cyan-400" />
            SBOM ANALYSIS REPORT
          </h2>
          <p className="text-xs text-slate-300 mt-1">
            Export the parsed inventory, dependency graph, source-attributed findings, risk scores, and recommendations.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadReport}
          disabled={!analysis}
          className="px-3.5 py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-mono font-semibold flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          Download JSON
        </button>
      </div>

      {!analysis ? (
        <div className="p-6 rounded-lg bg-[#111925] border border-[#263244] text-center text-xs text-slate-400">
          Upload an SBOM to generate an analysis report. No demo report data is exported.
        </div>
      ) : (
        <>
          <div className="p-4 rounded-lg bg-[#111925] border border-[#263244] flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[10px] uppercase font-mono text-slate-500">Analyzed document</span>
              <h3 className="text-sm font-semibold text-slate-100">{analysis.name}</h3>
              <p className="text-[11px] text-slate-400">
                {analysis.format.toUpperCase()} · {new Date(analysis.analyzedAt).toLocaleString()}
              </p>
            </div>
            <RiskBadge level={analysis.stats.riskExposureLevel} size="md" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ReportSection
              title="Inventory and topology"
              details={[
                `${analysis.stats.totalDependencies} package dependencies`,
                `${analysis.links.length} recorded dependency relationships`,
                `${analysis.stats.totalApplications} application root(s)`,
                `${analysis.stats.averageBlastRadius} average downstream reach among affected packages`,
              ]}
            />
            <ReportSection
              title="Risk and enrichment"
              details={[
                `${analysis.findings.length} source-attributed finding(s)`,
                `OSV enrichment status: ${analysis.enrichmentStatus}`,
                analysis.stats.riskExposureLevel === 'UNKNOWN'
                  ? 'Risk not assessed for components without source data'
                  : `Highest modeled risk score: ${analysis.stats.ecosystemRiskScore}/100`,
                `${analysis.recommendations.length} evidence-backed mitigation recommendation(s)`,
              ]}
            />
            <ReportSection
              title="Findings"
              details={analysis.findings.length > 0
                ? analysis.findings.slice(0, 20).map(
                    (finding) => `${finding.id} · ${finding.packageName}@${finding.packageVersion} · ${finding.source} · ${finding.severity || 'severity unavailable'}`,
                  )
                : ['No source-provided findings were associated with a package.']}
            />
            <ReportSection
              title="Analysis warnings"
              details={analysis.warnings.length > 0
                ? analysis.warnings
                : ['No parser or enrichment warnings.']}
            />
          </div>
        </>
      )}
    </div>
  );
};

const ReportSection: React.FC<{ title: string; details: string[] }> = ({ title, details }) => (
  <section className="p-4 rounded-lg bg-[#111925] border border-[#263244]">
    <h3 className="text-xs font-mono uppercase tracking-wider text-cyan-300 font-semibold mb-3">
      {title}
    </h3>
    <ul className="space-y-2">
      {details.map((detail) => (
        <li key={detail} className="text-xs text-slate-300 leading-relaxed">
          {detail}
        </li>
      ))}
    </ul>
  </section>
);

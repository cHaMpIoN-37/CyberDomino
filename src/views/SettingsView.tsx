import React from 'react';
import { AlertCircle, GitBranch, Sliders } from 'lucide-react';

export const SettingsView: React.FC = () => (
  <div className="space-y-5 pb-8 max-w-4xl">
    <div className="p-4 rounded-lg bg-[#111925] border border-[#263244]">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-100 font-display flex items-center gap-2">
        <Sliders className="w-4 h-4 text-cyan-400" />
        ANALYSIS CONFIGURATION
      </h2>
      <p className="text-xs text-slate-300 mt-1">
        The following fixed model and data-source boundaries apply to the current SBOM integration.
      </p>
    </div>

    <section className="p-5 rounded-lg bg-[#111925] border border-[#263244] space-y-3">
      <h3 className="text-xs font-mono uppercase tracking-wider text-slate-200 font-semibold">
        Ripple score model
      </h3>
      <p className="text-sm text-cyan-200 font-mono">
        min(100, severity base + downstream reach + application reach + dependency depth)
      </p>
      <ul className="space-y-2 text-xs text-slate-300">
        <li>CVSS base: source-provided numeric CVSS × 10; otherwise a documented severity-category weight.</li>
        <li>Downstream reach: 2 points per reachable component, capped at 20.</li>
        <li>Application reach: 3 points per reachable application, capped at 10.</li>
        <li>Dependency depth: 2 points per level beyond the first, capped at 10.</li>
      </ul>
    </section>

    <section className="p-5 rounded-lg bg-[#111925] border border-[#263244] space-y-3">
      <h3 className="text-xs font-mono uppercase tracking-wider text-slate-200 font-semibold">
        Intelligence sources
      </h3>
      <div className="p-3 rounded bg-[#0B111A] border border-[#263244] flex items-start gap-2">
        <GitBranch className="w-4 h-4 text-cyan-400 mt-0.5" />
        <div>
          <span className="text-xs font-semibold text-slate-200">SBOM and OSV</span>
          <p className="text-[11px] text-slate-400 mt-1">
            Embedded SBOM findings are retained. Version-specific PURLs are queried through OSV with bounded batches, timeouts, transient-error retries, and a persistent expiring cache.
          </p>
        </div>
      </div>
      <div className="p-3 rounded bg-amber-950/20 border border-amber-500/30 flex items-start gap-2">
        <AlertCircle className="w-4 h-4 text-amber-300 mt-0.5" />
        <p className="text-[11px] text-amber-100">
          EPSS, CISA KEV, OpenSSF Scorecard, repository integrations, and adjustable scoring controls are not connected. Missing values remain unavailable rather than being inferred.
        </p>
      </div>
    </section>
  </div>
);

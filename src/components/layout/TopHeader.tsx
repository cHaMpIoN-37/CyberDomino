import React, { useState } from 'react';
import {
  Search,
  Bell,
  RefreshCw,
  UploadCloud,
  Clock,
  AlertTriangle,
  Menu,
  LogOut,
} from 'lucide-react';
import { GraphNode, VulnerabilityFinding } from '../../types';

interface TopHeaderProps {
  title: string;
  subtitle: string;
  onOpenUploadSBOM: () => void;
  onSelectNodeByName?: (name: string) => void;
  availableNodes?: GraphNode[];
  findings?: VulnerabilityFinding[];
  analyzedAt?: string;
  onToggleMobileMenu?: () => void;
  userEmail: string;
  onLogout: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  title,
  subtitle,
  onOpenUploadSBOM,
  onSelectNodeByName,
  availableNodes = [],
  findings = [],
  analyzedAt,
  onToggleMobileMenu,
  userEmail,
  onLogout,
}) => {
  const [showNotifications, setShowNotifications] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchResults, setShowSearchResults] = useState(false);

  const filteredSearchNodes = availableNodes.filter((n) =>
    n.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <header className="h-16 bg-[#0B111A] border-b border-[#263244] px-3 sm:px-6 flex items-center justify-between z-20 shrink-0 select-none">
      {/* Left: Mobile hamburger + Page Title */}
      <div className="flex items-center gap-2.5 min-w-0">
        {onToggleMobileMenu && (
          <button
            onClick={onToggleMobileMenu}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#151E2B] md:hidden shrink-0"
            aria-label="Toggle navigation menu"
          >
            <Menu className="w-5 h-5 text-cyan-400" />
          </button>
        )}

        <div className="min-w-0">
          <h1 className="text-sm sm:text-base font-bold text-slate-100 font-display tracking-tight truncate">
            {title}
          </h1>
          <p className="hidden sm:block text-xs text-slate-400 font-sans truncate max-w-xs md:max-w-md">
            {subtitle}
          </p>
        </div>
      </div>

      {/* Right: Actions, Search, Notifications, User */}
      <div className="flex items-center gap-2 sm:gap-3.5 shrink-0">
        {/* Global Node Quick Search (hidden on mobile/tablet to preserve room) */}
        <div className="relative hidden lg:block">
          <div className="flex items-center bg-[#111925] border border-[#263244] rounded-md px-2.5 py-1.5 focus-within:border-blue-500 transition-colors">
            <Search className="w-3.5 h-3.5 text-slate-400 mr-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setShowSearchResults(true);
              }}
              onFocus={() => setShowSearchResults(true)}
              placeholder="Search dependency or service..."
              className="bg-transparent text-xs text-slate-200 placeholder-slate-500 w-48 focus:outline-none font-mono"
            />
          </div>

          {/* Autocomplete dropdown */}
          {showSearchResults && searchQuery.trim() && (
            <div className="absolute top-full mt-1 left-0 right-0 bg-[#111925] border border-[#263244] rounded-md shadow-2xl z-50 overflow-hidden font-mono text-xs max-h-56 overflow-y-auto">
              {filteredSearchNodes.length > 0 ? (
                filteredSearchNodes.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => {
                      if (onSelectNodeByName) onSelectNodeByName(n.name);
                      setSearchQuery('');
                      setShowSearchResults(false);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#192333] flex items-center justify-between border-b border-[#263244]/50 last:border-0 text-slate-200"
                  >
                    <span>{n.name} <span className="text-[10px] text-slate-400">v{n.version}</span></span>
                    <span className="text-[10px] text-red-400 font-bold">
                      {n.riskAssessmentStatus === 'unavailable' ? 'Not assessed' : `${n.rippleRisk}/100`}
                    </span>
                  </button>
                ))
              ) : (
                <div className="p-2.5 text-slate-500 text-center text-[11px]">No node matched</div>
              )}
            </div>
          )}
        </div>

        {/* Ingest SBOM Button */}
        <button
          onClick={onOpenUploadSBOM}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded bg-[#111925] hover:bg-[#151E2B] border border-[#263244] text-xs font-mono font-medium text-cyan-300 hover:border-cyan-500/50 transition-colors"
          title="Upload Software Bill of Materials (SBOM)"
        >
          <UploadCloud className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="hidden sm:inline">Upload SBOM</span>
        </button>

        <div className="hidden xl:block max-w-40 truncate text-[11px] text-slate-400" title={userEmail}>
          {userEmail}
        </div>
        <button
          onClick={onLogout}
          className="flex items-center gap-1.5 rounded border border-[#263244] bg-[#111925] px-2.5 py-1.5 text-xs text-slate-300 transition-colors hover:border-red-500/40 hover:text-red-200"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Sign out</span>
        </button>

        <div className="hidden md:flex items-center gap-1.5 text-slate-400 text-xs font-mono bg-[#111925] border border-[#263244] px-2.5 py-1.5 rounded">
            <Clock className="w-3 h-3 text-slate-500" />
            <span className="text-[11px]">
              {analyzedAt ? `Analyzed ${new Date(analyzedAt).toLocaleString()}` : 'No SBOM analyzed'}
            </span>
        </div>

        {/* Notifications Icon with popover */}
        <div className="relative">
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="relative p-1.5 sm:p-2 rounded bg-[#111925] hover:bg-[#151E2B] border border-[#263244] text-slate-400 hover:text-slate-200 transition-colors"
            aria-label="Security alerts"
          >
            <Bell className="w-4 h-4" />
            {findings.length > 0 && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#0B111A]" />
            )}
          </button>

          {showNotifications && (
            <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-[#111925] border border-[#263244] rounded-lg shadow-2xl p-3 z-50 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-[#263244]">
                <span className="font-semibold text-slate-200 font-display">
                  Recorded Findings ({findings.length})
                </span>
                <span className="text-[10px] font-mono text-slate-500">SBOM / OSV</span>
              </div>
              <div className="space-y-2.5 py-2">
                {findings.length > 0 ? findings.slice(0, 5).map((finding) => (
                  <div key={`${finding.packageId}:${finding.id}`} className="p-2 rounded bg-[#151E2B] border border-[#263244] text-slate-300">
                    <div className="flex items-center gap-1 text-amber-300 font-bold font-mono text-[11px]">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {finding.id} · {finding.packageName}
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {finding.severity || 'Severity not provided'} · Source: {finding.source}
                    </p>
                  </div>
                )) : (
                  <p className="p-2 text-[11px] text-slate-400">
                    {analyzedAt ? 'No findings were returned for this analysis.' : 'Upload an SBOM to see recorded findings.'}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* User avatar */}
        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-mono text-xs font-semibold text-slate-200 shrink-0">
          SA
        </div>
      </div>
    </header>
  );
};
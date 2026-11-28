import type { EcosystemStats, GraphNode, SBOMAnalysis } from './types';
import React, { useEffect, useState } from 'react';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { OverviewView } from './views/OverviewView';
import { DependencyGraphView } from './views/DependencyGraphView';
import { RiskIntelligenceView } from './views/RiskIntelligenceView';
import { RippleSimulatorView } from './views/RippleSimulatorView';
import { MitigationCenterView } from './views/MitigationCenterView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';
import { DependencyDrawer } from './components/common/DependencyDrawer';
import { ExplainRiskModal } from './components/common/ExplainRiskModal';
import { UploadSBOMModal } from './components/common/UploadSBOMModal';
import { DemoGuideModal } from './components/common/DemoGuideModal';
import { AuthScreen } from './components/common/AuthScreen';
import {
  ApiError,
  currentUser as fetchCurrentUser,
  fetchSBOM,
  listSBOMs,
  logout as logoutUser,
  UNAUTHORIZED_EVENT,
  type AuthenticatedUser,
} from './services/api';

export default function App() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<string>('overview');
  const [analysis, setAnalysis] = useState<SBOMAnalysis | null>(null);
  const nodes = analysis?.nodes || [];
  const links = analysis?.links || [];
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isExplainModalOpen, setIsExplainModalOpen] = useState(false);
  const [explainModalNode, setExplainModalNode] = useState<GraphNode | null>(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isDemoGuideOpen, setIsDemoGuideOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const restoreLatestAnalysis = async () => {
    setAnalysis(null);
    setSelectedNode(null);
    const saved = await listSBOMs();
    if (saved.analyses[0]) {
      setAnalysis(await fetchSBOM(saved.analyses[0].id));
    }
  };

  useEffect(() => {
    let active = true;
    const handleUnauthorized = () => {
      setUser(null);
      setAnalysis(null);
      setAuthError(null);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    const restoreSession = async () => {
      try {
        const session = await fetchCurrentUser();
        if (!active) return;
        setUser(session.user);
        try {
          await restoreLatestAnalysis();
        } catch (error) {
          if (active) {
            setAuthError(error instanceof Error ? error.message : 'Saved analyses could not be loaded.');
          }
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          if (active) setUser(null);
        } else if (active) {
          setAuthError(error instanceof Error ? error.message : 'Authentication service is unavailable.');
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    };
    void restoreSession();
    return () => {
      active = false;
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, []);

  const handleAuthenticated = async (authenticatedUser: AuthenticatedUser) => {
    setUser(authenticatedUser);
    setAuthError(null);
    try {
      await restoreLatestAnalysis();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Saved analyses could not be loaded.');
    }
  };

  const handleLogout = async () => {
    try {
      await logoutUser();
      setUser(null);
      setAnalysis(null);
      setAuthError(null);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Sign out failed.');
    }
  };

  const emptyStats: EcosystemStats = {
    totalDependencies: 0,
    dependenciesTrend: 'Upload an SBOM to begin',
    totalVulnerabilities: 0,
    vulnerabilitiesImmediate: 0,
    criticalNodesCount: 0,
    totalApplications: 0,
    averageBlastRadius: '0x',
    riskExposureLevel: 'UNKNOWN',
    riskExposureTrend: 'No analysis available',
    ecosystemRiskScore: 0,
  };
  const currentStats = analysis?.stats || emptyStats;

  // Handle node selection from graph or list
  const handleSelectNode = (node: GraphNode) => {
    setSelectedNode(node);
    setIsDrawerOpen(true);
  };

  const handleSelectNodeByName = (name: string) => {
    const found = nodes.find((n) => n.name.toLowerCase() === name.toLowerCase());
    if (found) {
      setSelectedNode(found);
      setIsDrawerOpen(true);
    }
  };

  // Handle opening Explain Risk modal
  const handleOpenExplainRisk = (node: GraphNode) => {
    setExplainModalNode(node);
    setIsExplainModalOpen(true);
  };

  // Cross-view shortcuts
  const handleNavigateToSimulator = (target?: GraphNode | string) => {
    const targetNode = typeof target === 'string'
      ? nodes.find((node) => node.id === target)
      : target;
    if (targetNode) setSelectedNode(targetNode);
    setActiveView('ripple-simulator');
    setIsDrawerOpen(false);
  };

  const handleNavigateToMitigation = (_targetNodeId?: string) => {
    setActiveView('mitigation-center');
    setIsDrawerOpen(false);
  };

  const handleSBOMUploaded = (uploadedAnalysis: SBOMAnalysis) => {
    setAnalysis(uploadedAnalysis);
    setSelectedNode(null);
    setIsDrawerOpen(false);
    setActiveView('overview');
  };

  // Demo Guide 8-step executor
  const handleExecuteDemoStep = (stepNumber: number) => {
    const followRedirectsNode = nodes.find((n) => n.id === 'dep-follow-redirects') || nodes[0];

    switch (stepNumber) {
      case 1:
        setActiveView('overview');
        setIsDrawerOpen(false);
        setIsExplainModalOpen(false);
        break;
      case 2:
        setActiveView('overview');
        break;
      case 3:
        setActiveView('graph');
        setIsDrawerOpen(false);
        break;
      case 4:
        setActiveView('graph');
        setSelectedNode(followRedirectsNode);
        setIsDrawerOpen(true);
        break;
      case 5:
        setExplainModalNode(followRedirectsNode);
        setIsExplainModalOpen(true);
        break;
      case 6:
        setActiveView('ripple-simulator');
        setIsExplainModalOpen(false);
        setIsDrawerOpen(false);
        setSelectedNode(followRedirectsNode);
        break;
      case 7:
        setActiveView('ripple-simulator');
        break;
      case 8:
        setActiveView('mitigation-center');
        break;
      default:
        setActiveView('overview');
    }
  };

  // View context titles
  const viewMeta: Record<string, { title: string; subtitle: string }> = {
    overview: {
      title: 'Supply Chain Overview',
      subtitle: 'Understand where dependency risk exists and how it can propagate.',
    },
    graph: {
      title: 'Dependency Graph',
      subtitle: 'Interactive topological mapping of direct and deep transitive open-source packages.',
    },
    'risk-intelligence': {
      title: 'Risk Intelligence',
      subtitle: 'Prioritize dependencies by ecosystem consequence, not severity alone.',
    },
    'ripple-simulator': {
      title: 'Ripple Simulator',
      subtitle: 'Simulate how a dependency compromise propagates through your ecosystem.',
    },
    'mitigation-center': {
      title: 'Mitigation Center',
      subtitle: 'Find the intervention that reduces the greatest downstream exposure.',
    },
    reports: {
      title: 'Reports & Governance',
      subtitle: 'Executive summaries, exportable JSON manifests, and consequence audits.',
    },
    settings: {
      title: 'Settings & Algorithms',
      subtitle: 'Review the scoring model and intelligence sources used by SBOM analysis.',
    },
  };

  const currentMeta = viewMeta[activeView] || viewMeta.overview;

  if (authLoading) {
    return <main className="min-h-screen bg-[#070B12] text-slate-300 grid place-items-center">Loading secure workspace...</main>;
  }
  if (!user && authError) {
    return (
      <main className="min-h-screen bg-[#070B12] text-slate-100 flex flex-col items-center justify-center gap-4 p-6 text-center">
        <p role="alert" className="text-sm text-red-300">{authError}</p>
        <button onClick={() => window.location.reload()} className="rounded border border-[#263244] px-4 py-2 text-sm text-cyan-300">
          Retry connection
        </button>
      </main>
    );
  }
  if (!user) return <AuthScreen onAuthenticated={(authenticatedUser) => void handleAuthenticated(authenticatedUser)} />;

  return (
    <div className="flex h-screen w-screen bg-[#070B12] text-slate-100 overflow-hidden font-sans select-none">
      {/* Sidebar Navigation */}
      <Sidebar
        activeView={activeView}
        onNavigate={(view) => setActiveView(view)}
        onOpenDemoGuide={() => setIsDemoGuideOpen(true)}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        hasAnalysis={Boolean(analysis)}
        nodeCount={nodes.length}
      />

      {/* Main App Content Area */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        {/* Top Header */}
        <TopHeader
          title={currentMeta.title}
          subtitle={currentMeta.subtitle}
          onOpenUploadSBOM={() => setIsUploadModalOpen(true)}
          onSelectNodeByName={handleSelectNodeByName}
          availableNodes={nodes}
          findings={analysis?.findings}
          analyzedAt={analysis?.analyzedAt}
          onToggleMobileMenu={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          userEmail={user.email}
          onLogout={() => void handleLogout()}
        />

        {/* Dynamic View Scroll Area */}
        <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-3 sm:py-5 cyber-scrollbar">
          {authError && (
            <div role="alert" className="mb-4 rounded border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
              {authError}
            </div>
          )}
          {analysis && (
            <div
              role="status"
              className={`mb-4 rounded border px-3 py-2 text-xs ${
                analysis.enrichmentStatus === 'completed'
                  ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
                  : 'border-amber-500/30 bg-amber-950/20 text-amber-200'
              }`}
            >
              {analysis.name} · {analysis.format.toUpperCase()} · OSV enrichment: {analysis.enrichmentStatus}.
              {analysis.enrichmentStatus !== 'completed' &&
                ' Components without a completed vulnerability check remain unassessed.'}
            </div>
          )}
          {!analysis && activeView !== 'overview' && activeView !== 'settings' && (
            <div className="min-h-[420px] grid place-items-center">
              <section className="w-full max-w-md rounded-lg border border-[#263244] bg-[#111925] p-8 text-center space-y-4">
                <h2 className="text-base font-semibold text-slate-100">No data available</h2>
                <p className="text-xs text-slate-400">Upload an SBOM to enable this workspace view.</p>
                <button
                  onClick={() => setIsUploadModalOpen(true)}
                  className="rounded bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  Upload SBOM
                </button>
              </section>
            </div>
          )}
          {activeView === 'overview' && (
            <OverviewView
              stats={currentStats}
              nodes={nodes}
              links={links}
              recommendations={analysis?.recommendations || []}
              onSelectNode={handleSelectNode}
              onNavigateToSimulator={handleNavigateToSimulator}
              onNavigateToMitigation={handleNavigateToMitigation}
              onNavigateToRiskIntel={() => setActiveView('risk-intelligence')}
            />
          )}

          {activeView === 'graph' && analysis && (
            <DependencyGraphView
              nodes={nodes}
              links={links}
              selectedNode={selectedNode}
              onSelectNode={handleSelectNode}
              onSimulate={handleNavigateToSimulator}
              onMitigate={() => setActiveView('mitigation-center')}
              onExplainRisk={handleOpenExplainRisk}
            />
          )}

          {activeView === 'risk-intelligence' && analysis && (
            <RiskIntelligenceView
              nodes={nodes}
              onSelectNode={handleSelectNode}
              onSimulate={handleNavigateToSimulator}
              onMitigate={handleNavigateToMitigation}
              onExplainRisk={handleOpenExplainRisk}
            />
          )}

          {activeView === 'ripple-simulator' && analysis && (
            <RippleSimulatorView
              nodes={nodes}
              links={links}
              analysisId={analysis?.id}
              selectedNode={selectedNode}
              onSelectNode={handleSelectNode}
              onNavigateToMitigation={handleNavigateToMitigation}
            />
          )}

          {activeView === 'mitigation-center' && analysis && (
            <MitigationCenterView
              nodes={nodes}
              recommendations={analysis?.recommendations || []}
              stats={currentStats}
              analysisId={analysis?.id}
              enrichmentStatus={analysis?.enrichmentStatus}
              onSelectNode={handleSelectNode}
            />
          )}

          {activeView === 'reports' && analysis && (
            <ReportsView
              analysis={analysis}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView />
          )}
        </main>
      </div>

      {/* Interactive Inspection Slide-out Drawer */}
      <DependencyDrawer
        isOpen={isDrawerOpen}
        node={selectedNode}
        onClose={() => setIsDrawerOpen(false)}
        onSimulate={handleNavigateToSimulator}
        onMitigate={() => {
          setIsDrawerOpen(false);
          setActiveView('mitigation-center');
        }}
        onExplainRisk={handleOpenExplainRisk}
      />

      {/* Explain Risk Modal */}
      <ExplainRiskModal
        isOpen={isExplainModalOpen}
        node={explainModalNode}
        onClose={() => setIsExplainModalOpen(false)}
        onSimulate={handleNavigateToSimulator}
        onMitigate={() => {
          setIsExplainModalOpen(false);
          setActiveView('mitigation-center');
        }}
      />

      {/* Upload SBOM Ingestion Modal */}
      <UploadSBOMModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        onUploadComplete={handleSBOMUploaded}
      />

      {/* Guided 8-Step Presentation Demo Modal */}
      <DemoGuideModal
        isOpen={isDemoGuideOpen}
        onClose={() => setIsDemoGuideOpen(false)}
        onExecuteStep={handleExecuteDemoStep}
      />
    </div>
  );
}

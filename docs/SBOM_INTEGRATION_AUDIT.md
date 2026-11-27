# SBOM Integration Audit

> This is the original pre-integration baseline audit. It intentionally records
> the application state before the SBOM implementation and is not a description
> of current capabilities. See [INTEGRATED_ARCHITECTURE.md](./INTEGRATED_ARCHITECTURE.md)
> and [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) for the current design
> and remaining production work.

## Scope and evidence

This audit compares the checked-out CyberDomino project with the supplied
`sbom-graph-main` source archive. It focuses on the application code,
SBOM processors, graph/risk behavior, service dependencies, tests, and license;
deployment charts and unrelated administrative/reporting features are not
integration candidates.

## CyberDomino today

- **Frontend and routes:** React 19 + TypeScript + Vite single-page application.
  `src/App.tsx` switches between overview, graph, risk, simulator, mitigation,
  reports, and settings views; there is no router or server-side API.
- **Backend and APIs:** None are implemented. Express appears in
  `package.json`, but there is no server entry point, API route, or start script.
  FastAPI is not present.
- **SBOM upload:** `src/components/common/UploadSBOMModal.tsx` creates a
  hard-coded `{}` sample when the dropzone is clicked, then runs a timed
  progress animation. No file input, parser, API request, or uploaded data
  reaches the application. The modal's declared completion callback also
  differs from the prop passed by `App.tsx`.
- **Graph and data model:** `src/types.ts` defines `GraphNode` and `GraphLink`.
  `src/data/mockDataset.ts` provides a fixed ecosystem, graph edges, statistics,
  risk table, and mitigation options. `DependencyGraph` renders the supplied
  node/edge arrays and traverses edge direction for highlighting.
- **Risk, simulation, and mitigation:** Screens contain hard-coded vulnerability
  values, impact paths, counts, risk reductions, and suggested versions. These
  are presentation examples, not analysis results.
- **Storage and configuration:** No database or persistence layer exists.
  `.env.example` contains Gemini/app URL placeholders; no SBOM or OSV settings
  are used. Existing frontend styling and navigation can remain unchanged.
- **Verification baseline:** `npm run lint` could not start because dependencies
  are not installed (`tsc` is unavailable). No frontend test script exists.

## SBOM-Graph today

- **Model and parsing:** `sbom-graph-model` provides CycloneDX and SPDX JSON
  processors, normalizes packages, versions, PURLs, licenses, and dependency
  relationships, and persists records through its `Persistence` abstraction.
  The processors validate document shape and cap individual sections at
  100,000 entries. SPDX also handles inverse dependency relationship types and
  vulnerability `affects` references.
- **API and persistence:** `sbom-graph-api` is Flask-based and its ingestion
  routes validate JSON, accept uploads, and normally enqueue work for Celery.
  The persistence implementation targets FalkorDB.
- **Graph analysis and visualization:** The API visualization modules use
  NetworkX for directed traversal, cycle detection, and depth calculation, then
  render HTML with PyVis. Blast-radius rendering bounds visual output to 2,000
  nodes and 5,000 edges. These modules depend on FalkorDB query services and
  PyVis, not just on a standalone graph model.
- **Enrichment:** `sbom-graph-enrichment` uses HTTPX. Its OSV certifier queries
  the OSV API by PURL and extracts advisory identifiers, aliases, and severity
  metadata. Its Scorecard certifier requires a GitHub repository URL and
  returns repository-practice scores; it does not establish package
  vulnerability status or a fixed version.
- **Tests and license:** The archive has focused pytest coverage for both
  processors, ingestion, graph visualizations, and certifiers. The root
  `LICENSE` is MIT, copyright Mimecast Services Limited (2026).

## Reuse decisions

### Reusable behavior

- CycloneDX and SPDX component normalization, optional metadata extraction,
  root identification, dependency relationship direction, and advisory
  association semantics.
- Defensive structural validation and per-document work limits.
- OSV's PURL-based query pattern, advisory identifiers/aliases, and
  source-attributed vulnerability records.
- NetworkX-inspired directed graph traversal, cycle-safe visitation, and
  downstream blast-radius analysis.

### Adapt in CyberDomino

- Implement the parsing and graph behavior in TypeScript, normalized to the
  existing `GraphNode` / `GraphLink` UI contracts.
- Keep analysis behind a small local Express API, using the Express dependency
  already declared by CyberDomino. Add explicit request limits, validation,
  timeouts, bounded OSV batches, and a short in-memory cache.
- Keep external intelligence optional and report lookup failures as unavailable
  data, not as evidence of zero vulnerabilities.
- Drive the existing graph and analysis screens from the uploaded SBOM result;
  preserve their layout and interaction patterns.

### Do not integrate

- FalkorDB, Redis, Celery, Flask, PyVis, Kubernetes/Helm, and the original API's
  authentication, LDAP, reporting, or database services. CyberDomino has no
  corresponding backend, data store, or operational requirement for them.
- Scorecard enrichment in the initial integration: it requires repository
  identity, is distinct from vulnerability intelligence, and the current UI has
  no trust-score model. It can be added later with an explicit data model.
- Original visualization HTML: CyberDomino already has an interactive React
  graph, so replacing it would discard existing UX and introduce unnecessary
  rendering dependencies.

## Dependency and compatibility risks

- SBOM-Graph requires Python `>=3.14`, Flask, FalkorDB, Celery/Redis, NetworkX,
  PyVis, and supporting packages. CyberDomino has no Python project or
  deployment configuration; adopting that stack would create a second runtime
  and substantial infrastructure.
- CyberDomino already declares Express, `tsx`, and Node types, but currently
  has no server entry point or API lifecycle scripts. A small Express service
  can be added without introducing a second language or a new package.
- SBOMs and PURLs are untrusted input. Request size, record counts, metadata
  field types, graph traversal, and outbound enrichment requests must be
  bounded. External-service failure must not block local parsing or be reported
  as a clean vulnerability result.
- Initial storage will be process-local. Uploaded SBOM records will not survive
  a server restart or be shared across multiple server instances.

## Proposed integration architecture

```text
Browser (existing React views)
       |
       | POST /api/sbom/upload; GET analysis/simulation/mitigation
       v
CyberDomino Express API (Node + TypeScript)
       |-- validate and normalize CycloneDX / SPDX JSON
       |-- construct directed dependency graph and calculate impact
       |-- query OSV for valid package URLs with timeout/cache
       |-- retain results in bounded process-local storage
       v
Existing React graph, risk, simulator, and mitigation UI
```

The application remains the primary product and the existing graph
visualization remains the renderer. The original implementation is a design
reference only; no SBOM-Graph source files are copied verbatim.

## Implementation sequence and risks

1. Add the audit, then implement bounded CycloneDX/SPDX normalization and
   focused parser tests.
2. Add graph traversal, downstream impact, explainable risk, simulation, and
   evidence-based mitigation data with deterministic unit tests.
3. Expose a small Express API and optional OSV enrichment. Keep results
   available when OSV is unavailable and expose that status explicitly.
4. Connect the existing upload and analysis screens to API data, preserving the
   visual design and avoiding mock claims after a real SBOM is loaded.
5. Add architecture/implementation documentation, environment and run
   instructions, then run type-check, tests, and production build.

External OSV availability, runtime memory limits, and in-memory persistence are
known constraints. No advisory, severity score, EPSS value, KEV status, or fixed
version will be invented when the SBOM or a trusted response does not provide
it.

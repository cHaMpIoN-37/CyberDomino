# Production Readiness Report

## Executive decision

**CyberDomino is not declared production-ready.** The application now has
important persistence, authentication, rate limiting, enrichment, and
operational safeguards, but several essential production checks depend on
external infrastructure or are not implemented. Do not process sensitive
production SBOMs until the deployment requirements and remaining risks below
have been addressed.

## Original issues and changes

| Issue | Change | Status |
|---|---|---|
| In-memory analyses and cache prevented restart and shared-instance access | PostgreSQL schema, migrations, owner-indexed analysis persistence, normalized component/dependency/finding tables, expiring OSV cache | **Implemented and tested** with `pg-mem`; real PostgreSQL durability and multi-host behavior **Implemented but not fully verified** |
| No authentication or tenant ownership | bcrypt-backed registration/login, 15-minute JWT sessions, protected routes, owner filters, account UI | **Implemented and tested** in API tests |
| No OSV retries and ambiguous incomplete results | Four-second timeout, bounded transient retries and backoff, persistent 15-minute cache, checked/failed/skipped counts and explicit statuses | **Implemented and tested** with mocked OSV responses; live OSV behavior **Implemented but not fully verified** |
| Risk score could be mistaken for a validated rating | Formula and evidence displayed, deterministic estimate label, missing data stays UNKNOWN | **Implemented and tested** for representative and incomplete-data cases |
| Limited API protection and operational visibility | Validation, request limits/timeouts, shared rate limits, exact CORS, security headers, sanitized logs, health/readiness, metrics and shutdown | **Implemented and tested** for covered endpoints; production proxy and metrics integration **Implemented but not fully verified** |
| No deployment/database operations guidance | Non-root Docker image, local Compose stack, environment validation, migration and backup guidance | **Implemented but not fully verified**; Docker was unavailable in the implementation environment |

## Database architecture

PostgreSQL is the shared source of truth. It stores account records, full
analysis JSON, normalized components, dependency relationships, findings,
OSV-cache entries, and shared rate-limit counters. Analysis records reference
an owner and every private read includes that owner ID. A versioned SQL
migration runs through `npm run migrate` and at server startup.

`pg-mem` tests verify the repository/API behavior through separate pools and API
instances, simulated server recreation, ownership isolation, normalized rows,
and cache expiry. These tests are not a substitute for a live PostgreSQL
integration run. Production PostgreSQL provisioning, TLS, backups, restore
drills, failover, capacity, and cross-host access require external
infrastructure.

## Authentication architecture

Registration/login use bcrypt cost 12 with SHA-256 preprocessing. Signed HS256
JWTs validate issuer, audience, and expiry. Browsers receive a 15-minute
HttpOnly, SameSite=Strict cookie, Secure in production; bearer JWTs are also
accepted. Production registration defaults off. No Supabase dependency existed,
so no Supabase Auth migration was needed.

Automated tests cover login/registration, missing and expired credentials,
owner isolation, and session-protected routes. Password recovery, email
verification, MFA, refresh/revocation, and account deletion are not
implemented.

## OSV reliability and risk

OSV lookups use four-second timeouts and up to three attempts for transient
network failures, HTTP 429, and HTTP 5xx responses. Retry delays use bounded
exponential backoff and `Retry-After`. A PostgreSQL cache expires after 15
minutes. API responses and the frontend distinguish completed, partial, and
failed enrichment and show package/batch outcomes. `pending` is reserved for a
future queue; the current request returns only after bounded synchronous
enrichment.

Risk remains a deterministic estimate from source findings and SBOM graph
reach. UI and API explanations include source and graph evidence. Incomplete
checks do not produce a clean/zero-risk result. This model has not been
independently validated as a security rating.

## Security and operations

Implemented: exact-origin CORS configuration, origin checks on mutating
requests, CSP and Helmet headers, owner-scoped routes, shared database-backed
rate limits, bounded JSON parsing, timeouts, redacted request logging, request
IDs, sanitized error-tracking callback, liveness/readiness endpoints,
token-protected basic metrics, startup configuration checks, and graceful
shutdown.

External error tracking, alert routing, production proxy behavior, secret
rotation, data-retention controls, account/analysis deletion, and automated
PostgreSQL backup/restore are not yet integrated or verified.

## Tests and checks

The current test suite covers parser and analysis behavior; OSV rate limiting,
timeout exhaustion, partial/failure statuses and UNKNOWN risk; migration and
repository behavior in `pg-mem`; cross-instance simulated storage; user
isolation; JWT expiry; API rate limits; upload name/body limits; configuration
validation; and health/readiness behavior.

Run:

```powershell
npm test
npm run lint
npm run build
npm audit
```

These are application-level checks only. They do not prove a live PostgreSQL
deployment, external OSV availability, Docker image operation, reverse-proxy
security, or production performance. The final `npm audit` run reported zero
known dependency vulnerabilities.

## Files changed

- API, persistence, and enrichment: `server/analysis.ts`, `server/app.ts`,
  `server/auth.ts`, `server/config.ts`, `server/database.ts`, `server/index.ts`,
  `server/logger.ts`, `server/migrate.ts`, `server/rateLimit.ts`,
  `server/sbom.ts`, `server/store.ts`, `server/migrations/001_initial.sql`.
- Frontend: `src/App.tsx`, `src/types.ts`, `src/services/api.ts`,
  `src/components/common/AuthScreen.tsx`,
  `src/components/common/DependencyDrawer.tsx`,
  `src/components/common/ExplainRiskModal.tsx`,
  `src/components/common/RiskBadge.tsx`, `src/components/common/RiskGauge.tsx`,
  `src/components/common/UploadSBOMModal.tsx`,
  `src/components/graph/DependencyGraph.tsx`,
  `src/components/layout/TopHeader.tsx`,
  `src/views/DependencyGraphView.tsx`, `src/views/MitigationCenterView.tsx`,
  `src/views/OverviewView.tsx`, `src/views/ReportsView.tsx`,
  `src/views/RippleSimulatorView.tsx`, `src/views/RiskIntelligenceView.tsx`,
  `src/views/SettingsView.tsx`, `vite.config.ts`.
- Tests and dependencies: `tests/api.test.ts`, `tests/config.test.ts`,
  `tests/sbom.test.ts`, `package.json`, `package-lock.json`.
- Deployment and project docs: `.env.example`, `.dockerignore`, `Dockerfile`,
  `compose.yaml`, `README.md`, `docs/DEPLOYMENT.md`,
  `docs/INTEGRATED_ARCHITECTURE.md`, `docs/INTEGRATION_IMPLEMENTATION.md`,
  `docs/PRODUCTION_READINESS.md`, `docs/SBOM_INTEGRATION_AUDIT.md`,
  `docs/SECURITY.md`.

## Required before release

1. **Requires external infrastructure:** provision PostgreSQL with TLS,
   restricted network access, encrypted backups, restore testing, and monitoring.
2. **Requires external infrastructure:** configure HTTPS reverse proxy, exact
   `CORS_ORIGINS`, trusted proxy hops, independently managed JWT/database/
   metrics secrets, and production `NODE_ENV`.
3. **Implemented but not fully verified:** build and run the Docker image and
   Compose stack in a Docker-enabled environment; verify migrations and health
   checks against real PostgreSQL.
4. **Not implemented:** define and enforce analysis/user data retention and
   owner-scoped deletion.
5. **Not implemented:** password recovery, email verification, refresh-token
   rotation/revocation, and an asynchronous OSV job/pending-status workflow.
6. **Requires external infrastructure:** configure error tracking, alert
   delivery, CI dependency/container scanning, and a tested backup/restore runbook.
7. **Requires independent review:** threat-model review, penetration test,
   risk-model validation, and load/failover testing before handling sensitive
   customer inventories.

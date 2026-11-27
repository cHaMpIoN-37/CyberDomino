# Integration and Hardening Implementation

## Implemented

CyberDomino now uses PostgreSQL-backed analysis storage, private account
workspaces, and explicit OSV enrichment outcomes while keeping the existing
React analysis experience and API response shape.

### Persistence and identity

- `server/migrations/001_initial.sql` defines users, analyses, normalized
  components, relationships, findings, OSV cache entries, and shared
  rate-limit counters.
- `server/store.ts` persists analyses transactionally and filters analysis
  reads by owner. Analysis JSON is retained for API compatibility; normalized
  rows support component, dependency, and finding persistence.
- `server/database.ts` creates a bounded PostgreSQL pool and applies a
  migration under a unique migration-ledger reservation. Startup exits
  explicitly if configuration or schema initialization fails.
- Registration and login use bcrypt password hashing and 15-minute JWT
  sessions. The browser uses an HttpOnly, SameSite=Strict cookie; API clients
  may send a bearer token. Production registration defaults off.
- The frontend restores the current account and its latest saved SBOM after
  reload and provides a sign-out action.

### OSV and assessment

- OSV requests use four-second timeouts, three attempts for transient network,
  HTTP 429, and HTTP 5xx failures, exponential backoff, and bounded
  `Retry-After` handling.
- Results are cached in PostgreSQL for 15 minutes; reads and writes are batched
  to avoid per-package database round trips. Expired cache and rate-limit rows
  are periodically removed.
- Enrichment outcomes are `completed`, `partial`, or `failed`, with package
  and batch counts included in both analysis and risk API responses. `pending`
  is reserved for an asynchronous workflow; the current endpoint waits for the
  bounded OSV request before returning.
- Components without a completed package check and without an SBOM-provided
  finding remain UNKNOWN/not assessed. A no-match result is explicitly not a
  guarantee of safety.
- Risk results expose source and graph evidence, and are labeled estimates
  rather than industry-standard security ratings.

### API and operations

- Authenticated routes enforce owner checks. IDs that do not exist and IDs
  owned by another user both return `404`.
- JSON body size, SBOM format, `.json` file name, field shape, and IDs are
  validated. No uploaded file is written to disk.
- PostgreSQL-backed rate limits protect login, registration, upload, and
  general API traffic. If rate-limit storage is unavailable, the request fails
  closed with `503`.
- Helmet security headers, a Content Security Policy, exact-origin CORS,
  origin checks on mutating requests, secure production cookies, and generic
  client error responses are configured.
- Pino request logs omit bodies and authorization/cookie headers. A sanitized
  optional error-tracking callback, generated request IDs, `/healthz`,
  DB-backed `/readyz`, token-protected `/metrics` and `/ops/status`, server
  request timeouts, and SIGINT/SIGTERM graceful shutdown are included.
- `Dockerfile` builds a non-root production image. `compose.yaml` supplies a
  local PostgreSQL-backed stack; it is not a complete managed production
  deployment.

## Local development

Requirements: Node.js 22.14 or newer, npm, and PostgreSQL 15+ (or Docker Compose).

```powershell
npm ci
Copy-Item .env.example .env
```

Replace the placeholder values in `.env`. For a local database, start
PostgreSQL separately or run `docker compose up -d db`. Use a database URL
reachable from the Node process, for example
`postgres://cyberdomino:<password>@localhost:5432/cyberdomino`.

Apply migrations:

```powershell
npm run migrate
```

Start the API and frontend in separate terminals:

```powershell
npm run api
npm run dev
```

Open `http://localhost:3000`. Vite proxies `/api` to port 3001. Alternatively,
run the local container stack (serves the built frontend and API on port 3001):

```powershell
docker compose up --build
```

Run checks:

```powershell
npm test
npm run lint
npm run build
```

## Routes

The routes, ownership rules, and status semantics are listed in
[INTEGRATED_ARCHITECTURE.md](./INTEGRATED_ARCHITECTURE.md).

## Verification boundaries and remaining limitations

- The automated database integration tests use `pg-mem` to exercise migrations,
  shared storage across separate API instances, simulated restart/reopen,
  ownership isolation, and cache expiration. A live PostgreSQL server was not
  available in the implementation environment; actual PostgreSQL operation,
  failover, backup restore, and cross-host deployment remain to be verified.
- The “restart” test recreates the API and database pool while sharing the same
  in-memory PostgreSQL emulator. It verifies storage-layer behavior, not disk
  durability in a real Postgres process.
- The API performs synchronous OSV enrichment with bounded retries; it has no
  durable background job queue and does not expose a live pending-job state.
- Password reset, email verification, refresh-token rotation, account
  deletion, and analysis deletion/retention automation are not implemented.
- EPSS, CISA KEV, Scorecard, XML, and SPDX tag/value documents are not
  supported.
- Deployment still requires a real PostgreSQL service, TLS, a reverse proxy,
  secret management, backups, monitoring/alert delivery, and operational
  ownership.

# Deployment Guide

## Status and topology

The repository includes a production-oriented Docker image and a local
PostgreSQL Compose stack. The Compose file is for development/demo use: it
disables PostgreSQL TLS, exposes a localhost database port, and does not
configure a public TLS proxy, managed secrets, backup jobs, or alerting. It is
not a ready-made production deployment.

Production topology:

```text
Browser -- HTTPS --> Reverse proxy / TLS termination --> CyberDomino API
                                                        |-- static React app
                                                        |-- authenticated API
                                                        +--> private PostgreSQL
                                                        +--> HTTPS OSV endpoint
```

Keep the UI and API on the same site so the Strict session cookie works without
relaxing its SameSite policy. Do not expose PostgreSQL to the internet.

## Configuration

Copy `.env.example` only for local development. It contains placeholders, not
production values. Supply production settings through the platform's secret
manager or protected runtime environment:

| Variable | Required behavior |
|---|---|
| `NODE_ENV` | Set to `production`; enables Secure cookies and strict production checks |
| `PORT` | API listener port; defaults to `3001` |
| `DATABASE_URL` | PostgreSQL URL; percent-encode special characters in credentials |
| `DATABASE_SSL` | Must be `true` in production; server certificate validation remains enabled |
| `JWT_SECRET` | At least 32 characters, randomly generated, not a template value |
| `CORS_ORIGINS` | Comma-separated exact HTTPS origins; no wildcard, path, or localhost |
| `ALLOW_REGISTRATION` | Defaults to `false` in production; enable only with an account-onboarding policy |
| `TRUST_PROXY_HOPS` | Exact integer hop count for trusted reverse proxies; defaults to `0` |
| `OSV_API_URL` | HTTPS OSV batch query endpoint |
| `METRICS_TOKEN` | Optional high-entropy bearer token for `/metrics` and `/ops/status` |
| `LOG_LEVEL` | Pino log level; defaults to `info` |

Generate secrets outside the repository. For example, with Node.js:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64'))"
```

Use independent values for the database password, JWT signing key, and metrics
token. Do not put secret values in Docker build arguments, source, image layers,
shell history, or `.env.example`. Production startup rejects placeholder
credentials and requires TLS, HTTPS origins, and a production database URL.

## Database and migrations

Use a managed PostgreSQL service or a separately operated PostgreSQL cluster.
Restrict inbound connections to the API and operations/backup networks; enable
TLS and encryption at rest. Configure connection limits with the API's pool
size (10 connections per instance) and any database-side connection pooler.

Migrations are versioned under `server/migrations/`. Server startup applies
pending migrations; a separate command is also available:

```powershell
npm run migrate
```

For deployments with multiple replicas, use a release/migration job before
rolling out the new API image. The migration ledger reservation is transactional
to prevent two instances from applying the same migration simultaneously. Take
a backup before schema changes and test the exact migration against a staging
PostgreSQL instance first.

## Container

Build the image from the repository root:

```powershell
docker build -t cyberdomino:local .
```

The runtime image uses Node 22 Alpine, installs production dependencies only,
runs as the non-root `node` user, includes the built frontend and migrations,
and defines a readiness health check. Pin the base image by digest in a
controlled release process and scan the final image before deployment.

For local development/demo:

```powershell
Copy-Item .env.example .env
# Replace local placeholder credentials.
docker compose up --build
```

The local stack serves the application on `http://localhost:3001`; PostgreSQL
data uses the named `cyberdomino-postgres` volume. Do not reuse these local
Compose TLS, port, or secret defaults for a public production deployment.

## Reverse proxy and health

- Terminate TLS at a maintained reverse proxy or load balancer. Redirect HTTP
  to HTTPS and enable HSTS there.
- Forward the original host and protocol. Set `TRUST_PROXY_HOPS` to the exact
  proxy chain length and firewall the API so clients cannot bypass the trusted
  proxy. Do not trust arbitrary `X-Forwarded-For` values.
- Configure `CORS_ORIGINS` to the exact browser origin(s). The app uses
  credentialed requests and strict cookies; avoid cross-site front-end/API
  hosting unless a separately reviewed CSRF/session design is implemented.
- Route liveness probes to `/healthz` and readiness probes to `/readyz`.
  Liveness intentionally does not disclose database state; readiness returns
  only `ready`/`not_ready`.
- Keep `/metrics` and `/ops/status` private. Set a random `METRICS_TOKEN` and
  restrict these paths to the monitoring network.
- The API has 30-second request timeouts, four-second OSV request timeouts, and
  15-second database statement timeouts. Configure proxy timeouts and upload
  limits consistently.

## Backups and recovery

Set an operator-owned schedule and retention period. Encrypt backups at rest,
store them separately from the database, restrict restore permissions, and
regularly perform a restore drill into an isolated PostgreSQL instance.

Example commands (run in a protected operations environment; avoid placing
credentials directly in shell history):

```text
pg_dump --format=custom --file=cyberdomino.dump "$DATABASE_URL"
pg_restore --clean --if-exists --dbname="$DATABASE_URL" cyberdomino.dump
```

Before recovery, stop writes or use the platform's consistent snapshot
procedure. Verify migrations, user-owned analysis retrieval, cache behavior,
and readiness after restore. The application currently has no retention
automation or user-facing account/analysis deletion; define a retention policy
before storing customer SBOMs.

## Release checklist

- [ ] Production secrets are injected by an approved secret manager.
- [ ] Database TLS, network restrictions, encrypted backups, and restore drills are verified.
- [ ] Migrations pass against a staging PostgreSQL instance.
- [ ] Registration policy and exact HTTPS CORS origins are set.
- [ ] Reverse-proxy trust hops, TLS, timeouts, and health probes are tested.
- [ ] Container image is pinned, scanned, and run as non-root.
- [ ] Metrics and error-tracking integration have access controls and payload scrubbing.
- [ ] Rate limits and OSV behavior are tested under expected load and failure conditions.
- [ ] Retention, deletion, incident response, and account recovery policies are defined.
- [ ] Independent security and performance reviews are complete.

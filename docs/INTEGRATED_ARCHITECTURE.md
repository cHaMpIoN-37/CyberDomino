# Integrated Architecture

## Runtime shape

```text
Browser: React + TypeScript + Vite
  |  same-origin JSON requests (/api/*)
  |  JWT in an HttpOnly, SameSite=Strict cookie
  v
Node.js + Express API
  |-- validate and normalize CycloneDX / SPDX JSON
  |-- build directed graph, risk estimate, simulation, recommendations
  |-- query OSV with timeout, bounded retries, and best-effort enrichment
  v
PostgreSQL (shared across API instances)
  |-- accounts and owned analysis records
  |-- normalized components, relationships, and findings
  |-- expiring OSV cache and shared rate-limit counters
```

CyberDomino remains the product and its React graph remains the visualization.
The supplied SBOM-Graph repository informed behavior only; its Python packages
and source files are not copied.

## Persistence

PostgreSQL is the system of record because analyses must survive process restarts
and be visible across API instances. The schema is initialized by versioned SQL
migrations in `server/migrations/`; `npm run migrate` applies them, and server
startup also applies any unapplied migration. Each analysis transaction stores
the complete API result plus normalized components, dependency relationships,
and vulnerability findings. A foreign key associates each analysis with its
owner; API reads use both analysis ID and authenticated owner ID.

The OSV cache is shared PostgreSQL storage keyed by version-specific PURL. Cache
entries expire after 15 minutes; expired entries are removed during cache reads
and by a periodic cleanup. Rate-limit counters are also shared so multiple API
instances enforce the same limits. PostgreSQL availability is required for
authenticated API operations.

## Upload and analysis flow

1. The upload dialog accepts a `.json` file up to 5 MiB. It posts the selected
   format and parsed JSON; the API accepts only CycloneDX JSON and SPDX 2.x JSON
   and enforces a 6 MiB JSON-body limit. No file is written to the server.
2. The parser caps component and relationship arrays at 20,000 entries and
   normalizes component metadata, PURLs, licenses, findings, and supported
   dependency relationships.
3. Package nodes use the existing downstream direction:
   `dependency -> dependent`. Traversal is cycle-safe and follows only
   relationships present in the submitted SBOM.
4. OSV queries require version-specific PURLs. Requests are batched in groups
   of at most 100, capped at 500 unique PURLs, timed out after four seconds,
   retried up to three times for network errors, HTTP 429, and HTTP 5xx with
   bounded exponential backoff and `Retry-After` handling. Successful results
   are cached in PostgreSQL for 15 minutes.
5. The result feeds the existing overview, graph, risk, simulator, mitigation,
   and reports views. Authenticated users can list and reload their most recent
   50 analyses.

### Enrichment states

- `completed`: every eligible PURL was checked and no PURLs were skipped.
- `partial`: some PURLs were not eligible, the per-analysis cap was reached, or
  some requests failed while others completed.
- `failed`: at least one request was attempted and no package lookup completed.
- `pending`: reserved for a future asynchronous enrichment workflow; current
  uploads wait for their bounded synchronous lookup and return a final state.

The API also returns eligible, checked, failed, and skipped package counts,
attempted and failed batch counts, and a non-sensitive failure category.
Incomplete or failed checks leave packages without source findings
`UNKNOWN`/not assessed. They are never presented as zero risk or a clean scan.
An SBOM-provided finding remains evidence even if OSV is unavailable.

## Risk model

For a component with at least one source-provided finding:

```text
score = min(100,
  severity base
  + min(20, 2 * reachable downstream components)
  + min(10, 3 * reachable applications)
  + min(10, 2 * max(0, dependency depth - 1))
)
```

The severity base is a numeric CVSS score multiplied by 10 when supplied by a
source. Otherwise, modeled category weights are Critical 90, High 75,
Medium/Moderate 50, Low 25, and unknown severity 35. These category weights are
prioritization assumptions, not CVSS scores. Reach and depth depend on the
uploaded relationships. The ecosystem score is the highest assessed component
score.

Every estimated component result includes the source finding IDs, source
severity/CVSS when provided, graph reach, and score factors in its explanation.
Scores are deterministic for the same normalized input and are explicitly
labeled estimates, not validated or industry-standard security ratings. Missing
CVSS, EPSS, KEV, exploitability, deployment exposure, and business criticality
are not inferred. A no-match result is not proof of safety.

## API

| Method | Route | Access | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public, rate-limited | Create account when registration is enabled |
| `POST` | `/api/auth/login` | Public, rate-limited | Issue a short-lived session JWT cookie |
| `POST` | `/api/auth/logout` | Public | Clear the session cookie |
| `GET` | `/api/auth/me` | Authenticated | Return current account |
| `GET` | `/api/sbom` | Authenticated | List the caller's latest 50 analyses |
| `POST` | `/api/sbom/upload` | Authenticated, rate-limited | Validate, parse, enrich, and analyze a JSON SBOM |
| `GET` | `/api/sbom/:id` | Owner only | Retrieve complete analysis |
| `GET` | `/api/dependencies/graph/:id` | Owner only | Retrieve normalized graph |
| `GET` | `/api/risk/assessment/:id` | Owner only | Retrieve risk, findings, and enrichment status |
| `POST` | `/api/simulation/run` | Owner only | Run a `compromised` or hypothetical `patched` scenario |
| `GET` | `/api/mitigation/:id` | Owner only | Retrieve recommendations |
| `GET` | `/healthz` | Public | Liveness response only |
| `GET` | `/readyz` | Public | Readiness status based on PostgreSQL connectivity |
| `GET` | `/metrics`, `/ops/status` | Metrics token | Basic request, latency, DB, and last-observed OSV metrics |

Unknown and non-owned analysis IDs both return `404`. Invalid input returns
`400`; oversized requests return `413`; rate-limited requests return `429`;
database outages return a generic `503`. Private routes accept the HttpOnly JWT
cookie or an `Authorization: Bearer` JWT. Cookies are `SameSite=Strict`, have a
15-minute lifetime, and are `Secure` in production. Mutating browser requests
with an `Origin` header are checked against the exact configured allowlist.

The “patched” scenario excludes one component from the current risk ranking. It
does not edit the SBOM, validate compatibility, or prove that a fixed release
exists.

## Data handling and operational boundaries

- Original uploaded JSON is not retained. Normalized components, findings, and
  the analysis response are retained in PostgreSQL until an operator applies a
  retention or deletion policy.
- SBOM documents are not logged. Request logs contain a generated request ID,
  method, route template, status, and duration; authorization and cookie headers
  are redacted.
- PURLs are sent to the configured OSV endpoint. No other external enrichment
  source is currently integrated.
- Authentication uses bcrypt password hashing and 15-minute JWTs. Registration
  is enabled by default only outside production; production defaults to
  registration disabled.
- `DATABASE_URL`, `JWT_SECRET`, exact `CORS_ORIGINS`, and production TLS settings
  are validated at startup. Secrets must be supplied by the deployment secret
  manager, never committed to source.
- PostgreSQL backups, encryption at rest, TLS termination, key rotation, alert
  delivery, and deployment-specific capacity planning remain operator
  responsibilities.
- EPSS, CISA KEV, Scorecard, XML/tag-value SBOMs, password reset/email
  verification, refresh tokens, and a queued asynchronous enrichment workflow
  are not implemented.

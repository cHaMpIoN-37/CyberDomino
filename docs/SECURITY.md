# Security Notes

## Trust boundaries and data

- SBOM JSON is untrusted input. The API accepts only CycloneDX/SPDX JSON,
  limits JSON requests to 6 MiB, checks the `.json` file name, validates the
  selected schema, and caps component/relationship collections at 20,000.
  Uploads are parsed in memory and are never written to a filesystem.
- Normalized analysis, component, relationship, and finding data is persisted
  in PostgreSQL and associated with the authenticated owner. Original JSON
  documents are not stored. There is not yet a user-facing analysis deletion
  or retention API.
- Versioned PURLs are sent to the configured OSV endpoint. Only use an
  approved HTTPS endpoint in production and consider that package identity
  information leaves the deployment.
- Logs intentionally omit request bodies, cookies, authorization headers,
  passwords, and raw OSV response content. Request IDs, route templates,
  status codes, durations, and sanitized error type/code fields are logged.

## Authentication

- Account passwords are preprocessed with SHA-256 and then bcrypt-hashed with
  cost 12. Passwords must contain 12–128 characters; hashes are never returned
  by API responses.
- HS256 JWTs are validated for signature, issuer, audience, and expiration.
  Sessions expire after 15 minutes. Browser sessions use an HttpOnly,
  SameSite=Strict cookie, marked Secure in production. API clients may use a
  bearer JWT obtained from the session cookie response.
- Production registration defaults to disabled; explicitly set
  `ALLOW_REGISTRATION=true` only when open registration is intended.
- All analysis routes require authentication and filter by both analysis ID
  and owner ID. Missing and non-owned IDs return the same `404`.
- There are no refresh tokens, password reset, email verification, MFA,
  administrator roles, or server-side JWT revocation. A stolen token remains
  usable until its 15-minute expiry.

## HTTP and application controls

- Helmet headers and a restrictive Content Security Policy are enabled.
- CORS allows only exact configured origins, with HTTPS-only, non-local origins
  required in production. Mutating requests carrying an unapproved `Origin`
  are rejected. Cookie requests use SameSite=Strict.
- PostgreSQL-backed fixed-window rate limits apply per client IP: 10 combined
  registration/login requests per minute, 10 uploads per hour, and 120 general
  API requests per minute. Configure the exact trusted reverse-proxy hop count;
  never trust arbitrary forwarded headers.
- Request and header timeouts are set on the production HTTP server. OSV
  requests have a four-second timeout and bounded retries. Database outages
  fail closed for API and rate-limited operations.
- Public health endpoints reveal only `ok`, `ready`, or `not_ready`. Metrics and
  operational status require a random bearer token and return no credentials or
  database connection details.

## Secret handling

- Never commit `.env`; it is ignored by Git. `.env.example` contains only
  obvious placeholders and is not suitable for production.
- Generate independent high-entropy `JWT_SECRET`, database credentials, and
  `METRICS_TOKEN` values using a deployment secret manager. Rotate them under a
  documented operational procedure.
- Production startup rejects placeholder JWT/database credentials, requires
  PostgreSQL TLS, and requires exact HTTPS CORS origins.
- Do not expose PostgreSQL to the public internet. Restrict its network access
  to the API and backup/operations environment.

## Risk interpretation

Risk numbers are deterministic prioritization estimates based on source-provided
advisory data and SBOM graph reach. They are not validated security ratings.
Incomplete OSV results are shown as partial or failed; components without a
completed package check or source finding remain unassessed. A no-match result
does not establish that a component is safe.

## Remaining security work

- Define privacy, retention, account deletion, and SBOM deletion requirements;
  implement and verify an owner-scoped deletion workflow.
- Configure and test production TLS termination, CSP against the real hosted
  UI, secret rotation, PostgreSQL encryption-at-rest and backup restoration.
- Integrate an external error-tracking service only after configuring payload
  scrubbing and access controls; the code currently provides a sanitized hook.
- Run dependency, container-image, and infrastructure scans in CI and resolve
  all applicable advisories before release.
- Conduct an independent application security review and penetration test
  before processing sensitive production SBOMs.

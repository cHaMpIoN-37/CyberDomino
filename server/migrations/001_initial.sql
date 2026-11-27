CREATE TABLE IF NOT EXISTS app_users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sbom_analyses (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('cyclonedx', 'spdx')),
  enrichment_status TEXT NOT NULL CHECK (enrichment_status IN ('pending', 'completed', 'partial', 'failed')),
  analysis_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sbom_analyses_owner_created_idx
  ON sbom_analyses(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sbom_components (
  analysis_id UUID NOT NULL REFERENCES sbom_analyses(id) ON DELETE CASCADE,
  component_ref TEXT NOT NULL,
  component_json JSONB NOT NULL,
  PRIMARY KEY (analysis_id, component_ref)
);

CREATE TABLE IF NOT EXISTS sbom_dependencies (
  analysis_id UUID NOT NULL REFERENCES sbom_analyses(id) ON DELETE CASCADE,
  source_ref TEXT NOT NULL,
  target_ref TEXT NOT NULL,
  PRIMARY KEY (analysis_id, source_ref, target_ref)
);
CREATE INDEX IF NOT EXISTS sbom_dependencies_target_idx
  ON sbom_dependencies(analysis_id, target_ref);

CREATE TABLE IF NOT EXISTS analysis_findings (
  analysis_id UUID NOT NULL REFERENCES sbom_analyses(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL,
  package_id TEXT NOT NULL,
  source TEXT NOT NULL,
  finding_json JSONB NOT NULL,
  PRIMARY KEY (analysis_id, finding_id, package_id)
);

CREATE TABLE IF NOT EXISTS osv_cache (
  purl TEXT PRIMARY KEY,
  vulnerabilities JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS osv_cache_expiry_idx ON osv_cache(expires_at);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS api_rate_limits_expiry_idx ON api_rate_limits(expires_at);

CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

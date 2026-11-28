import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { SBOMAnalysis } from '../src/types';
import type { ParsedSBOM } from './sbom';

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
}

export interface AnalysisSummary {
  id: string;
  name: string;
  format: 'cyclonedx' | 'spdx';
  enrichment_status: string;
  created_at: string;
}

const jsonFromDatabase = <T>(value: unknown): T =>
  (typeof value === 'string' ? JSON.parse(value) : value) as T;

const insertJsonRows = async (
  client: PoolClient,
  table: 'sbom_components' | 'sbom_dependencies' | 'analysis_findings',
  columns: string[],
  records: Array<Array<string>>,
): Promise<void> => {
  const batchSize = 250;
  for (let offset = 0; offset < records.length; offset += batchSize) {
    const batch = records.slice(offset, offset + batchSize);
    const values: string[] = [];
    const tuples = batch.map((record, rowIndex) => {
      const placeholders = record.map((value, columnIndex) => {
        const parameter = rowIndex * record.length + columnIndex + 1;
        const isJson = columnIndex === record.length - 1 &&
          (table === 'sbom_components' || table === 'analysis_findings');
        values.push(value);
        return isJson ? `$${parameter}::jsonb` : `$${parameter}`;
      });
      return `(${placeholders.join(', ')})`;
    });
    await client.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`,
      values,
    );
  }
};

export class DatabaseStore {
  constructor(private readonly pool: Pool) {}

  async checkConnection(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async cleanupExpiredData(): Promise<void> {
    await this.pool.query('DELETE FROM osv_cache WHERE expires_at <= NOW()');
    await this.pool.query('DELETE FROM api_rate_limits WHERE expires_at <= NOW()');
  }

  async clearAnalyses(ownerId: string): Promise<void> {
    await this.pool.query('DELETE FROM sbom_analyses WHERE owner_id = $1', [ownerId]);
  }

  async createUser(email: string, passwordHash: string): Promise<UserRecord> {
    const result = await this.pool.query<UserRecord>(
      'INSERT INTO app_users(id, email, password_hash) VALUES($1, $2, $3) RETURNING id, email, password_hash',
      [randomUUID(), email, passwordHash],
    );
    return result.rows[0];
  }

  async listUserIds(): Promise<string[]> {
    const result = await this.pool.query<{ id: string }>('SELECT id FROM app_users');
    return result.rows.map((row) => row.id);
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const result = await this.pool.query<UserRecord>(
      'SELECT id, email, password_hash FROM app_users WHERE email = $1',
      [email],
    );
    return result.rows[0] || null;
  }

  async getAnalysis(id: string, ownerId: string): Promise<SBOMAnalysis | null> {
    const result = await this.pool.query<{ analysis_json: unknown }>(
      'SELECT analysis_json FROM sbom_analyses WHERE id = $1 AND owner_id = $2',
      [id, ownerId],
    );
    return result.rows[0] ? jsonFromDatabase<SBOMAnalysis>(result.rows[0].analysis_json) : null;
  }

  async listAnalyses(ownerId: string): Promise<AnalysisSummary[]> {
    const result = await this.pool.query<AnalysisSummary>(
      `SELECT id, name, format, enrichment_status, created_at
       FROM sbom_analyses WHERE owner_id = $1
       ORDER BY created_at DESC LIMIT 50`,
      [ownerId],
    );
    return result.rows;
  }

  async seedAnalysis(ownerId: string, analysis: SBOMAnalysis): Promise<void> {
    const existing = await this.pool.query<{ id: string }>(
      'SELECT id FROM sbom_analyses WHERE owner_id = $1 AND name = $2 LIMIT 1',
      [ownerId, analysis.name],
    );
    if (existing.rows[0]) return;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO sbom_analyses(id, owner_id, name, format, enrichment_status, analysis_json)
         VALUES($1, $2, $3, $4, $5, $6::jsonb)
         ON CONFLICT(id) DO NOTHING`,
        [analysis.id, ownerId, analysis.name, analysis.format, analysis.enrichmentStatus, JSON.stringify(analysis)],
      );
      await insertJsonRows(
        client,
        'sbom_components',
        ['analysis_id', 'component_ref', 'component_json'],
        analysis.nodes.map((node) => [
          analysis.id,
          node.id,
          JSON.stringify({
            ref: node.id,
            name: node.name,
            version: node.version,
            purl: null,
            ecosystem: node.ecosystem,
            licenses: [node.license],
            externalReferences: [],
          }),
        ]),
      );
      await insertJsonRows(
        client,
        'sbom_dependencies',
        ['analysis_id', 'source_ref', 'target_ref'],
        analysis.links.map((link) => [analysis.id, link.source, link.target]),
      );
      await insertJsonRows(
        client,
        'analysis_findings',
        ['analysis_id', 'finding_id', 'package_id', 'source', 'finding_json'],
        analysis.findings.map((finding) => [
          analysis.id,
          finding.id,
          finding.packageId,
          finding.source,
          JSON.stringify(finding),
        ]),
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async saveAnalysis(
    ownerId: string,
    parsed: ParsedSBOM,
    analysis: SBOMAnalysis,
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO sbom_analyses(id, owner_id, name, format, enrichment_status, analysis_json)
         VALUES($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          analysis.id,
          ownerId,
          analysis.name,
          analysis.format,
          analysis.enrichmentStatus,
          JSON.stringify(analysis),
        ],
      );
      await insertJsonRows(
        client,
        'sbom_components',
        ['analysis_id', 'component_ref', 'component_json'],
        parsed.components.map((component) => [
          analysis.id,
          component.ref,
          JSON.stringify(component),
        ]),
      );
      const dependencies = [...parsed.dependencies.entries()].flatMap(([source, targets]) =>
        [...targets].map((target) => [analysis.id, source, target]),
      );
      await insertJsonRows(
        client,
        'sbom_dependencies',
        ['analysis_id', 'source_ref', 'target_ref'],
        dependencies,
      );
      await insertJsonRows(
        client,
        'analysis_findings',
        ['analysis_id', 'finding_id', 'package_id', 'source', 'finding_json'],
        analysis.findings.map((finding) => [
          analysis.id,
          finding.id,
          finding.packageId,
          finding.source,
          JSON.stringify(finding),
        ]),
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async getOsvCache(purl: string): Promise<Record<string, unknown>[] | null> {
    return (await this.getOsvCacheBatch([purl])).get(purl) || null;
  }

  async getOsvCacheBatch(purls: string[]): Promise<Map<string, Record<string, unknown>[]>> {
    const cache = new Map<string, Record<string, unknown>[]>();
    if (purls.length === 0) return cache;
    const placeholders = purls.map((_purl, index) => `$${index + 1}`).join(', ');
    const result = await this.pool.query<{ purl: string; vulnerabilities: unknown }>(
      `SELECT purl, vulnerabilities FROM osv_cache
       WHERE purl IN (${placeholders}) AND expires_at > NOW()`,
      purls,
    );
    for (const row of result.rows) {
      cache.set(
        row.purl,
        jsonFromDatabase<unknown[]>(row.vulnerabilities).filter(
          (entry): entry is Record<string, unknown> =>
            typeof entry === 'object' && entry !== null && !Array.isArray(entry),
        ),
      );
    }
    await this.pool.query(
      `DELETE FROM osv_cache WHERE purl IN (${placeholders}) AND expires_at <= NOW()`,
      purls,
    );
    return cache;
  }

  async setOsvCache(
    purl: string,
    vulnerabilities: Record<string, unknown>[],
    ttlMs: number,
  ): Promise<void> {
    await this.setOsvCacheBatch([{ purl, vulnerabilities }], ttlMs);
  }

  async setOsvCacheBatch(
    entries: Array<{ purl: string; vulnerabilities: Record<string, unknown>[] }>,
    ttlMs: number,
  ): Promise<void> {
    if (entries.length === 0) return;
    const expiresAt = new Date(Date.now() + ttlMs);
    for (let offset = 0; offset < entries.length; offset += 250) {
      const batch = entries.slice(offset, offset + 250);
      const values: Array<string | Date> = [];
      const tuples = batch.map((entry, index) => {
        const parameter = index * 3;
        values.push(entry.purl, JSON.stringify(entry.vulnerabilities), expiresAt);
        return `($${parameter + 1}, $${parameter + 2}::jsonb, $${parameter + 3})`;
      });
      await this.pool.query(
        `INSERT INTO osv_cache(purl, vulnerabilities, expires_at)
         VALUES ${tuples.join(', ')}
         ON CONFLICT(purl) DO UPDATE SET
           vulnerabilities = EXCLUDED.vulnerabilities,
           expires_at = EXCLUDED.expires_at,
           updated_at = NOW()`,
        values,
      );
    }
    await this.pool.query('DELETE FROM osv_cache WHERE expires_at <= NOW()');
  }

  async consumeRateLimit(bucketKey: string, windowMs: number): Promise<number> {
    const expiresAt = new Date(Date.now() + windowMs);
    const result = await this.pool.query<{ request_count: number }>(
      `INSERT INTO api_rate_limits(bucket_key, request_count, expires_at)
       VALUES($1, 1, $2)
       ON CONFLICT(bucket_key) DO UPDATE SET
         request_count = CASE
           WHEN api_rate_limits.expires_at <= NOW() THEN 1
           ELSE api_rate_limits.request_count + 1
         END,
         expires_at = CASE
           WHEN api_rate_limits.expires_at <= NOW() THEN EXCLUDED.expires_at
           ELSE api_rate_limits.expires_at
         END
       RETURNING request_count`,
      [bucketKey, expiresAt],
    );
    if (result.rows[0].request_count % 100 === 0) {
      await this.pool.query('DELETE FROM api_rate_limits WHERE expires_at <= NOW()');
    }
    return Number(result.rows[0].request_count);
  }
}

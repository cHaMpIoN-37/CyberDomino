import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import type { AppConfig } from './config';
import { logFailure, logger } from './logger';

export const createDatabasePool = (config: AppConfig): Pool =>
  new Pool({
    connectionString: config.databaseUrl,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 15000,
    query_timeout: 20000,
    ...(config.databaseSsl ? { ssl: { rejectUnauthorized: true } } : {}),
  });

export const runMigrations = async (pool: Pool): Promise<void> => {
  const migrationName = '001_initial.sql';
  const migrationPath = fileURLToPath(new URL('./migrations/001_initial.sql', import.meta.url));
  const migration = await readFile(migrationPath, 'utf8');
  const client = await pool.connect();
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    await client.query('BEGIN');
    const reservation = await client.query(
      'INSERT INTO schema_migrations(name) VALUES($1) ON CONFLICT(name) DO NOTHING RETURNING name',
      [migrationName],
    );
    if (!reservation.rowCount) {
      await client.query('ROLLBACK');
      return;
    }
    await client.query(migration);
    await client.query('COMMIT');
    logger.info({ migration: migrationName }, 'Database migration applied');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    logFailure('Database migration failed', error);
    throw new Error('Database schema initialization failed.', { cause: error });
  } finally {
    client.release();
  }
};

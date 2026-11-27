import 'dotenv/config';
import { loadConfig } from './config';
import { createDatabasePool, runMigrations } from './database';
import { logFailure, logger } from './logger';

const run = async (): Promise<void> => {
  const pool = createDatabasePool(loadConfig());
  try {
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
};

void run().catch((error: unknown) => {
  logFailure('Database migration command failed', error);
  logger.error('Run npm run migrate after checking database configuration and connectivity');
  process.exitCode = 1;
});

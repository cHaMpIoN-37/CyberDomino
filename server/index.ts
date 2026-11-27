import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createApp } from './app';
import { loadConfig } from './config';
import { createDatabasePool, runMigrations } from './database';
import { logFailure, logger } from './logger';
import { DatabaseStore } from './store';

export { createApp } from './app';

export const startServer = async (): Promise<void> => {
  const config = loadConfig();
  const pool = createDatabasePool(config);
  pool.on('error', (error) => logFailure('Unexpected idle database client error', error));
  try {
    await runMigrations(pool);
    await new DatabaseStore(pool).cleanupExpiredData();
  } catch {
    await pool.end();
    process.exitCode = 1;
    return;
  }

  const server = createApp({ pool, config }).listen(config.port, '0.0.0.0', () => {
    logger.info({ port: config.port }, 'CyberDomino API listening');
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  server.keepAliveTimeout = 5_000;

  let shuttingDown = false;
  const cleanupTimer = setInterval(() => {
    void new DatabaseStore(pool).cleanupExpiredData()
      .catch((error: unknown) => logFailure('Expired database record cleanup failed', error));
  }, 15 * 60_000);
  cleanupTimer.unref();
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(cleanupTimer);
    logger.info({ signal }, 'Graceful shutdown started');
    const forceClose = setTimeout(() => {
      logger.error('Graceful shutdown timed out; closing active connections');
      server.closeAllConnections();
    }, 10_000);
    forceClose.unref();
    server.close((error) => {
      clearTimeout(forceClose);
      if (error) logFailure('HTTP server shutdown failed', error);
      void pool.end().then(() => {
        process.exitCode = error ? 1 : 0;
        logger.info('Graceful shutdown completed');
      }).catch((poolError: unknown) => {
        logFailure('Database pool shutdown failed', poolError);
        process.exitCode = 1;
      });
    });
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
};

const invokedAsEntrypoint =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedAsEntrypoint) {
  void startServer().catch((error: unknown) => {
    logFailure('CyberDomino API failed to start', error);
    process.exitCode = 1;
  });
}

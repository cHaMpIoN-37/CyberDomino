import { randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import cors from 'cors';
import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import type { Pool } from 'pg';
import { buildAnalysis, runCompromiseSimulation, type AnalysisServices } from './analysis';
import {
  clearSessionCookie,
  hashPassword,
  requireAuthentication,
  setSessionCookie,
  verifyPassword,
} from './auth';
import type { AppConfig } from './config';
import { logFailure, logger } from './logger';
import { persistentRateLimit } from './rateLimit';
import { DatabaseStore } from './store';
import { isSBOMFormat, parseSBOM } from './sbom';

const authInput = z.object({
  email: z.string().email().max(254).transform((email) => email.trim().toLowerCase()),
  password: z.string().min(12).max(128),
});
const uuid = z.string().uuid();
const uploadInput = z.object({
  format: z.enum(['cyclonedx', 'spdx']),
  name: z.string().min(1).max(255).regex(/\.json$/i),
  sbom: z.unknown(),
});
const simulationInput = z.object({
  sbomId: uuid,
  targetNodeId: z.string().min(1).max(255),
  scenario: z.enum(['compromised', 'patched']).optional(),
});
const dummyPasswordHash = bcrypt.hashSync(randomUUID(), 12);

export interface AppDependencies {
  pool: Pool;
  config: AppConfig;
  onOsvStatus?: (status: 'up' | 'down') => void;
  errorTrackingHook?: (event: {
    requestId: string;
    errorType: string;
    errorCode?: string;
    method: string;
    route: string;
  }) => void;
}

const asyncHandler = (
  handler: (request: Request, response: Response, next: NextFunction) => Promise<void>,
): RequestHandler =>
  (request, response, next) => {
    void handler(request, response, next).catch(next);
  };

const safeDbError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  const code = error.code;
  return typeof code === 'string' &&
    (code.startsWith('08') || ['ECONNREFUSED', 'ETIMEDOUT', '57P01', '53300'].includes(code));
};

const validMetricsToken = (provided: string | undefined, expected: string): boolean => {
  if (!provided) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
};

export const createApp = (dependencies: AppDependencies) => {
  const { pool, config, onOsvStatus } = dependencies;
  const app = express();
  const store = new DatabaseStore(pool);
  const originSet = new Set(config.corsOrigins);
  const metrics = {
    requests: 0,
    errors: 0,
    durationMs: 0,
    osvStatus: 'unknown' as 'unknown' | 'up' | 'down',
  };
  const services: AnalysisServices = {
    osvApiUrl: config.osvApiUrl,
    cache: store,
    onOsvStatus: (status) => {
      metrics.osvStatus = status;
      onOsvStatus?.(status);
    },
  };

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: config.environment === 'development' ? ["'self'", 'ws:'] : ["'self'"],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || originSet.has(origin)) callback(null, origin || false);
      else callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  }));
  app.use(express.json({ limit: '6mb', strict: true }));
  app.use((request, response, next) => {
    const startedAt = performance.now();
    const requestId = randomUUID();
    response.setHeader('X-Request-Id', requestId);
    response.on('finish', () => {
      const durationMs = performance.now() - startedAt;
      metrics.requests += 1;
      metrics.durationMs += durationMs;
      if (response.statusCode >= 500) metrics.errors += 1;
      logger.info({
        requestId,
        method: request.method,
        route: request.route?.path || (request.path.startsWith('/api/') ? '/api/:unmatched' : request.path),
        statusCode: response.statusCode,
        durationMs: Math.round(durationMs),
      }, 'HTTP request completed');
    });
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
      request.get('origin') &&
      !originSet.has(request.get('origin') || '')
    ) {
      response.status(403).json({ error: 'Request origin is not allowed.' });
      return;
    }
    next();
  });

  const requireAuth = requireAuthentication(config);
  const authRateLimit = persistentRateLimit(store, {
    limit: 10,
    windowMs: 60_000,
    scope: 'auth',
  });
  const uploadRateLimit = persistentRateLimit(store, {
    limit: 10,
    windowMs: 60 * 60_000,
    scope: 'sbom-upload',
  });
  const apiRateLimit = persistentRateLimit(store, {
    limit: 120,
    windowMs: 60_000,
    scope: 'api',
  });
  app.use('/api', apiRateLimit);

  app.get('/healthz', (_request, response) => {
    response.status(200).json({ status: 'ok' });
  });

  app.get('/readyz', asyncHandler(async (_request, response) => {
    try {
      await store.checkConnection();
      response.status(200).json({ status: 'ready' });
    } catch (error) {
      logFailure('Readiness database check failed', error);
      response.status(503).json({ status: 'not_ready' });
    }
  }));

  app.get('/metrics', (request, response) => {
    const supplied = request.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!config.metricsToken || !validMetricsToken(supplied, config.metricsToken)) {
      response.status(404).end();
      return;
    }
    response.type('text/plain').send(
      [
        '# TYPE cyberdomino_http_requests_total counter',
        `cyberdomino_http_requests_total ${metrics.requests}`,
        '# TYPE cyberdomino_http_errors_total counter',
        `cyberdomino_http_errors_total ${metrics.errors}`,
        '# TYPE cyberdomino_http_duration_milliseconds_total counter',
        `cyberdomino_http_duration_milliseconds_total ${Math.round(metrics.durationMs)}`,
        '# TYPE cyberdomino_osv_up gauge',
        `cyberdomino_osv_up ${metrics.osvStatus === 'up' ? 1 : metrics.osvStatus === 'down' ? 0 : -1}`,
        '',
      ].join('\n'),
    );
  });

  app.get('/ops/status', asyncHandler(async (request, response) => {
    const supplied = request.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!config.metricsToken || !validMetricsToken(supplied, config.metricsToken)) {
      response.status(404).end();
      return;
    }
    let databaseStatus: 'up' | 'down' = 'up';
    try {
      await store.checkConnection();
    } catch (error) {
      databaseStatus = 'down';
      logFailure('Operational database status check failed', error);
    }
    response.status(databaseStatus === 'up' ? 200 : 503).json({
      database: databaseStatus,
      osv: metrics.osvStatus,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  }));

  app.post('/api/auth/register', authRateLimit, asyncHandler(async (request, response) => {
    if (!config.allowRegistration) {
      response.status(403).json({ error: 'Account registration is disabled.' });
      return;
    }
    const input = authInput.safeParse(request.body);
    if (!input.success) {
      response.status(400).json({ error: 'Provide a valid email and a password of 12 to 128 characters.' });
      return;
    }
    try {
      const user = await store.createUser(input.data.email, await hashPassword(input.data.password));
      setSessionCookie(response, user.id, config);
      response.status(201).json({ user: { id: user.id, email: user.email }, expiresIn: 900 });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
        response.status(409).json({ error: 'An account with that email already exists.' });
        return;
      }
      throw error;
    }
  }));

  app.post('/api/auth/login', authRateLimit, asyncHandler(async (request, response) => {
    const input = authInput.safeParse(request.body);
    if (!input.success) {
      response.status(400).json({ error: 'Provide a valid email and password.' });
      return;
    }
    const user = await store.findUserByEmail(input.data.email);
    const valid = await verifyPassword(
      input.data.password,
      user?.password_hash || dummyPasswordHash,
    );
    if (!user || !valid) {
      response.status(401).json({ error: 'Email or password is incorrect.' });
      return;
    }
    setSessionCookie(response, user.id, config);
    response.status(200).json({ user: { id: user.id, email: user.email }, expiresIn: 900 });
  }));

  app.post('/api/auth/logout', requireAuth, asyncHandler(async (request, response) => {
    await store.clearAnalyses(request.userId || '');
    clearSessionCookie(response, config);
    response.status(204).end();
  }));

  app.get('/api/auth/me', requireAuth, asyncHandler(async (request, response) => {
    const result = await pool.query<{ id: string; email: string }>(
      'SELECT id, email FROM app_users WHERE id = $1',
      [request.userId],
    );
    if (!result.rows[0]) {
      response.status(401).json({ error: 'Authentication is required.' });
      return;
    }
    response.json({ user: result.rows[0] });
  }));

  app.get('/api/sbom', requireAuth, asyncHandler(async (request, response) => {
    response.json({ analyses: await store.listAnalyses(request.userId || '') });
  }));

  app.post('/api/sbom/upload', requireAuth, uploadRateLimit, asyncHandler(async (request, response) => {
    if (!isSBOMFormat(request.body?.format)) {
      response.status(400).json({ error: 'Format must be "cyclonedx" or "spdx".' });
      return;
    }
    const input = uploadInput.safeParse(request.body);
    if (!input.success) {
      response.status(400).json({ error: 'Provide a JSON SBOM and a .json file name of at most 255 characters.' });
      return;
    }
    let parsed;
    try {
      parsed = parseSBOM(input.data.format, input.data.sbom);
    } catch (error) {
      response.status(400).json({
        error: error instanceof Error ? error.message : 'SBOM document is invalid.',
      });
      return;
    }
    const analysis = await buildAnalysis(
      parsed,
      path.basename(input.data.name),
      services,
    );
    await store.saveAnalysis(request.userId || '', parsed, analysis);
    response.status(201).json(analysis);
  }));

  const getOwnedAnalysis = async (id: string, ownerId: string) =>
    store.getAnalysis(id, ownerId);

  app.get('/api/sbom/:id', requireAuth, asyncHandler(async (request, response) => {
    if (!uuid.safeParse(request.params.id).success) {
      response.status(404).json({ error: 'SBOM analysis was not found.' });
      return;
    }
    const analysis = await getOwnedAnalysis(request.params.id, request.userId || '');
    if (!analysis) {
      response.status(404).json({ error: 'SBOM analysis was not found.' });
      return;
    }
    response.json(analysis);
  }));

  app.get('/api/dependencies/graph/:id', requireAuth, asyncHandler(async (request, response) => {
    const analysis = uuid.safeParse(request.params.id).success
      ? await getOwnedAnalysis(request.params.id, request.userId || '')
      : null;
    if (!analysis) {
      response.status(404).json({ error: 'SBOM analysis was not found.' });
      return;
    }
    response.json({ nodes: analysis.nodes, links: analysis.links });
  }));

  app.get('/api/risk/assessment/:id', requireAuth, asyncHandler(async (request, response) => {
    const analysis = uuid.safeParse(request.params.id).success
      ? await getOwnedAnalysis(request.params.id, request.userId || '')
      : null;
    if (!analysis) {
      response.status(404).json({ error: 'SBOM analysis was not found.' });
      return;
    }
    response.json({
      stats: analysis.stats,
      nodes: analysis.nodes,
      findings: analysis.findings,
      enrichmentStatus: analysis.enrichmentStatus,
      enrichment: analysis.enrichment,
    });
  }));

  app.post('/api/simulation/run', requireAuth, asyncHandler(async (request, response) => {
    const input = simulationInput.safeParse(request.body);
    if (!input.success) {
      response.status(400).json({ error: 'A valid sbomId, targetNodeId, and scenario are required.' });
      return;
    }
    const analysis = await getOwnedAnalysis(input.data.sbomId, request.userId || '');
    if (!analysis) {
      response.status(404).json({ error: 'SBOM analysis was not found.' });
      return;
    }
    try {
      response.json(runCompromiseSimulation(
        analysis,
        input.data.targetNodeId,
        input.data.scenario || 'compromised',
      ));
    } catch (error) {
      response.status(400).json({
        error: error instanceof Error ? error.message : 'Simulation could not be completed.',
      });
    }
  }));

  app.get('/api/mitigation/:id', requireAuth, asyncHandler(async (request, response) => {
    const analysis = uuid.safeParse(request.params.id).success
      ? await getOwnedAnalysis(request.params.id, request.userId || '')
      : null;
    if (!analysis) {
      response.status(404).json({ error: 'SBOM analysis was not found.' });
      return;
    }
    response.json(analysis.recommendations);
  }));

  const builtFrontend = path.resolve(process.cwd(), 'dist');
  app.use(express.static(builtFrontend, { dotfiles: 'deny', index: false }));
  app.get('*', (request, response, next) => {
    if (request.path.startsWith('/api/') || request.path === '/healthz' || request.path === '/readyz') {
      response.status(404).json({ error: 'Route was not found.' });
      return;
    }
    response.sendFile(path.join(builtFrontend, 'index.html'), (error) => {
      if (error) next(error);
    });
  });

  const reportError = (request: Request, response: Response, error: unknown): void => {
    try {
      const requestId = response.getHeader('X-Request-Id');
      dependencies.errorTrackingHook?.({
        requestId: typeof requestId === 'string' ? requestId : 'unknown',
        errorType: error instanceof Error ? error.name : 'UnknownError',
        errorCode: typeof error === 'object' && error !== null && 'code' in error &&
          typeof error.code === 'string'
          ? error.code
          : undefined,
        method: request.method,
        route: request.route?.path || '/unmatched',
      });
    } catch (hookError) {
      logFailure('Error-tracking hook failed', hookError);
    }
  };

  const errorHandler: ErrorRequestHandler = (error, request, response, _next) => {
    if (response.headersSent) return;
    const errorCode = typeof error === 'object' && error !== null && 'type' in error
      ? error.type
      : undefined;
    if (errorCode === 'entity.too.large') {
      response.status(413).json({ error: 'Request body exceeds the 6 MB limit.' });
      return;
    }
    if (errorCode === 'entity.parse.failed') {
      response.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (safeDbError(error)) {
      logFailure('API database operation failed', error);
      reportError(request, response, error);
      response.status(503).json({ error: 'Service temporarily unavailable.' });
      return;
    }
    reportError(request, response, error);
    logFailure('Unhandled API request error', error);
    response.status(500).json({ error: 'An unexpected server error occurred.' });
  };
  app.use(errorHandler);
  return app;
};

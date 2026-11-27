import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseStore } from './store';
import { logFailure, logger } from './logger';

export const persistentRateLimit = (
  store: DatabaseStore,
  options: { limit: number; windowMs: number; scope: string },
) => async (request: Request, response: Response, next: NextFunction): Promise<void> => {
  const address = request.ip || request.socket.remoteAddress || 'unknown';
  const identity = createHash('sha256').update(`${options.scope}\0${address}`).digest('hex');
  try {
    const requestCount = await store.consumeRateLimit(identity, options.windowMs);
    const allowed = requestCount <= options.limit;
    response.setHeader('RateLimit-Limit', String(options.limit));
    response.setHeader('RateLimit-Remaining', String(Math.max(0, options.limit - requestCount)));
    if (!allowed) {
      response.setHeader('Retry-After', String(Math.ceil(options.windowMs / 1000)));
      response.status(429).json({ error: 'Too many requests. Try again later.' });
      return;
    }
    next();
  } catch (error) {
    logFailure('Rate-limit storage is unavailable', error);
    logger.warn({ scope: options.scope }, 'Request rejected because rate limiting is unavailable');
    response.status(503).json({ error: 'Service temporarily unavailable.' });
  }
};

import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: {
    paths: [
      'authorization',
      'cookie',
      'password',
      'token',
      'req.headers.authorization',
      'req.headers.cookie',
      'req.body',
    ],
    censor: '[REDACTED]',
  },
});

export const logFailure = (message: string, error: unknown): void => {
  const value = typeof error === 'object' && error !== null ? error : {};
  const record = value as { code?: unknown; name?: unknown };
  logger.error(
    {
      errorType: typeof record.name === 'string' ? record.name : 'UnknownError',
      errorCode: typeof record.code === 'string' ? record.code : undefined,
    },
    message,
  );
};

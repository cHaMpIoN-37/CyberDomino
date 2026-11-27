import { z } from 'zod';

const booleanFromEnv = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

const rawConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().url(),
  DATABASE_SSL: booleanFromEnv,
  JWT_SECRET: z.string().min(32),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  CORS_ORIGINS: z.string().optional(),
  ALLOW_REGISTRATION: booleanFromEnv,
  OSV_API_URL: z.string().url().default('https://api.osv.dev/v1/querybatch'),
  METRICS_TOKEN: z
    .string()
    .optional()
    .transform((value) => value || undefined)
    .pipe(z.string().min(32).optional()),
});

export interface AppConfig {
  environment: 'development' | 'test' | 'production';
  port: number;
  databaseUrl: string;
  databaseSsl: boolean;
  jwtSecret: string;
  trustProxyHops: number;
  corsOrigins: string[];
  allowRegistration: boolean;
  osvApiUrl: string;
  metricsToken?: string;
}

export const loadConfig = (
  source: NodeJS.ProcessEnv = process.env,
): AppConfig => {
  const parsed = rawConfigSchema.safeParse(source);
  if (!parsed.success) {
    const invalidKeys = parsed.error.issues.map((issue) => issue.path.join('.'));
    throw new Error(`Invalid application configuration: ${[...new Set(invalidKeys)].join(', ')}.`);
  }
  const values = parsed.data;
  const environment = values.NODE_ENV;
  const databaseUrl = new URL(values.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
    throw new Error('DATABASE_URL must use the PostgreSQL protocol.');
  }
  if (environment === 'production' && !values.CORS_ORIGINS) {
    throw new Error('CORS_ORIGINS must be configured in production.');
  }
  if (environment === 'production' && !values.DATABASE_SSL) {
    throw new Error('DATABASE_SSL=true is required in production.');
  }
  if (
    environment === 'production' &&
    (values.JWT_SECRET.toLowerCase().includes('replace') ||
      databaseUrl.password.toLowerCase().includes('replace') ||
      !databaseUrl.password)
  ) {
    throw new Error('Production JWT and database credentials must be non-placeholder secrets.');
  }
  const corsOrigins = (values.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of corsOrigins) {
    const parsedOrigin = new URL(origin);
    if (
      parsedOrigin.origin !== origin ||
      (environment === 'production' &&
        (parsedOrigin.protocol !== 'https:' || ['localhost', '127.0.0.1'].includes(parsedOrigin.hostname)))
    ) {
      throw new Error('CORS_ORIGINS must contain exact origins and use HTTPS in production.');
    }
  }
  const osvUrl = new URL(values.OSV_API_URL);
  if (environment === 'production' && osvUrl.protocol !== 'https:') {
    throw new Error('OSV_API_URL must use HTTPS in production.');
  }
  return {
    environment,
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    databaseSsl: values.DATABASE_SSL,
    jwtSecret: values.JWT_SECRET,
    trustProxyHops: values.TRUST_PROXY_HOPS,
    corsOrigins,
    allowRegistration:
      source.ALLOW_REGISTRATION === undefined
        ? environment !== 'production'
        : values.ALLOW_REGISTRATION,
    osvApiUrl: osvUrl.toString(),
    metricsToken: values.METRICS_TOKEN,
  };
};

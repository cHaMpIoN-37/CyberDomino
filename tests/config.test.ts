import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../server/config';

const common = {
  DATABASE_URL: 'postgres://cyberdomino:non-placeholder-password@localhost:5432/cyberdomino',
  JWT_SECRET: 'test-secret-with-more-than-thirty-two-characters',
  CORS_ORIGINS: 'https://app.example.test',
};

test('requires production HTTPS, exact origins, TLS database connections, and non-placeholder secrets', () => {
  assert.throws(
    () => loadConfig({ ...common, NODE_ENV: 'production', DATABASE_SSL: 'false' }),
    /DATABASE_SSL=true/,
  );
  assert.throws(
    () => loadConfig({
      ...common,
      NODE_ENV: 'production',
      DATABASE_SSL: 'true',
      CORS_ORIGINS: 'https://app.example.test/path',
    }),
    /exact origins/,
  );
  assert.throws(
    () => loadConfig({
      ...common,
      NODE_ENV: 'production',
      DATABASE_SSL: 'true',
      JWT_SECRET: 'replace-this-with-a-production-secret-value',
    }),
    /non-placeholder secrets/,
  );
});

test('defaults registration off in production and on for local development', () => {
  const production = loadConfig({
    ...common,
    NODE_ENV: 'production',
    DATABASE_SSL: 'true',
  });
  const development = loadConfig({
    ...common,
    NODE_ENV: 'development',
  });
  assert.equal(production.allowRegistration, false);
  assert.equal(development.allowRegistration, true);
});

import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import type { Pool } from 'pg';
import { DataType, newDb } from 'pg-mem';
import { createApp } from '../server/app';
import { loadConfig } from '../server/config';
import { runMigrations } from '../server/database';
import { DatabaseStore } from '../server/store';
import type { SBOMAnalysis, SimulationResult } from '../src/types';

const config = loadConfig({
  NODE_ENV: 'test',
  PORT: '3001',
  DATABASE_URL: 'postgres://test:test@localhost:5432/cyberdomino',
  DATABASE_SSL: 'false',
  JWT_SECRET: 'test-only-secret-with-more-than-thirty-two-characters',
  CORS_ORIGINS: 'http://localhost:3000',
  ALLOW_REGISTRATION: 'true',
  OSV_API_URL: 'https://osv.invalid/v1/querybatch',
});

const createDatabase = async () => {
  const database = newDb({ noAstCoverageCheck: true });
  database.public.registerFunction({
    name: 'now',
    args: [],
    returns: DataType.timestamptz,
    implementation: () => new Date(),
  }, true);
  const adapter = database.adapters.createPg();
  const pool = new adapter.Pool();
  await runMigrations(pool);
  return { database, adapter, pool };
};

const startServer = async (pool: Pool) => {
  const server = createApp({ pool, config }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
};

const closeServer = async (server: Server) => {
  if (!server.listening) return;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
};

const register = async (baseUrl: string, email: string) => {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'secure-password-123' }),
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  return cookie;
};

const sbomPayload = {
  format: 'spdx',
  name: 'test.json',
  sbom: {
    spdxVersion: 'SPDX-2.3',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: 'test-app',
    packages: [
      { SPDXID: 'SPDXRef-App', name: 'test-app', versionInfo: '1.0.0' },
      { SPDXID: 'SPDXRef-Lib', name: 'test-lib', versionInfo: '2.0.0' },
    ],
    relationships: [
      {
        spdxElementId: 'SPDXRef-DOCUMENT',
        relatedSpdxElement: 'SPDXRef-App',
        relationshipType: 'DESCRIBES',
      },
      {
        spdxElementId: 'SPDXRef-App',
        relatedSpdxElement: 'SPDXRef-Lib',
        relationshipType: 'DEPENDS_ON',
      },
    ],
    vulnerabilities: [{
      id: 'CVE-2025-11111',
      description: 'Recorded SPDX finding.',
      ratings: [{ severity: 'HIGH', score: 8.1 }],
      affects: [{ ref: 'SPDXRef-Lib' }],
    }],
  },
};

test('authenticated SBOM records are shared across API instances and survive a server restart', async (context) => {
  const { adapter, pool } = await createDatabase();
  const secondPool = new adapter.Pool();
  const first = await startServer(pool);
  const second = await startServer(secondPool);
  context.after(async () => {
    await closeServer(first.server);
    await closeServer(second.server);
    await pool.end();
    await secondPool.end();
  });

  const cookie = await register(first.baseUrl, 'owner@example.test');
  const unauthenticated = await fetch(`${first.baseUrl}/api/sbom`);
  assert.equal(unauthenticated.status, 401);

  const uploadResponse = await fetch(`${first.baseUrl}/api/sbom/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(sbomPayload),
  });
  assert.equal(uploadResponse.status, 201);
  const analysis = (await uploadResponse.json()) as SBOMAnalysis;
  assert.equal(analysis.nodes.length, 2);
  assert.equal(analysis.findings[0].id, 'CVE-2025-11111');

  const sharedResponse = await fetch(`${second.baseUrl}/api/sbom/${analysis.id}`, {
    headers: { cookie },
  });
  assert.equal(sharedResponse.status, 200);
  const shared = (await sharedResponse.json()) as SBOMAnalysis;
  assert.equal(shared.id, analysis.id);
  assert.equal(shared.findings[0].id, 'CVE-2025-11111');
  const componentRows = await secondPool.query(
    'SELECT component_ref FROM sbom_components WHERE analysis_id = $1',
    [analysis.id],
  );
  const dependencyRows = await secondPool.query(
    'SELECT source_ref, target_ref FROM sbom_dependencies WHERE analysis_id = $1',
    [analysis.id],
  );
  const findingRows = await secondPool.query(
    'SELECT finding_id FROM analysis_findings WHERE analysis_id = $1',
    [analysis.id],
  );
  assert.equal(componentRows.rowCount, 2);
  assert.equal(dependencyRows.rowCount, 1);
  assert.equal(findingRows.rowCount, 1);

  const firstStore = new DatabaseStore(pool);
  const sharedStore = new DatabaseStore(secondPool);
  await firstStore.setOsvCache('pkg:npm/persisted@1.0.0', [{ id: 'OSV-TEST' }], 60_000);
  assert.deepEqual(await sharedStore.getOsvCache('pkg:npm/persisted@1.0.0'), [{ id: 'OSV-TEST' }]);
  await firstStore.setOsvCache('pkg:npm/expired@1.0.0', [{ id: 'OSV-OLD' }], -1);
  assert.equal(await sharedStore.getOsvCache('pkg:npm/expired@1.0.0'), null);

  await closeServer(first.server);
  const restartedPool = new adapter.Pool();
  const restarted = await startServer(restartedPool);
  context.after(async () => {
    await closeServer(restarted.server);
    await restartedPool.end();
  });
  const afterRestart = await fetch(`${restarted.baseUrl}/api/sbom/${analysis.id}`, {
    headers: { cookie },
  });
  assert.equal(afterRestart.status, 200);
  assert.equal((await afterRestart.json() as SBOMAnalysis).id, analysis.id);

  const graphResponse = await fetch(`${second.baseUrl}/api/dependencies/graph/${analysis.id}`, {
    headers: { cookie },
  });
  assert.equal(graphResponse.status, 200);
  const graph = (await graphResponse.json()) as { nodes: unknown[]; links: unknown[] };
  assert.equal(graph.nodes.length, 2);
  assert.equal(graph.links.length, 1);
  const riskResponse = await fetch(`${second.baseUrl}/api/risk/assessment/${analysis.id}`, {
    headers: { cookie },
  });
  assert.equal(riskResponse.status, 200);
  const risk = await riskResponse.json();
  assert.equal(risk.enrichmentStatus, 'partial');
  assert.equal(risk.enrichment.packagesSkipped, 1);

  const targetNode = analysis.nodes.find((node) => node.name === 'test-lib');
  assert.ok(targetNode);
  const simulationResponse = await fetch(`${second.baseUrl}/api/simulation/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      sbomId: analysis.id,
      targetNodeId: targetNode.id,
      scenario: 'compromised',
    }),
  });
  assert.equal(simulationResponse.status, 200);
  const simulation = (await simulationResponse.json()) as SimulationResult;
  assert.deepEqual(simulation.affectedApplications.map((node) => node.name), ['test-app']);
});

test('analysis authorization, authentication expiry, rate limits, and health endpoints are enforced', async (context) => {
  const { pool } = await createDatabase();
  const server = await startServer(pool);
  context.after(async () => {
    await closeServer(server.server);
    await pool.end();
  });
  const ownerCookie = await register(server.baseUrl, 'owner@example.test');
  const otherCookie = await register(server.baseUrl, 'other@example.test');
  const uploadResponse = await fetch(`${server.baseUrl}/api/sbom/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: ownerCookie },
    body: JSON.stringify(sbomPayload),
  });
  const analysis = (await uploadResponse.json()) as SBOMAnalysis;

  const forbidden = await fetch(`${server.baseUrl}/api/sbom/${analysis.id}`, {
    headers: { cookie: otherCookie },
  });
  assert.equal(forbidden.status, 404);

  const expiredToken = jwt.sign(
    { sub: '00000000-0000-4000-8000-000000000001' },
    config.jwtSecret,
    {
      algorithm: 'HS256',
      audience: 'cyberdomino-api',
      issuer: 'cyberdomino',
      expiresIn: -1,
    },
  );
  const expired = await fetch(`${server.baseUrl}/api/sbom/${analysis.id}`, {
    headers: { authorization: `Bearer ${expiredToken}` },
  });
  assert.equal(expired.status, 401);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    await fetch(`${server.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'absent@example.test', password: 'secure-password-123' }),
    });
  }
  const rateLimited = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'absent@example.test', password: 'secure-password-123' }),
  });
  assert.equal(rateLimited.status, 429);

  assert.equal((await fetch(`${server.baseUrl}/healthz`)).status, 200);
  assert.equal((await fetch(`${server.baseUrl}/readyz`)).status, 200);

  const wrongOrigin = await fetch(`${server.baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { origin: 'https://attacker.example' },
  });
  assert.equal(wrongOrigin.status, 403);
});

test('SBOM API rejects invalid upload formats and oversized request bodies', async (context) => {
  const { pool } = await createDatabase();
  const server = await startServer(pool);
  context.after(async () => {
    await closeServer(server.server);
    await pool.end();
  });
  const cookie = await register(server.baseUrl, 'validation@example.test');
  const invalidResponse = await fetch(`${server.baseUrl}/api/sbom/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ ...sbomPayload, format: 'unknown' }),
  });
  assert.equal(invalidResponse.status, 400);

  const invalidFileName = await fetch(`${server.baseUrl}/api/sbom/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ ...sbomPayload, name: 'payload.txt' }),
  });
  assert.equal(invalidFileName.status, 400);

  const oversized = await fetch(`${server.baseUrl}/api/sbom/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ data: 'x'.repeat(6 * 1024 * 1024 + 1) }),
  });
  assert.equal(oversized.status, 413);
});

test('health remains live while readiness reports a lost database connection', async (context) => {
  const { pool, database } = await createDatabase();
  const server = await startServer(pool);
  context.after(async () => {
    await closeServer(server.server);
    await pool.end();
  });
  database.public.interceptQueries((sql) => {
    if (sql.trim() === 'SELECT 1') {
      throw Object.assign(new Error('simulated unavailable database'), { code: 'ECONNREFUSED' });
    }
    return null;
  });

  assert.equal((await fetch(`${server.baseUrl}/healthz`)).status, 200);
  const readiness = await fetch(`${server.baseUrl}/readyz`);
  assert.equal(readiness.status, 503);
  assert.deepEqual(await readiness.json(), { status: 'not_ready' });
});

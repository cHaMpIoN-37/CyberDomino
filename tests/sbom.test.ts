import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAnalysis, runCompromiseSimulation } from '../server/analysis';
import { parseSBOM } from '../server/sbom';

const cycloneSBOM = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  metadata: {
    component: { type: 'application', name: 'storefront', version: '1.0.0', 'bom-ref': 'app' },
  },
  components: [
    {
      type: 'library',
      name: 'http-client',
      version: '2.0.0',
      'bom-ref': 'client',
      purl: 'pkg:npm/http-client@2.0.0',
      licenses: [{ license: { id: 'MIT' } }],
    },
    { type: 'library', name: 'redirector', version: '1.2.0', 'bom-ref': 'redirector' },
  ],
  dependencies: [
    { ref: 'app', dependsOn: ['client'] },
    { ref: 'client', dependsOn: ['redirector'] },
  ],
  vulnerabilities: [
    {
      id: 'CVE-2025-12345',
      description: 'Recorded in the input SBOM.',
      ratings: [{ severity: 'high', score: 8.1 }],
      affects: [{ ref: 'redirector' }],
    },
  ],
};

test('parses CycloneDX packages, licenses, and dependency direction for impact traversal', () => {
  const parsed = parseSBOM('cyclonedx', cycloneSBOM);
  assert.equal(parsed.components.length, 3);
  assert.equal(parsed.components[1].licenses[0], 'MIT');
  assert.equal(parsed.dependencies.get('app')?.has('client'), true);
  assert.equal(parsed.findings[0].id, 'CVE-2025-12345');
  assert.equal(parsed.findings[0].packageId, 'redirector');
});

test('parses SPDX package URLs, licenses, root and inverse relationships', () => {
  const parsed = parseSBOM('spdx', {
    spdxVersion: 'SPDX-2.3',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: 'library',
    packages: [
      {
        SPDXID: 'SPDXRef-Root',
        name: 'library',
        versionInfo: '1.0.0',
        licenseDeclared: 'MIT OR Apache-2.0',
        externalRefs: [{ referenceType: 'purl', referenceLocator: 'pkg:npm/library@1.0.0' }],
      },
      { SPDXID: 'SPDXRef-Dep', name: 'dep', versionInfo: '3.0.0' },
    ],
    relationships: [
      { spdxElementId: 'SPDXRef-DOCUMENT', relatedSpdxElement: 'SPDXRef-Root', relationshipType: 'DESCRIBES' },
      { spdxElementId: 'SPDXRef-Dep', relatedSpdxElement: 'SPDXRef-Root', relationshipType: 'DEPENDENCY_OF' },
    ],
  });
  assert.equal(parsed.rootRefs.has('SPDXRef-Root'), true);
  assert.equal(parsed.components[0].licenses.join(', '), 'MIT, Apache-2.0');
  assert.equal(parsed.components[0].purl, 'pkg:npm/library@1.0.0');
  assert.equal(parsed.dependencies.get('SPDXRef-Root')?.has('SPDXRef-Dep'), true);
});

test('rejects malformed SBOM structure and oversized collections', () => {
  assert.throws(() => parseSBOM('cyclonedx', {}), /metadata\.component/);
  assert.throws(
    () =>
      parseSBOM('spdx', {
        spdxVersion: 'SPDX-2.3',
        SPDXID: 'SPDXRef-DOCUMENT',
        name: 'too-many',
        packages: Array(20_001).fill({ SPDXID: 'id', name: 'pkg' }),
      }),
    /exceeds 20000 entries/,
  );
});

test('builds explainable risk and deterministic downstream simulation from SBOM data', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ results: [{ vulns: [] }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  try {
    const parsed = parseSBOM('cyclonedx', cycloneSBOM);
    const analysis = await buildAnalysis(parsed, 'storefront.json');
    const redirector = analysis.nodes.find((node) => node.name === 'redirector');
    assert.ok(redirector);
    assert.equal(redirector.riskAssessmentStatus, 'assessed');
    assert.equal(redirector.dependentsCount, 2);
    assert.equal(redirector.applicationsAffectedCount, 1);
    assert.equal(redirector.cvss, 8.1);
    assert.equal(analysis.recommendations.length, 1);

    const first = runCompromiseSimulation(analysis, redirector.id);
    const second = runCompromiseSimulation(analysis, redirector.id);
    assert.deepEqual(
      first.paths.map((path) => path.nodes.map((node) => node.name)),
      second.paths.map((path) => path.nodes.map((node) => node.name)),
    );
    assert.deepEqual(first.affectedApplications.map((node) => node.name), ['storefront']);
    assert.match(first.explanation, /not evidence of an incident/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('uses OSV records and fixed-version evidence without fabricating a score', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        results: [
          {
            vulns: [
              {
                id: 'GHSA-test-1234',
                summary: 'Test advisory',
                aliases: ['CVE-2025-67890'],
                database_specific: { severity: 'HIGH' },
                affected: [
                  {
                    ranges: [{ events: [{ introduced: '0' }, { fixed: '2.0.1' }] }],
                  },
                ],
                references: [{ url: 'https://osv.dev/vulnerability/GHSA-test-1234' }],
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  try {
    const parsed = parseSBOM('cyclonedx', {
      bomFormat: 'CycloneDX',
      metadata: {
        component: { type: 'application', name: 'demo', version: '1.0.0', 'bom-ref': 'app' },
      },
      components: [
        {
          type: 'library',
          name: 'sample',
          version: '1.2.3',
          'bom-ref': 'sample',
          purl: 'pkg:npm/retry-sample@1.2.3',
        },
      ],
      dependencies: [{ ref: 'app', dependsOn: ['sample'] }],
    });
    const analysis = await buildAnalysis(parsed, 'sample.json');
    assert.equal(analysis.enrichmentStatus, 'completed');
    assert.equal(analysis.findings[0].id, 'GHSA-test-1234');
    assert.equal(analysis.findings[0].cvss, null);
    assert.deepEqual(analysis.findings[0].fixedVersions, ['2.0.1']);
    assert.equal(analysis.recommendations[0].recommendedVersion, '2.0.1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('retries OSV rate limiting and marks successful lookup scores as estimates', async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) {
      return new Response('', {
        status: 429,
        headers: { 'retry-after': '0' },
      });
    }
    return new Response(JSON.stringify({ results: [{ vulns: [] }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const parsed = parseSBOM('cyclonedx', {
      bomFormat: 'CycloneDX',
      metadata: {
        component: { type: 'application', name: 'demo', version: '1.0.0', 'bom-ref': 'app' },
      },
      components: [{
        type: 'library',
        name: 'sample',
        version: '1.2.3',
        'bom-ref': 'sample',
        purl: 'pkg:npm/timeout-sample@1.2.3',
      }],
      dependencies: [{ ref: 'app', dependsOn: ['sample'] }],
    });
    const analysis = await buildAnalysis(parsed, 'sample.json');
    const sample = analysis.nodes.find((node) => node.name === 'sample');
    assert.ok(sample);
    assert.equal(attempts, 2);
    assert.equal(analysis.enrichmentStatus, 'completed');
    assert.equal(sample.risk, 'LOW');
    assert.equal(sample.riskScoreKind, 'estimated');
    assert.match(sample.explanation.summary, /not a guarantee of safety/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('marks exhausted OSV failures as failed and leaves packages unassessed', async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async (_input, init) => {
    attempts += 1;
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')));
    });
  };
  try {
    const parsed = parseSBOM('cyclonedx', {
      bomFormat: 'CycloneDX',
      metadata: {
        component: { type: 'application', name: 'demo', version: '1.0.0', 'bom-ref': 'app' },
      },
      components: [{
        type: 'library',
        name: 'sample',
        version: '1.2.3',
        'bom-ref': 'sample',
        purl: 'pkg:npm/sample@1.2.3',
      }],
      dependencies: [{ ref: 'app', dependsOn: ['sample'] }],
    });
    const analysis = await buildAnalysis(parsed, 'sample.json', { osvTimeoutMs: 1 });
    const sample = analysis.nodes.find((node) => node.name === 'sample');
    assert.ok(sample);
    assert.equal(attempts, 3);
    assert.equal(analysis.enrichmentStatus, 'failed');
    assert.equal(analysis.enrichment.failureReason, 'upstream_unavailable');
    assert.equal(analysis.enrichment.packagesFailed, 1);
    assert.equal(sample.risk, 'UNKNOWN');
    assert.equal(sample.riskScoreKind, 'not_assessed');
    assert.match(sample.explanation.summary, /not assessed/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reports partial enrichment and never converts unqueryable packages to low risk', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ results: [{ vulns: [] }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  try {
    const parsed = parseSBOM('cyclonedx', {
      bomFormat: 'CycloneDX',
      metadata: {
        component: { type: 'application', name: 'demo', version: '1.0.0', 'bom-ref': 'app' },
      },
      components: [
        {
          type: 'library',
          name: 'queried',
          version: '1.2.3',
          'bom-ref': 'queried',
          purl: 'pkg:npm/queried@1.2.3',
        },
        { type: 'library', name: 'unknown', version: '2.0.0', 'bom-ref': 'unknown' },
      ],
      dependencies: [{ ref: 'app', dependsOn: ['queried', 'unknown'] }],
    });
    const analysis = await buildAnalysis(parsed, 'sample.json');
    const unknown = analysis.nodes.find((node) => node.name === 'unknown');
    assert.ok(unknown);
    assert.equal(analysis.enrichmentStatus, 'partial');
    assert.equal(analysis.enrichment.packagesSkipped, 1);
    assert.equal(unknown.risk, 'UNKNOWN');
    assert.equal(unknown.riskAssessmentStatus, 'unavailable');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

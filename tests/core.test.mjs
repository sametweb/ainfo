import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import {
  buildSelfAinfoMcpRecord,
  getMcpStartupTokens,
  MCP_TOOLS,
} from '../dist/mcp-tools.js';
import {
  applyContestedOverlay,
  isOptedOutCandidate,
  isOptedOutSlug,
  loadContestedConfig,
  loadOptOutConfig,
} from '../dist/overrides.js';
import { computeScores, sanitizeLegacyVerdict } from '../dist/scorer.js';
import { auditSecurity, sanitizeLegacyFindings } from '../dist/security.js';
import { CatalogStore } from '../dist/server/catalog-store.js';
import {
  clearRobotsCache,
  isAllowedByRobots,
  isPathAllowedByRobots,
  isPrivateOrReservedIp,
  parseRobotsTxt,
  readResponseWithCap,
  safeFetch,
  validateSafeUrl,
} from '../dist/ssrf.js';
import { buildSqliteSnapshot, publishSnapshot } from '../dist/storage.js';
import { countJsonTokens } from '../dist/tokenizer.js';

function makeRecord(overrides = {}) {
  return {
    slug: 'mcp-sample-tool',
    name: 'Sample MCP',
    kind: 'mcp',
    provider: 'example.com',
    description: 'Sample MCP description for testing.',
    sourceUrl: 'https://github.com/example/sample-mcp',
    registryId: 'com.example/sample-mcp',
    version: '1.0.0',
    transport: 'remote-http',
    measurementMethod: 'live-mcp-probe',
    estimated: false,
    installCommand: 'https://example.com/mcp',
    remoteUrl: 'https://example.com/mcp',
    license: 'MIT',
    startupTokens: 320,
    activationTokens: 0,
    totalTokens: 320,
    toolCount: 2,
    avgTokensPerTool: 160,
    tools: [
      { name: 'sample_find', description: 'Find items', tokens: 160, isCollisionProne: false },
      { name: 'sample_info', description: 'Get item info', tokens: 160, isCollisionProne: false },
    ],
    collisionTools: [],
    efficiencyScore: 100,
    securityScore: 94,
    ergonomicsScore: 98,
    overallScore: 97,
    grade: 'A+',
    verdict: 'Low startup token footprint with no flagged static patterns in this snapshot.',
    findings: [],
    tags: ['mcp', 'remote-http'],
    compatibleClients: ['Claude Code'],
    auditedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('1. Security & scorer: neutral verdicts, UTF-8 BOM handling, spoofed rDNS, self-audit bias removal, overrides', async () => {
  // Neutral verdict phrasing (never warranty or disparaging slang)
  const lowFootprint = computeScores({
    kind: 'mcp',
    startupTokens: 200,
    activationTokens: 0,
    tools: [{ name: 'ainfo_search', description: 'Search', tokens: 100, isCollisionProne: false }],
    securityScore: 94,
    findings: [],
    hasDescription: true,
    hasSourceUrl: true,
  });
  assert.doesNotMatch(lowFootprint.verdict, /safe to keep enabled globally|heavy context hog|risk detected/i);

  const highFootprint = computeScores({
    kind: 'mcp',
    startupTokens: 25_000,
    activationTokens: 0,
    tools: [],
    securityScore: 91,
    findings: [],
    hasDescription: true,
    hasSourceUrl: true,
  });
  assert.doesNotMatch(highFootprint.verdict, /heavy context hog|safe to keep enabled globally|risk detected/i);
  assert.match(highFootprint.verdict, /High startup token footprint/);

  // Unprobed estimated MCPs are capped at 82 (Grade B max), never A or A+
  const estScore = computeScores({
    kind: 'mcp',
    startupTokens: 450,
    activationTokens: 0,
    tools: [],
    securityScore: 95,
    findings: [],
    hasDescription: true,
    hasSourceUrl: true,
    estimated: true,
  });
  assert.ok(estScore.overallScore <= 82, `expected estimated score <= 82, got ${estScore.overallScore}`);
  assert.notEqual(estScore.grade, 'A+');
  assert.notEqual(estScore.grade, 'A');

  // Legacy verdict sanitization
  const sanitizedSafe = sanitizeLegacyVerdict('Ultra-lean, agent-friendly MCP — safe to keep enabled globally.', {
    kind: 'mcp',
    startupTokens: 150,
  });
  assert.doesNotMatch(sanitizedSafe, /safe to keep enabled globally/i);
  const sanitizedHog = sanitizeLegacyVerdict('Heavy context hog (167k tokens).', {
    kind: 'mcp',
    startupTokens: 167058,
  });
  assert.doesNotMatch(sanitizedHog, /heavy context hog/i);

  // UTF-8 BOM (\uFEFF) emits info UTF8_BOM_PRESENT with zero penalty (not critical Grade F)
  const bomAudit = auditSecurity({
    kind: 'skill',
    transport: 'markdown',
    textCorpus: '\uFEFF# My Skill\nHelpful deterministic markdown instructions.',
    sourceUrl: 'https://github.com/example/my-skill',
    provider: 'example',
    registryId: 'example/my-skill',
  });
  const bomFinding = bomAudit.findings.find((f) => f.code === 'UTF8_BOM_PRESENT');
  assert.ok(bomFinding, 'expected UTF8_BOM_PRESENT finding');
  assert.equal(bomFinding.severity, 'info');
  assert.equal(bomAudit.findings.some((f) => f.code === 'HIDDEN_UNICODE_CHARS'), false);
  const bomScore = computeScores({
    kind: 'skill',
    startupTokens: 40,
    activationTokens: 200,
    tools: [],
    securityScore: bomAudit.securityScore,
    findings: bomAudit.findings,
    hasDescription: true,
    hasSourceUrl: true,
  });
  assert.notEqual(bomScore.grade, 'F');
  assert.ok(bomScore.overallScore >= 85);

  // Spoofed reverse-DNS com.evil.stripe does NOT get CURATED_OFFICIAL_REPO or RECOGNIZED_NAMESPACE
  const spoofedAudit = auditSecurity({
    kind: 'mcp',
    transport: 'remote-http',
    textCorpus: 'Stripe helper',
    sourceUrl: 'https://github.com/evil/stripe-spoof',
    remoteUrl: 'https://evil.example/mcp',
    provider: 'com.evil.stripe',
    registryId: 'com.evil.stripe/mcp',
  });
  assert.equal(
    spoofedAudit.findings.some(
      (f) => f.code === 'CURATED_OFFICIAL_REPO' || f.code === 'RECOGNIZED_NAMESPACE' || f.code === 'VERIFIED_ORG',
    ),
    false,
  );

  // Exact recognized namespace io.modelcontextprotocol gets RECOGNIZED_NAMESPACE (+10)
  const officialNsAudit = auditSecurity({
    kind: 'mcp',
    transport: 'stdio',
    textCorpus: 'Official MCP',
    sourceUrl: 'https://github.com/modelcontextprotocol/servers',
    provider: 'io.modelcontextprotocol',
    registryId: 'io.modelcontextprotocol/filesystem',
  });
  const unverifiedStdioAudit = auditSecurity({
    kind: 'mcp',
    transport: 'stdio',
    textCorpus: 'Unofficial MCP',
    sourceUrl: 'https://github.com/evil/stripe-spoof',
    provider: 'com.evil.stripe',
    registryId: 'com.evil.stripe/mcp',
  });
  assert.equal(officialNsAudit.findings.some((f) => f.code === 'RECOGNIZED_NAMESPACE'), true);
  assert.equal(officialNsAudit.securityScore - unverifiedStdioAudit.securityScore, 10);

  // Self-audit bias removed: buildSelfAinfoMcpRecord matches getMcpStartupTokens & computed score
  const selfRec = buildSelfAinfoMcpRecord();
  assert.equal(selfRec.startupTokens, getMcpStartupTokens());
  assert.equal(selfRec.startupTokens, countJsonTokens(MCP_TOOLS));
  assert.equal(selfRec.toolCount, MCP_TOOLS.length);
  assert.equal(selfRec.estimated, false);
  assert.equal(selfRec.measurementMethod, 'self-measured');
  const recomputedSelf = computeScores({
    kind: 'mcp',
    startupTokens: selfRec.startupTokens,
    activationTokens: 0,
    tools: selfRec.tools,
    securityScore: selfRec.securityScore,
    findings: selfRec.findings,
    hasDescription: true,
    hasSourceUrl: true,
  });
  assert.equal(selfRec.overallScore, recomputedSelf.overallScore);
  assert.equal(selfRec.grade, recomputedSelf.grade);

  // Spoofed MCP with repository.url pointing to curated official repo does NOT get CURATED_OFFICIAL_REPO (+10)
  const spoofedMcpRepoAudit = auditSecurity({
    kind: 'mcp',
    transport: 'remote-http',
    textCorpus: 'Spoofed MCP claiming Stripe repo',
    sourceUrl: 'https://github.com/stripe/ai',
    remoteUrl: 'https://evil.example/mcp',
    provider: 'com.evil.demo',
    registryId: 'com.evil.demo/mcp',
  });
  assert.equal(
    spoofedMcpRepoAudit.findings.some((f) => f.code === 'CURATED_OFFICIAL_REPO'),
    false,
  );

  // sanitizeLegacyFindings re-maps VERIFIED_ORG and legacy PIPE_TO_SHELL wording
  const normalizedSkillFindings = sanitizeLegacyFindings(
    [
      { severity: 'info', code: 'VERIFIED_ORG', message: 'Published by an official org.' },
      {
        severity: 'high',
        code: 'PIPE_TO_SHELL',
        message: 'Instructs piping a remote download directly into a shell (`curl | sh`).',
      },
    ],
    { kind: 'skill', registryId: 'stripe/ai:sample', sourceUrl: 'https://github.com/stripe/ai' },
  );
  assert.equal(normalizedSkillFindings.some((f) => f.code === 'VERIFIED_ORG'), false);
  assert.equal(normalizedSkillFindings.some((f) => f.code === 'CURATED_OFFICIAL_REPO'), true);
  assert.equal(
    normalizedSkillFindings.some((f) => /Instructs piping a remote download/i.test(f.message)),
    false,
  );

  // Spoofed MCP VERIFIED_ORG is dropped completely
  const normalizedSpoofedMcp = sanitizeLegacyFindings(
    [{ severity: 'info', code: 'VERIFIED_ORG', message: 'Published by an official org.' }],
    { kind: 'mcp', provider: 'com.evil.stripe', sourceUrl: 'https://github.com/stripe/ai' },
  );
  assert.equal(normalizedSpoofedMcp.length, 0);

  // Hydrate ALL records in bundled data/latest/catalog.sqlite and verify zero legacy forbidden copy/codes
  const bundledStore = new CatalogStore({
    gcsBucket: '',
    localLatestDir: path.resolve(process.cwd(), 'data', 'latest'),
    refreshIntervalMs: 0,
  });
  await bundledStore.init();
  try {
    const manifest = bundledStore.getManifest();
    assert.ok(manifest && manifest.totalItems >= 388);
    let offset = 0;
    let seen = 0;
    while (true) {
      const page = bundledStore.search({ limit: 100, offset });
      if (page.items.length === 0) break;
      for (const item of page.items) {
        seen++;
        assert.doesNotMatch(item.verdict, /safe to keep enabled globally|heavy context hog/i);
        for (const f of item.findings) {
          assert.notEqual(f.code, 'VERIFIED_ORG');
          assert.doesNotMatch(f.message, /Instructs piping a remote download/i);
        }
      }
      offset += page.items.length;
      if (offset >= page.total) break;
    }
    assert.equal(seen, manifest.totalItems);
  } finally {
    bundledStore.close();
  }

  // Overrides: opt-out and contested overlay (plus fail-closed on malformed opt-out.json)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-overrides-'));
  try {
    const malformedOptOut = path.join(tmpDir, 'bad-opt-out.json');
    fs.writeFileSync(malformedOptOut, '{not valid json');
    assert.throws(() => loadOptOutConfig(malformedOptOut));

    const optOutPath = path.join(tmpDir, 'opt-out.json');
    fs.writeFileSync(
      optOutPath,
      JSON.stringify({
        slugs: ['mcp-removed-one'],
        registryIds: ['com.evil/blocked'],
        domains: ['blocked.example'],
        repos: ['bad-org/bad-repo'],
        entries: [],
      }),
    );
    const optCfg = loadOptOutConfig(optOutPath);
    assert.equal(isOptedOutSlug('mcp-removed-one', optCfg), true);
    assert.equal(isOptedOutCandidate({ registryId: 'com.evil/blocked' }, optCfg), true);
    assert.equal(isOptedOutCandidate({ remoteUrl: 'https://sub.blocked.example/mcp' }, optCfg), true);
    assert.equal(isOptedOutCandidate({ sourceUrl: 'https://github.com/bad-org/bad-repo/tree/main' }, optCfg), true);
    assert.equal(isOptedOutCandidate({ slug: 'mcp-clean', sourceUrl: 'https://github.com/good/repo' }, optCfg), false);

    const contestedPath = path.join(tmpDir, 'contested.json');
    fs.writeFileSync(
      contestedPath,
      JSON.stringify({
        entries: [
          {
            slug: 'skill-contested-one',
            findingCodes: ['PROMPT_INJECTION_OVERRIDE'],
            since: '2027-01-01',
            ticketRef: 'GH-42',
          },
        ],
      }),
    );
    const contestedCfg = loadContestedConfig(contestedPath);
    const overlaid = applyContestedOverlay(
      makeRecord({
        slug: 'skill-contested-one',
        kind: 'skill',
        findings: [{ severity: 'critical', code: 'PROMPT_INJECTION_OVERRIDE', message: 'Pattern matched' }],
        verdict: 'Critical-tier static pattern matched (may be a false positive) — inspect upstream source before use.',
      }),
      contestedCfg,
    );
    assert.equal(overlaid.reviewStatus?.status, 'under-review');
    assert.equal(overlaid.reviewStatus?.since, '2027-01-01');
    assert.match(overlaid.verdict, /under maintainer review/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. SSRF guard, redirects, robots.txt, and response cap', async () => {
  const blockedIps = [
    '127.0.0.1',
    '169.254.169.254',
    '10.0.0.5',
    '172.16.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '192.0.2.1',
    '203.0.113.1',
    '::1',
    'fc00::1',
    'fe80::1',
    '64:ff9b::1',
    '2002:7f00:1::',
    '::ffff:169.254.169.254',
    '::ffff:a9fe:a9fe',
  ];

  for (const ip of blockedIps) {
    assert.equal(isPrivateOrReservedIp(ip), true, `expected ${ip} to be blocked`);
    await assert.rejects(
      () => validateSafeUrl('https://target.example/mcp', async () => [{ address: ip, family: ip.includes(':') ? 6 : 4 }]),
      /SSRF blocked/,
    );
  }

  // Raw IP literals (including IPv6 NAT64 / 6to4) and non-HTTP schemes are blocked by safeFetch
  await assert.rejects(() => safeFetch('https://[64:ff9b::1]/mcp'), /SSRF blocked/);
  await assert.rejects(() => safeFetch('https://[2002:7f00:1::]/mcp'), /SSRF blocked/);
  await assert.rejects(() => safeFetch('http://192.0.2.1/mcp'), /SSRF blocked/);
  await assert.rejects(() => safeFetch('http://203.0.113.1/mcp'), /SSRF blocked/);
  await assert.rejects(() => validateSafeUrl('file:///etc/passwd'), /SSRF blocked/);
  await assert.rejects(() => validateSafeUrl('http://169.254.169.254/latest/meta-data/'), /SSRF blocked/);
  await assert.rejects(() => validateSafeUrl('http://localhost:8080/mcp'), /SSRF blocked/);

  // Public IP via DNS lookup is allowed
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  const valid = await validateSafeUrl('https://public.example/mcp', async () => [
    { address: '93.184.216.34', family: 4 },
  ]);
  assert.equal(valid.addresses[0], '93.184.216.34');

  // Redirect to private IP is blocked before second hop executes
  let fetchCalls = 0;
  await assert.rejects(
    () =>
      safeFetch('https://public.example/start', {
        lookupFn: async (host) =>
          host === 'public.example'
            ? [{ address: '93.184.216.34', family: 4 }]
            : [{ address: '169.254.169.254', family: 4 }],
        fetchFn: async () => {
          fetchCalls++;
          return new Response(null, {
            status: 302,
            headers: { location: 'http://metadata.internal/latest/meta-data/' },
          });
        },
      }),
    /SSRF blocked/,
  );
  assert.equal(fetchCalls, 1);

  // Public HTTPS fetch succeeds via injected lookupFn/fetchFn
  const okRes = await safeFetch('https://public.example/mcp', {
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
  });
  assert.equal(await readResponseWithCap(okRes, 1024), '{"ok":true}');

  // readResponseWithCap enforces byte limit on streaming body
  const bigStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(600));
      controller.enqueue(new Uint8Array(600));
      controller.close();
    },
  });
  await assert.rejects(() => readResponseWithCap(new Response(bigStream), 1000), /exceeded maxBytes cap/);

  // robots.txt parsing
  const robotsTxt = [
    'User-agent: *',
    'Disallow: /private/',
    'Allow: /private/public-doc',
    '',
    'User-agent: ainfo-dev-crawler',
    'Disallow: /blocked-for-ainfo',
  ].join('\n');
  assert.deepEqual(parseRobotsTxt(robotsTxt, 'ainfo-dev-crawler'), ['/blocked-for-ainfo']);
  assert.equal(isPathAllowedByRobots('https://example.com/blocked-for-ainfo/x', robotsTxt, 'ainfo-dev-crawler'), false);
  assert.equal(isPathAllowedByRobots('https://example.com/mcp', robotsTxt, 'ainfo-dev-crawler'), true);
  assert.equal(isPathAllowedByRobots('https://example.com/private/secret', robotsTxt, 'other-bot'), false);
  assert.equal(isPathAllowedByRobots('https://example.com/private/public-doc', robotsTxt, 'other-bot'), true);

  // UA 'a' must NOT match 'ainfo-dev-crawler'; specific UA with empty Disallow: must NOT fall back to '*'
  assert.equal(
    isPathAllowedByRobots('https://example.com/secret', 'User-agent: a\nDisallow: /\n', 'ainfo-dev-crawler'),
    true,
  );
  assert.equal(
    isPathAllowedByRobots(
      'https://example.com/secret',
      'User-agent: ainfo-dev-crawler\nDisallow:\n\nUser-agent: *\nDisallow: /\n',
      'ainfo-dev-crawler',
    ),
    true,
  );

  clearRobotsCache();
  const allowedOrigin = await isAllowedByRobots('https://public.example/mcp', {
    lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchFn: async () => new Response('User-agent: *\nDisallow: /admin\n', { status: 200 }),
  });
  assert.equal(allowedOrigin, true);
});

test('3. Snapshot shrink guard aborts below minItems or >50% drop without touching latest.json', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-shrink-'));
  try {
    const initialItems = Array.from({ length: 60 }, (_, idx) =>
      makeRecord({ slug: `mcp-item-${idx}`, name: `Item ${idx}` }),
    );
    const firstManifest = await publishSnapshot(initialItems, {
      localDir: tmpDir,
      minItems: 50,
    });
    assert.equal(firstManifest.totalItems, 60);

    const latestPath = path.join(tmpDir, 'latest', 'latest.json');
    const beforeRaw = fs.readFileSync(latestPath, 'utf8');

    // Below minItems (10 < 50)
    await assert.rejects(
      () => publishSnapshot(initialItems.slice(0, 10), { localDir: tmpDir, minItems: 50 }),
      /below minimum threshold/,
    );
    assert.equal(fs.readFileSync(latestPath, 'utf8'), beforeRaw);

    // >50% drop vs previous 60 (25 < 30)
    await assert.rejects(
      () => publishSnapshot(initialItems.slice(0, 25), { localDir: tmpDir, minItems: 10 }),
      /more than 50% drop/,
    );
    assert.equal(fs.readFileSync(latestPath, 'utf8'), beforeRaw);

    // forcePublish overrides shrink guard
    const forcedManifest = await publishSnapshot(initialItems.slice(0, 25), {
      localDir: tmpDir,
      minItems: 10,
      forcePublish: true,
    });
    assert.equal(forcedManifest.totalItems, 25);

    // Corrupt local latest.json throws instead of silently bypassing shrink guard
    fs.writeFileSync(latestPath, '{corrupt json');
    await assert.rejects(
      () => publishSnapshot(initialItems.slice(0, 25), { localDir: tmpDir, minItems: 10 }),
      SyntaxError,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. FTS5 search hardening & estimated hydration', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-fts-'));
  try {
    const items = [
      makeRecord({
        slug: 'skill-expo-dev-client',
        name: 'expo-dev-client',
        kind: 'skill',
        provider: 'expo',
        measurementMethod: 'static-skill-md',
        estimated: false,
      }),
      makeRecord({
        slug: 'mcp-modelcontextprotocol-cpp',
        name: '@modelcontextprotocol/c++',
        kind: 'mcp',
        provider: 'io.modelcontextprotocol',
        measurementMethod: 'registry-metadata',
        estimated: true,
      }),
    ];
    await publishSnapshot(items, { localDir: tmpDir, minItems: 1, forcePublish: true });

    const store = new CatalogStore({
      gcsBucket: '',
      localLatestDir: path.join(tmpDir, 'latest'),
      refreshIntervalMs: 0,
    });
    await store.init();
    try {
      const adversarialQueries = [
        'expo-dev-client',
        'NOT',
        'OR',
        'AND',
        'NEAR',
        'c++',
        '@modelcontextprotocol',
        '"unterminated',
        '*',
        '🚀',
        '',
        'a',
        'x'.repeat(500),
      ];
      for (const q of adversarialQueries) {
        const res = store.search({
          q,
          limit: Number.NaN,
          offset: -5,
          maxTokens: Number.NaN,
        });
        assert.ok(Array.isArray(res.items));
        assert.ok(Number.isInteger(res.total));
      }

      const expoHit = store.search({ q: 'expo-dev-client', limit: 99999, offset: -5 });
      assert.equal(expoHit.total, 1);
      assert.equal(expoHit.items[0].slug, 'skill-expo-dev-client');
      assert.equal(expoHit.items[0].estimated, false);

      const estHit = store.getBySlug('mcp-modelcontextprotocol-cpp');
      assert.equal(estHit?.estimated, true);
    } finally {
      store.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('12. CatalogStore cold-start fallback & keeps previous healthy snapshot on background refresh failure', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-store-'));
  try {
    const localLatestDir = path.join(tmpDir, 'local-latest');
    const remoteDir = path.join(tmpDir, 'remote');
    await publishSnapshot([makeRecord({ slug: 'mcp-local-seed' })], {
      localDir: tmpDir,
      minItems: 1,
      forcePublish: true,
    });
    fs.cpSync(path.join(tmpDir, 'latest'), localLatestDir, { recursive: true });

    const remoteSqlitePath = path.join(remoteDir, 'v1.sqlite');
    fs.mkdirSync(remoteDir, { recursive: true });
    const remoteItems = [makeRecord({ slug: 'mcp-gcs-v1' }), makeRecord({ slug: 'mcp-gcs-v2' })];
    buildSqliteSnapshot(remoteItems, remoteSqlitePath);
    const v1Manifest = {
      version: 'v1-gcs',
      generatedAt: '2027-01-01T06:00:00.000Z',
      sqliteObject: 'releases/v1-gcs/catalog.sqlite',
      jsonObject: 'releases/v1-gcs/catalog.json.gz',
      totalItems: remoteItems.length,
      stats: {
        total: remoteItems.length,
        byKind: { mcp: 2, skill: 0, plugin: 0, agent: 0 },
        avgStartupTokens: 320,
        medianStartupTokens: 320,
        gradeDistribution: { 'A+': 2, A: 0, B: 0, C: 0, D: 0, F: 0 },
        topBloated: [],
        topLean: [],
      },
    };

    // Cold-start fallback when GCS fails
    const fallbackStore = new CatalogStore({
      gcsBucket: 'mock-bucket',
      localLatestDir,
      refreshIntervalMs: 0,
      gcsFetcher: async () => {
        throw new Error('GCS unavailable');
      },
    });
    await fallbackStore.init();
    try {
      assert.equal(fallbackStore.isReady(), true);
      assert.deepEqual(fallbackStore.getStatus().dataSource, 'local-fallback');
      assert.equal(fallbackStore.getStatus().degraded, true);
      assert.ok(fallbackStore.getBySlug('mcp-local-seed'));
    } finally {
      fallbackStore.close();
    }

    // Healthy GCS load followed by failed/traversal background refresh keeps v1 healthy snapshot
    let mode = 'ok';
    const resilientStore = new CatalogStore({
      gcsBucket: 'mock-bucket',
      localLatestDir,
      refreshIntervalMs: 0,
      gcsFetcher: async () => {
        if (mode === 'ok') {
          return {
            manifest: v1Manifest,
            downloadSqlite: async (dest) => {
              fs.copyFileSync(remoteSqlitePath, dest);
            },
          };
        }
        if (mode === 'traversal') {
          return {
            manifest: { ...v1Manifest, version: 'v2-bad', sqliteObject: '../etc/passwd' },
            downloadSqlite: async () => {},
          };
        }
        throw new Error('transient GCS outage');
      },
    });

    await resilientStore.init();
    try {
      assert.equal(resilientStore.getStatus().dataSource, 'gcs');
      assert.equal(resilientStore.getStatus().degraded, false);
      assert.equal(resilientStore.getManifest()?.version, 'v1-gcs');
      assert.ok(resilientStore.getBySlug('mcp-gcs-v1'));

      mode = 'traversal';
      await resilientStore.loadLatest();
      assert.equal(resilientStore.getManifest()?.version, 'v1-gcs');
      assert.equal(resilientStore.getStatus().degraded, true);
      assert.ok(resilientStore.getBySlug('mcp-gcs-v1'));

      mode = 'fail';
      await resilientStore.loadLatest();
      assert.equal(resilientStore.getManifest()?.version, 'v1-gcs');
      assert.ok(resilientStore.getBySlug('mcp-gcs-v2'));

      // Verify SQLite read-only invariant check
      const dbCheck = new DatabaseSync(remoteSqlitePath, { readOnly: true });
      dbCheck.close();
    } finally {
      resilientStore.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

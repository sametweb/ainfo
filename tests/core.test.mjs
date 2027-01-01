import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import vm from 'node:vm';

import {
  createAuditSanitizer,
  extractFromArgs,
  extractGitHubRepo,
  hasForbiddenAuditKeys,
  isPrivateOrLocalHostname,
  looksSecret,
  normalizePackageId,
  parseAndSanitizeConfig,
  sanitizePublicUrl,
  sanitizeServerDescriptor,
  shannonEntropy,
  stripJsonCommentsAndTrailingCommas,
} from '../dist/audit-sanitizer.js';
import {
  computeImprovementChecklist,
  getProviderMatchReason,
  shouldShowRelatedLeaner,
} from '../dist/recommendations.js';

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

test('13. Audit sanitizer: standalone vm execution, config formats, secret/PII/host/path/args stripping, version pins & caps', () => {
  // 1) Standalone execution inside vm.runInNewContext with zero outer globals
  const vmSanitizer = vm.runInNewContext(`(${createAuditSanitizer.toString()})()`, {});
  assert.equal(typeof vmSanitizer.parseAndSanitizeConfig, 'function');
  assert.equal(typeof vmSanitizer.hasForbiddenAuditKeys, 'function');
  assert.equal(typeof vmSanitizer.sanitizeServerDescriptor, 'function');

  // Helper to verify exported wrappers and standalone vmApi agree
  for (const api of [
    vmSanitizer,
    {
      stripJsonCommentsAndTrailingCommas,
      shannonEntropy,
      looksSecret,
      isPrivateOrLocalHostname,
      sanitizePublicUrl,
      extractGitHubRepo,
      normalizePackageId,
      extractFromArgs,
      parseAndSanitizeConfig,
      hasForbiddenAuditKeys,
      sanitizeServerDescriptor,
    },
  ]) {
    assert.ok(api.shannonEntropy('aB3$xY9!kL2@mN7#pQ4^rT8&wZ1*') >= 3.5);
    assert.equal(api.isPrivateOrLocalHostname('example.com'), false);
  }

  // 2) All supported input formats
  // 2a) Claude .mcp.json
  const claudeCfg = JSON.stringify({
    mcpServers: {
      cloudflare: {
        command: 'npx',
        args: ['-y', '@cloudflare/mcp-server-cloudflare'],
        env: { CLOUDFLARE_API_TOKEN: 'SENTINEL_CLAUDE_ENV_TOKEN' },
      },
      remoteApi: {
        type: 'http',
        url: 'https://api.example.com/mcp?secret=SENTINEL_CLAUDE_QUERY#SENTINEL_HASH',
        headers: { Authorization: 'Bearer SENTINEL_CLAUDE_BEARER' },
      },
    },
  });
  const claudeRes = parseAndSanitizeConfig(claudeCfg);
  assert.equal(claudeRes.error, null);
  assert.equal(claudeRes.entries.length, 2);
  assert.equal(claudeRes.entries[0].packageId, '@cloudflare/mcp-server-cloudflare');
  assert.equal(claudeRes.entries[1].urlOriginPath, 'https://api.example.com/mcp');
  const claudeJson = JSON.stringify(claudeRes.entries);
  assert.equal(claudeJson.includes('SENTINEL_CLAUDE_'), false);

  // 2b) Cursor mcp.json with // line comments (including https:// inside string!), /* */ block comments & trailing commas
  const cursorJsonc = [
    '{',
    '  // Cursor config comment',
    '  "mcpServers": {',
    '    /* block comment',
    '       spanning lines */',
    '    "cursor-docs": {',
    '      "url": "https://docs.example.org/mcp", // inline comment',
    '      "headers": { "X-Api-Key": "SENTINEL_CURSOR_KEY" },',
    '    },',
    '  },',
    '}',
  ].join('\n');
  const cursorRes = parseAndSanitizeConfig(cursorJsonc);
  assert.equal(cursorRes.error, null);
  assert.equal(cursorRes.entries.length, 1);
  assert.equal(cursorRes.entries[0].urlOriginPath, 'https://docs.example.org/mcp');
  assert.equal(JSON.stringify(cursorRes).includes('SENTINEL_CURSOR_KEY'), false);
  const strippedJsonc = stripJsonCommentsAndTrailingCommas(cursorJsonc);
  assert.doesNotThrow(() => JSON.parse(strippedJsonc));

  // 2c) Antigravity / Windsurf mcp_config.json (serverUrl / httpUrl)
  const windsurfRes = parseAndSanitizeConfig(
    JSON.stringify({
      mcpServers: {
        agServer: { serverUrl: 'https://ag.example.com/sse?token=SENTINEL_AG_TOK' },
        wsServer: { httpUrl: 'https://ws.example.com/mcp' },
      },
    }),
  );
  assert.equal(windsurfRes.error, null);
  assert.equal(windsurfRes.entries[0].urlOriginPath, 'https://ag.example.com/sse');
  assert.equal(windsurfRes.entries[1].urlOriginPath, 'https://ws.example.com/mcp');
  assert.equal(JSON.stringify(windsurfRes).includes('SENTINEL_AG_TOK'), false);

  // 2d) VS Code / GitHub Copilot mcp.json (`servers` + `inputs`)
  const vscodeRes = parseAndSanitizeConfig(
    JSON.stringify({
      inputs: [{ id: 'api-key', type: 'promptString', password: true }],
      servers: {
        copilotRemote: {
          type: 'http',
          url: 'https://copilot.example.com/mcp',
          headers: { Authorization: 'Bearer ${input:api-key}' },
        },
        copilotLocal: {
          command: 'uvx',
          args: ['mcp-server-git'],
          envFile: '/Users/jane/SENTINEL_VSCODE/.env',
        },
      },
    }),
  );
  assert.equal(vscodeRes.error, null);
  assert.equal(vscodeRes.entries.length, 2);
  assert.equal(vscodeRes.entries[0].urlOriginPath, 'https://copilot.example.com/mcp');
  assert.equal(vscodeRes.entries[1].packageId, 'mcp-server-git');
  assert.equal(JSON.stringify(vscodeRes).includes('SENTINEL_VSCODE'), false);

  // 2e) Bare single-server object & JSON array of plain strings
  const bareRes = parseAndSanitizeConfig(
    JSON.stringify({ command: 'npx', args: ['-y', '@example/bare-mcp'] }),
  );
  assert.equal(bareRes.error, null);
  assert.equal(bareRes.entries.length, 1);
  assert.equal(bareRes.entries[0].packageId, '@example/bare-mcp');

  const arrayRes = parseAndSanitizeConfig(
    JSON.stringify(['mcp-ainfo-dev', 'https://github.com/acme/tools', '@scope/arr-pkg']),
  );
  assert.equal(arrayRes.error, null);
  assert.equal(arrayRes.entries.length, 3);
  assert.equal(arrayRes.entries[0].slug, 'mcp-ainfo-dev');
  assert.equal(arrayRes.entries[1].repo, 'acme/tools');
  assert.equal(arrayRes.entries[2].packageId, '@scope/arr-pkg');

  // 2f) Plain newline/comma lists
  const listRes = parseAndSanitizeConfig(
    [
      'https://ainfo.dev/item/mcp-sample-tool, https://github.com/ExampleOrg/example-repo',
      '@scope/pkg',
      'pkg==1.4.0',
      'ghcr.io/org/image:latest',
    ].join('\n'),
  );
  assert.equal(listRes.error, null);
  assert.equal(listRes.entries.length, 5);
  assert.equal(listRes.entries[0].slug, 'mcp-sample-tool');
  assert.equal(listRes.entries[1].repo, 'exampleorg/example-repo');
  assert.equal(listRes.entries[2].packageId, '@scope/pkg');
  assert.equal(listRes.entries[3].packageId, 'pkg');
  assert.equal(listRes.entries[4].packageId, 'ghcr.io/org/image');

  // 2g) .env paste rejection
  const envSentinel = 'sk-proj-SENTINEL_ENV_PASTE_999999';
  const envRes = parseAndSanitizeConfig(`OPENAI_API_KEY=${envSentinel}\nDATABASE_URL=postgres://u:p@h/db`);
  assert.ok(envRes.error);
  assert.equal(envRes.entries.length, 0);
  assert.equal(envRes.error.includes(envSentinel), false);

  // 3) Private/local hosts, OS paths, URL creds, CLI secret flags, known prefixes, hex >= 32, high-entropy >= 24, masked server key
  const privateHosts = [
    'localhost',
    '127.0.0.1',
    '10.0.0.5',
    '172.16.0.1',
    '192.168.1.10',
    '100.64.0.1',
    '169.254.1.1',
    'mcp.corp',
    'internal.local',
    'svc.ts.net',
    'intranet',
    '[::1]',
    '[fd00::1]',
    '::ffff:192.168.1.1',
  ];
  for (const host of privateHosts) {
    assert.equal(isPrivateOrLocalHostname(host), true, `expected ${host} to be private/local`);
    const urlHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
    const urlRes = sanitizePublicUrl(`http://${urlHost}/mcp?token=SENTINEL_HOST_TOK`);
    assert.equal(urlRes.privateOffline, true, `expected ${host} offline`);
    assert.equal(urlRes.urlOriginPath, null);
  }

  const secretSentinels = [
    'SENTINEL_ENV_VAL',
    'SENTINEL_HDR_VAL',
    'SENTINEL_BEARER_VAL',
    'user_sentinel',
    'pass_sentinel',
    'abc_sentinel',
    'frag_sentinel',
    '/Users/jane/secret-proj',
    '/home/bob/work/mcp',
    'C:\\Users\\jane\\mcp.exe',
    '\\\\srv\\share\\mcp',
    '~/secret/mcp.js',
    'file:///etc/passwd',
    'foo_tok_sentinel',
    'sk-test-12345678901234567890',
    's3_sentinel',
    'x_bearer_sentinel',
    'postgres://u_sent:p_sent@db.internal/app',
    'sk-proj-1234567890abcdefghijklmnop',
    'ghp_1234567890abcdefghijklmnop',
    'github_pat_1234567890_abcdefghijklmnop',
    'xoxb-1234567890-1234567890-abcdefgh',
    'AIzaSyDummyToken1234567890abcdef',
    'AKIAIOSFODNN7EXAMPLE',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig',
    '-----BEGIN PRIVATE KEY-----',
    'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    'K9mP2xQ7vL4nR8wZ3jT6yB1cF5hN9dS2',
  ];

  for (const s of [
    'sk-proj-1234567890abcdefghijklmnop',
    'ghp_1234567890abcdefghijklmnop',
    'github_pat_1234567890_abcdefghijklmnop',
    'xoxb-1234567890-1234567890-abcdefgh',
    'AIzaSyDummyToken1234567890abcdef',
    'AKIAIOSFODNN7EXAMPLE',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig',
    '-----BEGIN PRIVATE KEY-----',
    'postgres://u_sent:p_sent@db.internal/app',
    'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    'K9mP2xQ7vL4nR8wZ3jT6yB1cF5hN9dS2',
  ]) {
    assert.equal(looksSecret(s), true, `expected looksSecret(${s}) to be true`);
  }

  const secretHeavyConfig = JSON.stringify({
    mcpServers: {
      'sk-proj-1234567890abcdefghijklmnop': {
        command: 'npx',
        args: [
          '-y',
          '@acme/public-mcp',
          '--token',
          'foo_tok_sentinel',
          '--api-key=sk-test-12345678901234567890',
          '-e',
          'SECRET=s3_sentinel',
          '-H',
          'Authorization: Bearer x_bearer_sentinel',
          '--dsn',
          'postgres://u_sent:p_sent@db.internal/app',
          '/Users/jane/secret-proj',
          '/home/bob/work/mcp',
          'C:\\Users\\jane\\mcp.exe',
          '\\\\srv\\share\\mcp',
          '~/secret/mcp.js',
          'file:///etc/passwd',
          'ghp_1234567890abcdefghijklmnop',
          'github_pat_1234567890_abcdefghijklmnop',
          'xoxb-1234567890-1234567890-abcdefgh',
          'AIzaSyDummyToken1234567890abcdef',
          'AKIAIOSFODNN7EXAMPLE',
          'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig',
          '-----BEGIN PRIVATE KEY-----',
          'a1b2c3d4e5f60718293a4b5c6d7e8f90',
          'K9mP2xQ7vL4nR8wZ3jT6yB1cF5hN9dS2',
        ],
        env: { SECRET: 'SENTINEL_ENV_VAL' },
        headers: { 'X-Custom': 'SENTINEL_HDR_VAL', Authorization: 'Bearer SENTINEL_BEARER_VAL' },
      },
      urlCreds: {
        url: 'https://user_sentinel:pass_sentinel@example.com/mcp?api_key=abc_sentinel#frag_sentinel',
      },
      localHost: {
        url: 'http://192.168.1.10:8080/mcp?k=abc_sentinel',
      },
    },
  });
  const heavyRes = parseAndSanitizeConfig(secretHeavyConfig);
  assert.equal(heavyRes.error, null);
  assert.equal(heavyRes.entries[0].name, 'server-1');
  assert.equal(heavyRes.entries[0].packageId, '@acme/public-mcp');
  assert.equal(heavyRes.entries[1].urlOriginPath, 'https://example.com/mcp');
  assert.equal(heavyRes.entries[2].offline, true);
  assert.equal(heavyRes.entries[2].urlOriginPath, undefined);
  const serializedOutbound = JSON.stringify(heavyRes.entries);
  for (const sentinel of secretSentinels) {
    assert.equal(
      serializedOutbound.includes(sentinel),
      false,
      `sentinel ${sentinel} leaked into outbound descriptor JSON`,
    );
  }

  // 4) Version-pin gotcha (03-ux-spec.md §6.2): normalize cleanly WITHOUT false entropy drops
  assert.equal(
    extractFromArgs('uvx', ['example-issues-mcp==1.4.0']).packageId,
    'example-issues-mcp',
  );
  assert.equal(
    extractFromArgs('uvx', ['my_long_package_name_v2[extra]>=1.2.3']).packageId,
    'my-long-package-name-v2',
  );
  assert.equal(
    extractFromArgs('npx', ['-y', '@example-pay/mcp-server@latest']).packageId,
    '@example-pay/mcp-server',
  );
  assert.equal(
    extractFromArgs('docker', [
      'run',
      '-i',
      '--rm',
      'ghcr.io/org/my-mcp:1.2.3@sha256:abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
    ]).packageId,
    'ghcr.io/org/my-mcp',
  );

  // 5) Caps, dedup, prototype safety, hasForbiddenAuditKeys, sanitizeServerDescriptor
  const oversizeRes = parseAndSanitizeConfig('a'.repeat(256 * 1024 + 1));
  assert.ok(oversizeRes.error);
  assert.equal(oversizeRes.entries.length, 0);

  const manyLines = Array.from({ length: 45 }, (_, i) => `mcp-pkg-${i}`).join('\n');
  const cappedRes = parseAndSanitizeConfig(manyLines);
  assert.equal(cappedRes.error, null);
  assert.equal(cappedRes.entries.length, 40);
  assert.equal(cappedRes.truncatedCount, 5);

  const dupRes = parseAndSanitizeConfig('mcp-dup-one\nmcp-dup-one\nhttps://ainfo.dev/item/mcp-dup-one');
  assert.equal(dupRes.entries.length, 1);
  assert.equal(dupRes.duplicateCount, 2);

  // Prototype keys skipped without polluting Object.prototype
  const protoJson =
    '{"mcpServers":{"__proto__":{"url":"https://evil.example/mcp"},"constructor":{"url":"https://evil2.example/mcp"},"prototype":{"url":"https://evil3.example/mcp"},"good":{"url":"https://good.example/mcp"}}}';
  const protoRes = parseAndSanitizeConfig(protoJson);
  assert.equal(protoRes.entries.length, 1);
  assert.equal(protoRes.entries[0].urlOriginPath, 'https://good.example/mcp');
  assert.equal(({}).polluted, undefined);

  // hasForbiddenAuditKeys recursive check (direct + nested + hyphenated/underscored)
  const forbiddenSampleKeys = [
    'mcpServers',
    'servers',
    'env',
    'headers',
    'args',
    'command',
    'url',
    'serverUrl',
    'httpUrl',
    'authorization',
    'token',
    'apiKey',
    'api_key',
    'api-key',
    'server_url',
    'server-url',
    'secret',
    'password',
  ];
  for (const fk of forbiddenSampleKeys) {
    assert.equal(hasForbiddenAuditKeys({ [fk]: 'val' }), true, `top-level ${fk}`);
    assert.equal(
      hasForbiddenAuditKeys({ entries: [{ id: 'e0', nested: { [fk]: 'val' } }] }),
      true,
      `nested ${fk}`,
    );
  }
  assert.equal(
    hasForbiddenAuditKeys({ entries: [{ id: 'e0', slug: 'mcp-safe', name: 'Safe' }], contextWindow: 200000 }),
    false,
  );

  // sanitizeServerDescriptor drops secrets/paths/private hosts without echoing dropped values
  const descRes = sanitizeServerDescriptor({
    id: 'e0',
    name: 'sk-proj-SECRET_NAME_SENTINEL_123456',
    slug: '/Users/jane/SECRET_PATH_SENTINEL',
    urlOriginPath: 'http://192.168.1.5/SECRET_HOST_SENTINEL',
    packageId: '@acme/clean-pkg',
    repo: 'acme/clean-repo',
  });
  assert.ok(descRes.entry);
  assert.equal(descRes.entry.packageId, '@acme/clean-pkg');
  assert.equal(descRes.entry.repo, 'acme/clean-repo');
  assert.equal(descRes.entry.name, undefined);
  assert.equal(descRes.entry.slug, undefined);
  assert.equal(descRes.entry.urlOriginPath, undefined);
  assert.ok(descRes.droppedFieldCount >= 3);
  const descJson = JSON.stringify(descRes);
  assert.equal(descJson.includes('SECRET_NAME_SENTINEL'), false);
  assert.equal(descJson.includes('SECRET_PATH_SENTINEL'), false);
  assert.equal(descJson.includes('SECRET_HOST_SENTINEL'), false);
});

test('14. computeImprovementChecklist(item): deterministic rules, caps, collisions, licenses, STDIO, under-review & optimal state', () => {
  // Helper asserting zero forbidden punctuation across all checklist strings
  function assertCleanChecklistPunctuation(checklist) {
    const texts = [checklist.capNotice || ''];
    for (const s of checklist.steps) {
      texts.push(s.title, s.detail, s.axisLabel, s.actionLabel || '');
    }
    for (const t of texts) {
      assert.doesNotMatch(t, /[—–·→]/, `forbidden punctuation in checklist text: ${t}`);
    }
  }

  // 1) Estimated MCP capped at 82 (Grade B)
  const estMcp = makeRecord({
    slug: 'mcp-est-82',
    estimated: true,
    measurementMethod: 'registry-metadata',
    startupTokens: 450,
    overallScore: 82,
    grade: 'B',
  });
  const estList1 = computeImprovementChecklist(estMcp);
  const estList2 = computeImprovementChecklist(estMcp);
  assert.deepEqual(estList1, estList2);
  assertCleanChecklistPunctuation(estList1);
  const measStep = estList1.steps.find((s) => s.category === 'measurement');
  assert.ok(measStep);
  assert.equal(measStep.cappedBy, 'estimated');
  assert.match(measStep.detail, /82.*does not lift.*45/i);
  assert.match(measStep.actionHref || '', /^\/dispute\?slug=mcp-est-82/);

  // 2) Estimated + uncontested critical (45 cap)
  const estCritMcp = makeRecord({
    slug: 'mcp-est-crit',
    estimated: true,
    measurementMethod: 'registry-metadata',
    overallScore: 45,
    grade: 'F',
    findings: [{ severity: 'critical', code: 'PROMPT_INJECTION_OVERRIDE', message: 'Matched' }],
  });
  const estCritList = computeImprovementChecklist(estCritMcp);
  assertCleanChecklistPunctuation(estCritList);
  assert.ok(estCritList.capNotice);
  assert.match(estCritList.capNotice, /Lifting the 82 Estimated cap does not lift any active 45 critical-finding cap/i);

  // 3) collisionTools: ['search', 'list'] -> +12 Ergonomics / +3 overall; 6 collisions -> cap +24 / +6
  const twoCollList = computeImprovementChecklist(
    makeRecord({ collisionTools: ['search', 'list'] }),
  );
  assertCleanChecklistPunctuation(twoCollList);
  const twoCollStep = twoCollList.steps.find((s) => s.id === 'prefix-collision-tools');
  assert.ok(twoCollStep);
  assert.match(twoCollStep.detail, /search, list/);
  assert.equal(twoCollStep.categoryDelta, 12);
  assert.equal(twoCollStep.estimatedOverallDelta, 3);

  const sixCollList = computeImprovementChecklist(
    makeRecord({ collisionTools: ['search', 'list', 'get', 'create', 'update', 'delete'] }),
  );
  const sixCollStep = sixCollList.steps.find((s) => s.id === 'prefix-collision-tools');
  assert.ok(sixCollStep);
  assert.equal(sixCollStep.categoryDelta, 24);
  assert.equal(sixCollStep.estimatedOverallDelta, 6);

  // 4) Skill activationTokens: 6100 -> Efficiency (+30 / +12) AND Ergonomics truncation (+20 / +5)
  const heavySkill = makeRecord({
    slug: 'skill-heavy-body',
    kind: 'skill',
    transport: 'markdown',
    measurementMethod: 'static-skill-md',
    startupTokens: 60,
    activationTokens: 6100,
    tools: [],
    toolCount: 0,
    overallScore: 76,
    grade: 'B',
  });
  const heavySkillList = computeImprovementChecklist(heavySkill);
  assertCleanChecklistPunctuation(heavySkillList);
  const effStep = heavySkillList.steps.find((s) => s.id === 'trim-skill-activation-body');
  const truncStep = heavySkillList.steps.find((s) => s.id === 'avoid-rule-truncation-cap');
  assert.ok(effStep && truncStep);
  assert.equal(effStep.categoryDelta, 30);
  assert.equal(effStep.estimatedOverallDelta, 12);
  assert.equal(truncStep.categoryDelta, 20);
  assert.equal(truncStep.estimatedOverallDelta, 5);

  // 5) Missing SPDX license (undefined and 'NOASSERTION')
  for (const lic of [undefined, 'NOASSERTION']) {
    const noLicList = computeImprovementChecklist(makeRecord({ license: lic }));
    assertCleanChecklistPunctuation(noLicList);
    const licStep = noLicList.steps.find((s) => s.id === 'declare-spdx-license');
    assert.ok(licStep, `expected license step for ${String(lic)}`);
    assert.equal(licStep.categoryDelta, 6);
    assert.equal(licStep.estimatedOverallDelta, 2.1);
    assert.match(licStep.detail, /No penalty is currently applied/i);
  }

  // 6) transport: 'stdio' -> info, categoryDelta 18, estimatedOverallDelta 6.3, trade-off framing
  const stdioList = computeImprovementChecklist(makeRecord({ transport: 'stdio' }));
  assertCleanChecklistPunctuation(stdioList);
  const stdioStep = stdioList.steps.find((s) => s.id === 'stdio-transport-tradeoff');
  assert.ok(stdioStep);
  assert.equal(stdioStep.status, 'info');
  assert.equal(stdioStep.categoryDelta, 18);
  assert.equal(stdioStep.estimatedOverallDelta, 6.3);
  assert.doesNotMatch(stdioStep.title + ' ' + stdioStep.detail, /STDIO is unsafe/i);

  // 7) Contested (under-review) PROMPT_INJECTION_OVERRIDE
  const contestedList = computeImprovementChecklist(
    makeRecord({
      kind: 'skill',
      transport: 'markdown',
      startupTokens: 64,
      activationTokens: 200,
      overallScore: 45,
      grade: 'F',
      findings: [{ severity: 'critical', code: 'PROMPT_INJECTION_OVERRIDE', message: 'Matched' }],
      reviewStatus: {
        status: 'under-review',
        since: '2027-01-01',
        findingCodes: ['PROMPT_INJECTION_OVERRIDE'],
      },
    }),
  );
  assertCleanChecklistPunctuation(contestedList);
  const revStep = contestedList.steps.find((s) => s.status === 'under-review');
  assert.ok(revStep);
  assert.equal(revStep.estimatedOverallDelta, 0);
  assert.match(revStep.detail, /under maintainer review/i);
  assert.doesNotMatch(revStep.title + ' ' + revStep.detail, /remove|delete/i);

  // 8) Already A+ lean entry with zero actionable deductions -> isOptimal === true
  const optimalList = computeImprovementChecklist(
    makeRecord({
      startupTokens: 200,
      overallScore: 98,
      grade: 'A+',
      collisionTools: [],
      findings: [],
      license: 'MIT',
      transport: 'remote-http',
    }),
  );
  assertCleanChecklistPunctuation(optimalList);
  assert.equal(optimalList.isOptimal, true);
});

test('15. Related lower-token entries, anti-spoofing, CatalogStore.matchConfigEntries & checkStack compatibility', async () => {
  // 1) shouldShowRelatedLeaner
  assert.equal(shouldShowRelatedLeaner(makeRecord({ startupTokens: 320, grade: 'A+', overallScore: 97 })), false);
  assert.equal(
    shouldShowRelatedLeaner(
      makeRecord({
        kind: 'skill',
        startupTokens: 64,
        activationTokens: 200,
        efficiencyScore: 100,
        securityScore: 55,
        ergonomicsScore: 100,
        overallScore: 45,
        grade: 'F',
        findings: [{ severity: 'critical', code: 'PROMPT_INJECTION_OVERRIDE', message: 'Matched' }],
        reviewStatus: {
          status: 'under-review',
          since: '2027-01-01',
          findingCodes: ['PROMPT_INJECTION_OVERRIDE'],
        },
      }),
    ),
    false,
  );
  assert.equal(shouldShowRelatedLeaner(makeRecord({ startupTokens: 1500, grade: 'B', overallScore: 84 })), true);
  assert.equal(shouldShowRelatedLeaner(makeRecord({ startupTokens: 400, estimated: true, grade: 'B', overallScore: 82 })), true);
  assert.equal(shouldShowRelatedLeaner(makeRecord({ startupTokens: 400, grade: 'C', overallScore: 70 })), true);

  // 2) getProviderMatchReason anti-spoofing
  assert.equal(
    getProviderMatchReason(
      { provider: 'com.cloudflare', sourceUrl: 'https://github.com/a/one' },
      { provider: 'cloudflare', sourceUrl: 'https://github.com/b/two' },
    ),
    'same-provider',
  );
  assert.equal(
    getProviderMatchReason(
      { provider: 'p1', sourceUrl: 'https://github.com/acme/tools' },
      { provider: 'p2', sourceUrl: 'https://github.com/acme/tools/tree/main' },
    ),
    'same-repo',
  );
  assert.equal(
    getProviderMatchReason(
      { provider: 'org-a', sourceUrl: 'https://github.com/modelcontextprotocol/registry' },
      { provider: 'org-b', sourceUrl: 'https://github.com/modelcontextprotocol/registry' },
    ),
    null,
  );
  assert.equal(
    getProviderMatchReason(
      { provider: 'com.evil.stripe', sourceUrl: 'https://github.com/evil/stripe' },
      { provider: 'stripe', sourceUrl: 'https://github.com/stripe/ai' },
    ),
    null,
  );
  assert.equal(
    getProviderMatchReason(
      { provider: 'io.github.randomuser', sourceUrl: 'https://github.com/randomuser/tool' },
      { provider: 'github', sourceUrl: 'https://github.com/github/github-mcp-server' },
    ),
    null,
  );

  // 3) CatalogStore.findRelatedLeaner & matchConfigEntries
  const origCwd = process.cwd();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-rec-cwd-'));
  const tmpSnapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-rec-snap-'));
  try {
    fs.mkdirSync(path.join(workDir, 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(workDir, 'config', 'opt-out.json'),
      JSON.stringify({
        slugs: ['skill-cf-opted-out-slug'],
        registryIds: ['dev.blocked/optout-widget'],
        domains: ['opted-domain.example'],
        repos: ['blocked-org/opted-repo'],
        entries: [],
      }),
    );
    fs.writeFileSync(
      path.join(workDir, 'config', 'contested.json'),
      JSON.stringify({
        entries: [
          {
            slug: 'skill-cf-under-review',
            findingCodes: ['PROMPT_INJECTION_OVERRIDE'],
            since: '2027-01-01',
          },
        ],
      }),
    );

    const targetHeavy = makeRecord({
      slug: 'mcp-cloudflare-heavy',
      name: 'Cloudflare Analytics Heavy MCP',
      provider: 'com.cloudflare',
      registryId: 'com.cloudflare/analytics-heavy',
      sourceUrl: 'https://github.com/cloudflare/analytics-mcp',
      remoteUrl: 'https://heavy.cloudflare.example/mcp',
      installCommand: 'npx -y @cloudflare/heavy-mcp',
      description: 'Cloudflare workers analytics and telemetry inspection server.',
      tags: ['cloudflare', 'workers', 'analytics'],
      startupTokens: 3200,
      overallScore: 68,
      grade: 'C',
      tools: [{ name: 'search', description: 'Search', tokens: 300, isCollisionProne: true }],
      toolCount: 1,
      collisionTools: ['search'],
    });

    const items = [
      targetHeavy,
      // Tier 1 valid
      makeRecord({
        slug: 'skill-cf-lean-tier1',
        name: 'Cloudflare Workers Skill',
        kind: 'skill',
        provider: 'cloudflare',
        registryId: 'cloudflare/skills:workers',
        sourceUrl: 'https://github.com/cloudflare/skills',
        remoteUrl: undefined,
        installCommand: 'npx skills add cloudflare/skills',
        startupTokens: 90,
        overallScore: 96,
        grade: 'A+',
        tools: [],
        toolCount: 0,
      }),
      // Tier 1 excluded: opted out by slug
      makeRecord({
        slug: 'skill-cf-opted-out-slug',
        kind: 'skill',
        provider: 'cloudflare',
        startupTokens: 50,
        overallScore: 99,
        grade: 'A+',
      }),
      // Tier 1 excluded: under-review
      makeRecord({
        slug: 'skill-cf-under-review',
        kind: 'skill',
        provider: 'cloudflare',
        startupTokens: 55,
        overallScore: 70,
        grade: 'C',
        findings: [{ severity: 'critical', code: 'PROMPT_INJECTION_OVERRIDE', message: 'Matched' }],
      }),
      // Tier 1 excluded: uncontested high finding
      makeRecord({
        slug: 'skill-cf-uncontested-high',
        kind: 'skill',
        provider: 'cloudflare',
        startupTokens: 60,
        overallScore: 75,
        grade: 'B',
        findings: [{ severity: 'high', code: 'PIPE_TO_SHELL', message: 'Matched' }],
      }),
      // Tier 1 excluded: startupTokens >= target (3500 >= 3200)
      makeRecord({
        slug: 'mcp-cf-heavier',
        provider: 'com.cloudflare',
        startupTokens: 3500,
        overallScore: 70,
        grade: 'C',
      }),
      // Tier 2 valid keyword matches (multiple to verify limit = 4)
      makeRecord({
        slug: 'mcp-kw-workers-1',
        name: 'Workers Telemetry Lite',
        provider: 'acme.dev',
        registryId: 'dev.acme/workers-lite',
        sourceUrl: 'https://github.com/acme/workers-lite',
        remoteUrl: 'https://lite.acme.example/mcp',
        installCommand: 'npx -y @acme/workers-lite@1.0.0',
        description: 'Cloudflare workers analytics lightweight telemetry tool.',
        tags: ['cloudflare', 'workers', 'analytics'],
        startupTokens: 300,
        overallScore: 94,
        grade: 'A+',
        tools: [{ name: 'search', description: 'Search', tokens: 150, isCollisionProne: true }],
        toolCount: 1,
      }),
      makeRecord({
        slug: 'mcp-pypi-pep503',
        name: 'PyPI PEP 503 MCP',
        provider: 'pypi.dev',
        registryId: 'dev.pypi/pep503',
        sourceUrl: 'https://github.com/pypi-org/pep503-mcp',
        remoteUrl: undefined,
        installCommand: 'uvx my_pkg_name==1.2.3',
        description: 'Python package test server.',
        startupTokens: 250,
        overallScore: 92,
        grade: 'A',
      }),
      makeRecord({
        slug: 'mcp-npm-pkg-only',
        name: 'NPM Package Only MCP',
        provider: 'npmorg.dev',
        registryId: 'dev.npmorg/only',
        sourceUrl: 'https://github.com/npmorg/only-mcp',
        remoteUrl: undefined,
        installCommand: 'npx -y @npmorg/only-mcp@latest',
        description: 'NPM package test server.',
        startupTokens: 260,
        overallScore: 91,
        grade: 'A',
      }),
      makeRecord({
        slug: 'mcp-oci-pkg-only',
        name: 'OCI Image Only MCP',
        provider: 'ocidev.dev',
        registryId: 'dev.ocidev/only',
        sourceUrl: 'https://github.com/ocidev/only-mcp',
        remoteUrl: undefined,
        installCommand: 'docker run -i --rm ghcr.io/ocidev/only-mcp:1.2.3',
        description: 'OCI image test server.',
        startupTokens: 270,
        overallScore: 91,
        grade: 'A',
      }),
      makeRecord({
        slug: 'mcp-kw-workers-2',
        name: 'Analytics Edge MCP',
        provider: 'other.dev',
        registryId: 'dev.other/analytics-edge',
        sourceUrl: 'https://github.com/other/analytics-edge',
        remoteUrl: 'https://edge.other.example/mcp',
        installCommand: 'docker run -i --rm ghcr.io/other/analytics-edge:1.0.0',
        description: 'Workers analytics helper for cloudflare logs.',
        tags: ['workers', 'analytics'],
        startupTokens: 450,
        overallScore: 90,
        grade: 'A',
      }),
      makeRecord({
        slug: 'mcp-kw-workers-3',
        name: 'Telemetry Streamer',
        provider: 'third.dev',
        sourceUrl: 'https://github.com/third/telemetry',
        description: 'Workers analytics telemetry query server.',
        tags: ['workers'],
        startupTokens: 500,
        overallScore: 88,
        grade: 'A',
      }),
      makeRecord({
        slug: 'mcp-kw-workers-4',
        name: 'Logs Inspector',
        provider: 'fourth.dev',
        sourceUrl: 'https://github.com/fourth/logs',
        description: 'Cloudflare analytics metrics server.',
        tags: ['analytics'],
        startupTokens: 600,
        overallScore: 86,
        grade: 'A',
      }),
      // Tier 2 excluded: gradeRank <= item (grade 'C' <= 'C')
      makeRecord({
        slug: 'mcp-kw-same-grade-c',
        name: 'Workers Same Grade C',
        provider: 'fifth.dev',
        sourceUrl: 'https://github.com/fifth/same-c',
        description: 'Cloudflare workers analytics server.',
        tags: ['cloudflare', 'workers', 'analytics'],
        startupTokens: 200,
        overallScore: 69,
        grade: 'C',
      }),
      // Opted-out entries for matchConfigEntries neutrality check (by repo, registryId, domain)
      makeRecord({
        slug: 'mcp-opted-by-repo',
        sourceUrl: 'https://github.com/blocked-org/opted-repo',
      }),
      makeRecord({
        slug: 'mcp-opted-by-regid',
        registryId: 'dev.blocked/optout-widget',
      }),
      makeRecord({
        slug: 'mcp-opted-by-domain',
        remoteUrl: 'https://sub.opted-domain.example/mcp',
      }),
      // Hub URL entries: must NOT falsely match registry hub URLs
      makeRecord({
        slug: 'mcp-hub-url-entry',
        name: 'Hub Entry',
        sourceUrl: 'https://github.com/modelcontextprotocol/registry',
        remoteUrl: 'https://registry.modelcontextprotocol.io/v0.1/servers/x',
      }),
    ];

    await publishSnapshot(items, { localDir: tmpSnapDir, minItems: 1, forcePublish: true });
    process.chdir(workDir);

    const store = new CatalogStore({
      gcsBucket: '',
      localLatestDir: path.join(tmpSnapDir, 'latest'),
      refreshIntervalMs: 0,
    });
    await store.init();
    try {
      // findRelatedLeaner checks
      const related = store.findRelatedLeaner(targetHeavy, 4);
      assert.equal(related.length, 4);
      assert.equal(related[0].slug, 'skill-cf-lean-tier1');
      assert.equal(related[0].matchReason, 'same-provider');
      for (let i = 1; i < related.length; i++) {
        assert.equal(related[i].matchReason, 'keyword');
      }
      const relatedSlugs = new Set(related.map((r) => r.slug));
      assert.equal(relatedSlugs.has('mcp-cloudflare-heavy'), false);
      assert.equal(relatedSlugs.has('skill-cf-opted-out-slug'), false);
      assert.equal(relatedSlugs.has('skill-cf-under-review'), false);
      assert.equal(relatedSlugs.has('skill-cf-uncontested-high'), false);
      assert.equal(relatedSlugs.has('mcp-cf-heavier'), false);
      assert.equal(relatedSlugs.has('mcp-kw-same-grade-c'), false);
      for (const r of related) {
        assert.ok(r.startupTokens < targetHeavy.startupTokens);
      }

      // matchConfigEntries checks
      const pep503ClientParsed = parseAndSanitizeConfig(
        JSON.stringify({ mcpServers: { py: { command: 'uvx', args: ['my_pkg.name==1.2.3'] } } }),
      );
      assert.equal(pep503ClientParsed.entries[0].packageId, 'my-pkg-name');

      const matchRes = store.matchConfigEntries([
        { id: 'e0', slug: 'mcp-cloudflare-heavy' }, // exact slug
        { id: 'e1', slug: 'dev.other/analytics-edge' }, // exact registryId
        { id: 'e2', urlOriginPath: 'https://LITE.ACME.EXAMPLE/mcp/' }, // url normalized remoteUrl
        { id: 'e3', repo: 'third/telemetry' }, // url non-hub GitHub repo
        { id: 'e4', packageId: pep503ClientParsed.entries[0].packageId }, // package PyPI PEP 503
        { id: 'e4b', packageId: '@npmorg/only-mcp' }, // package npm
        { id: 'e4c', packageId: 'ghcr.io/ocidev/only-mcp' }, // package OCI
        { id: 'e5', packageId: 'ghcr.io/other/analytics-edge' }, // duplicate of e1 (mcp-kw-workers-2) -> deduped!
        { id: 'e6', name: 'Logs Inspector' }, // name-fuzzy (excluded from totals)
        { id: 'e7', name: 'server-1' }, // generic name -> unmatched
        { id: 'e8', name: 'mcp' }, // generic name -> unmatched
        { id: 'e9', urlOriginPath: 'https://registry.modelcontextprotocol.io/v0.1/servers/x' }, // hub URL -> unmatched
        { id: 'e10', repo: 'modelcontextprotocol/registry' }, // hub repo -> unmatched
        { id: 'e11', slug: 'skill-cf-opted-out-slug' }, // opted-out slug -> neutral unmatched
        { id: 'e12', repo: 'blocked-org/opted-repo' }, // opted-out repo -> neutral unmatched
        { id: 'e13', slug: 'dev.blocked/optout-widget' }, // opted-out registryId -> neutral unmatched
        { id: 'e14', urlOriginPath: 'https://sub.opted-domain.example/mcp' }, // opted-out domain -> neutral unmatched
      ]);

      const byId = new Map(matchRes.matched.map((m) => [m.id, m]));
      assert.equal(byId.get('e0')?.confidence, 'exact');
      assert.equal(byId.get('e1')?.confidence, 'exact');
      assert.equal(byId.get('e2')?.confidence, 'url');
      assert.equal(byId.get('e3')?.confidence, 'url');
      assert.equal(byId.get('e4')?.confidence, 'package');
      assert.equal(byId.get('e4b')?.confidence, 'package');
      assert.equal(byId.get('e4c')?.confidence, 'package');
      // e5 deduplicated against e1 (same slug mcp-kw-workers-2)
      assert.equal(byId.has('e5'), false);

      // e6 is name-fuzzy and excluded from headline totals/collisions
      assert.equal(matchRes.fuzzy.some((f) => f.id === 'e6' && f.confidence === 'name-fuzzy'), true);
      assert.equal(matchRes.matched.some((m) => m.id === 'e6'), false);

      // Verify headline total excludes fuzzy e6 (600 tok) and dedups e5
      const expectedTokens = matchRes.matched.reduce((s, m) => s + m.item.startupTokens, 0);
      assert.equal(matchRes.totalStartupTokens, expectedTokens);
      // Collision detected across mcp-cloudflare-heavy (e0) and mcp-kw-workers-1 (e2/e4) on 'search'
      assert.equal(matchRes.collisions.some((c) => c.toolName === 'search'), true);

      // Unmatched entries include generic names, hub URLs, and opted-out entries neutrally with zero opt-out disclosure
      const unmatchedIds = new Set(matchRes.unmatched.map((u) => u.id));
      for (const id of ['e7', 'e8', 'e9', 'e10', 'e11', 'e12', 'e13', 'e14']) {
        assert.equal(unmatchedIds.has(id), true, `expected ${id} in unmatched`);
        const uObj = matchRes.unmatched.find((u) => u.id === id);
        assert.deepEqual(Object.keys(uObj).sort(), ['id', 'label']);
      }

      // Existing checkStack() remains identical
      const cs = store.checkStack(['mcp-cloudflare-heavy', 'mcp-kw-workers-1', 'nonexistent-slug']);
      assert.equal(cs.matched.length, 2);
      assert.deepEqual(cs.notFound, ['nonexistent-slug']);
      assert.equal(cs.totalStartupTokens, 3500);
      assert.equal(cs.collisions.length, 1);
      assert.equal(cs.collisions[0].toolName, 'search');
    } finally {
      store.close();
    }
  } finally {
    process.chdir(origCwd);
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(tmpSnapDir, { recursive: true, force: true });
  }
});

test('16. QA regression guards: encoded URL path secrets, unknown CLI flags, private mcp-remote, contested HTTP/scripts, short sk- & rounding', () => {
  // High #1: shouldShowRelatedLeaner must NOT trigger solely on contested INSECURE_HTTP_ENDPOINT or BUNDLED_SCRIPTS
  const contestedHttp = makeRecord({
    slug: 'mcp-contested-http',
    startupTokens: 50,
    estimated: false,
    efficiencyScore: 60,
    ergonomicsScore: 80,
    securityScore: 68,
    overallScore: 68,
    grade: 'C',
    findings: [
      { severity: 'high', code: 'INSECURE_HTTP_ENDPOINT', message: 'Remote MCP endpoint URL does not use HTTPS.' },
    ],
    reviewStatus: {
      status: 'under-review',
      since: '2027-01-01',
      findingCodes: ['INSECURE_HTTP_ENDPOINT'],
    },
  });
  assert.equal(shouldShowRelatedLeaner(contestedHttp), false);

  const contestedScripts = makeRecord({
    slug: 'skill-contested-scripts',
    kind: 'skill',
    transport: 'markdown',
    startupTokens: 45,
    estimated: false,
    efficiencyScore: 72,
    ergonomicsScore: 72,
    securityScore: 72,
    overallScore: 72,
    grade: 'C',
    findings: [
      { severity: 'medium', code: 'BUNDLED_SCRIPTS', message: 'Includes helper scripts under scripts/.' },
    ],
    reviewStatus: {
      status: 'under-review',
      since: '2027-01-01',
      findingCodes: ['BUNDLED_SCRIPTS'],
    },
  });
  assert.equal(shouldShowRelatedLeaner(contestedScripts), false);

  // High #2: sanitizePublicUrl decodes single- and double-encoded path segments before secret detection
  const pct1 = parseAndSanitizeConfig(
    JSON.stringify({ mcpServers: { a: { url: 'https://api.example.com/mcp/token%3Dmysecretvalue' } } }),
  );
  assert.equal(pct1.entries[0]?.urlOriginPath, 'https://api.example.com/mcp');
  assert.doesNotMatch(JSON.stringify(pct1.entries), /mysecretvalue|token%3D/i);

  const pct2 = parseAndSanitizeConfig(
    JSON.stringify({ mcpServers: { a: { url: 'https://api.example.com/mcp/%2573%256b-proj-12345' } } }),
  );
  assert.equal(pct2.entries[0]?.urlOriginPath, 'https://api.example.com/mcp');
  assert.doesNotMatch(JSON.stringify(pct2.entries), /%2573|12345/i);

  // High #3a: unknown CLI flag values must never leak as packageId
  const unkFlag = parseAndSanitizeConfig(
    JSON.stringify({
      mcpServers: {
        a: { command: 'npx', args: ['-y', '--secret-token-flag', 'myweaksecret', '@stripe/mcp'] },
      },
    }),
  );
  assert.equal(unkFlag.entries[0]?.packageId, '@stripe/mcp');
  assert.doesNotMatch(JSON.stringify(unkFlag.entries), /myweaksecret/i);

  // High #3b: mcp-remote pointing to private/local URL must be marked offline with no packageId
  const privRemote1 = parseAndSanitizeConfig(
    JSON.stringify({
      mcpServers: {
        a: { command: 'npx', args: ['-y', 'mcp-remote', 'http://localhost:3000/sse?token=sec123'] },
      },
    }),
  );
  assert.equal(privRemote1.entries[0]?.offline, true);
  assert.equal(privRemote1.entries[0]?.packageId, undefined);
  assert.doesNotMatch(JSON.stringify(privRemote1.entries), /sec123|localhost/i);

  const privRemote2 = parseAndSanitizeConfig(
    JSON.stringify({
      mcpServers: {
        a: { command: 'npx', args: ['-y', 'mcp-remote', 'http://10.0.0.5:8080/sse'] },
      },
    }),
  );
  assert.equal(privRemote2.entries[0]?.offline, true);
  assert.equal(privRemote2.entries[0]?.packageId, undefined);

  // Medium/Low: short sk- prefix, IPv6 multicast ff02::1, attached short flags, and round1(45 * 0.35) === 15.8
  assert.equal(looksSecret('sk-1234'), true);
  assert.equal(looksSecret('task-manager'), false);
  assert.equal(looksSecret('flask-mcp'), false);
  assert.equal(isPrivateOrLocalHostname('ff02::1'), true);

  const attached = parseAndSanitizeConfig(
    JSON.stringify({
      mcpServers: {
        a: { command: 'docker', args: ['run', '-eAPI_KEY=supersecret99', '-HAuthorization:Bearer999', 'ghcr.io/org/srv:1.0'] },
      },
    }),
  );
  assert.equal(attached.entries[0]?.packageId, 'ghcr.io/org/srv');
  assert.ok(attached.redactedCount >= 2);
  assert.doesNotMatch(JSON.stringify(attached.entries), /supersecret99|Bearer999/i);

  const critChecklist = computeImprovementChecklist(
    makeRecord({
      slug: 'mcp-crit-round',
      startupTokens: 300,
      overallScore: 45,
      grade: 'F',
      securityScore: 31,
      findings: [
        { severity: 'critical', code: 'PROMPT_INJECTION_OVERRIDE', message: 'Static regex match.' },
      ],
    }),
  );
  const critStep = critChecklist.steps.find((s) => s.id === 'finding-prompt_injection_override');
  assert.ok(critStep);
  assert.equal(critStep.categoryDelta, 45);
  assert.equal(critStep.estimatedOverallDelta, 15.8);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import {
  HEURISTIC_DISCLAIMER,
  NON_AFFILIATION_NOTICE,
} from '../dist/constants.js';
import {
  buildSelfAinfoMcpRecord,
  getMcpStartupTokens,
  MCP_TOOLS,
} from '../dist/mcp-tools.js';
import { APP_JS } from '../dist/server/app-js.js';
import { CatalogStore } from '../dist/server/catalog-store.js';
import { createAppServer } from '../dist/server/index.js';
import { extractClientIp, RateLimiter } from '../dist/server/rate-limiter.js';
import { renderDetailHtml } from '../dist/server/ui-html.js';
import { WaitlistStore } from '../dist/server/waitlist-store.js';
import { publishSnapshot } from '../dist/storage.js';
import { countJsonTokens } from '../dist/tokenizer.js';

function makeRecord(overrides = {}) {
  return {
    slug: 'mcp-sample-measured',
    name: 'Sample Measured MCP',
    kind: 'mcp',
    provider: 'example.com',
    description: 'Sample measured MCP server for integration tests.',
    sourceUrl: 'https://github.com/example/sample-measured',
    registryId: 'com.example/sample-measured',
    version: '1.0.0',
    transport: 'remote-http',
    measurementMethod: 'live-mcp-probe',
    estimated: false,
    installCommand: 'https://example.com/mcp',
    remoteUrl: 'https://example.com/mcp',
    license: 'MIT',
    startupTokens: 420,
    activationTokens: 0,
    totalTokens: 420,
    toolCount: 2,
    avgTokensPerTool: 210,
    tools: [
      { name: 'sample_find', description: 'Find items', tokens: 210, isCollisionProne: false },
      { name: 'search', description: 'Generic search', tokens: 210, isCollisionProne: true },
    ],
    collisionTools: ['search'],
    efficiencyScore: 100,
    securityScore: 94,
    ergonomicsScore: 92,
    overallScore: 96,
    grade: 'A+',
    verdict: 'Low startup token footprint with no flagged static patterns in this snapshot.',
    findings: [],
    tags: ['mcp', 'remote-http'],
    compatibleClients: ['Claude Code'],
    auditedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

async function createSeededDir(extraItems = []) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-srv-'));
  const items = [
    buildSelfAinfoMcpRecord(),
    makeRecord(),
    makeRecord({
      slug: 'mcp-estimated-demo',
      name: 'Estimated Demo MCP',
      provider: 'est.example',
      registryId: 'example.est/demo',
      measurementMethod: 'registry-metadata',
      estimated: true,
      startupTokens: 1200,
      totalTokens: 1200,
      tools: [{ name: 'search', description: 'Search items', tokens: 300, isCollisionProne: true }],
      collisionTools: ['search'],
      grade: 'A',
      overallScore: 89,
    }),
    makeRecord({
      slug: 'skill-amp&test',
      name: 'XML Escape Skill',
      kind: 'skill',
      provider: 'example',
      registryId: 'example/amp-skill',
      transport: 'markdown',
      measurementMethod: 'static-skill-md',
      estimated: false,
      startupTokens: 45,
      activationTokens: 300,
      totalTokens: 345,
      toolCount: 0,
      avgTokensPerTool: 0,
      tools: [],
      collisionTools: [],
    }),
    ...extraItems,
  ];
  await publishSnapshot(items, { localDir: tmpDir, minItems: 1, forcePublish: true });
  return tmpDir;
}

async function withServer(options, fn) {
  const seededDir = options.seededDir || (await createSeededDir());
  const ownSeededDir = !options.seededDir;
  const store =
    options.store ||
    new CatalogStore({
      gcsBucket: '',
      localLatestDir: path.join(seededDir, 'latest'),
      refreshIntervalMs: 0,
    });
  if (!options.store) {
    await store.init();
  }

  const server = createAppServer({
    store,
    rateLimiter: options.rateLimiter ?? new RateLimiter(),
    waitlist: options.waitlist,
    trustProxy: options.trustProxy ?? false,
    contactEmail: options.contactEmail ?? 'legal@ainfo.dev',
    postalAddress: options.postalAddress ?? 'ainfo.dev, P.O. Box 100, San Francisco, CA 94105',
    allowedOrigins: options.allowedOrigins,
    isProd: options.isProd ?? false,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await fn({ baseUrl, port: addr.port, store, seededDir });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (!options.store) {
      store.close();
    }
    if (ownSeededDir) {
      fs.rmSync(seededDir, { recursive: true, force: true });
    }
  }
}

test('5 & 6. HTTP integration, security headers, error codes, and MCP /mcp protocol compliance', async () => {
  await withServer({}, async ({ baseUrl }) => {
    // /healthz & /api/v1/health
    const healthRes = await fetch(`${baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.dataSource, 'local-fallback');
    assert.equal(health.degraded, false);
    assert.ok(health.totalItems >= 4);

    // Security headers on API JSON
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('set-cookie'), null);

    // /api/v1/stats
    const statsRes = await fetch(`${baseUrl}/api/v1/stats`);
    assert.equal(statsRes.status, 200);
    const statsJson = await statsRes.json();
    assert.ok(statsJson.totalItems >= 4);

    // /api/v1/search & invalid query params + _meta.disclaimer + estimated boolean
    const searchRes = await fetch(
      `${baseUrl}/api/v1/search?q=estimated&limit=abc&offset=-5&max_tokens=NaN`,
    );
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.equal(searchJson._meta.disclaimer, HEURISTIC_DISCLAIMER);
    assert.equal(searchJson._meta.untrustedDataWarning, true);
    const estItem = searchJson.items.find((i) => i.slug === 'mcp-estimated-demo');
    assert.ok(estItem);
    assert.equal(estItem.estimated, true);

    // /api/v1/items/:slug
    const itemRes = await fetch(`${baseUrl}/api/v1/items/mcp-estimated-demo`);
    assert.equal(itemRes.status, 200);
    const itemJson = await itemRes.json();
    assert.equal(itemJson.estimated, true);
    assert.equal(itemJson._meta.disclaimer, HEURISTIC_DISCLAIMER);

    // Invalid percent-encoding -> 400
    for (const badPath of ['/api/v1/items/%E0%A4%A', '/item/%E0%A4%A', '/badge/%E0%A4%A.svg']) {
      const badRes = await fetch(`${baseUrl}${badPath}`);
      assert.equal(badRes.status, 400, `expected 400 for ${badPath}`);
    }

    // Wrong HTTP methods -> 405 + Allow header
    const methodChecks = [
      ['DELETE', '/mcp'],
      ['GET', '/api/v1/check-stack'],
      ['GET', '/api/v1/waitlist'],
      ['POST', '/api/v1/search'],
    ];
    for (const [method, p] of methodChecks) {
      const mRes = await fetch(`${baseUrl}${p}`, { method });
      assert.equal(mRes.status, 405, `expected 405 for ${method} ${p}`);
      assert.ok(mRes.headers.get('allow'));
    }

    // Oversized bodies -> 413
    const over64k = 'x'.repeat(65 * 1024);
    const mcpBig = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: over64k,
    });
    assert.equal(mcpBig.status, 413);

    const stackBig = await fetch(`${baseUrl}/api/v1/check-stack`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: over64k,
    });
    assert.equal(stackBig.status, 413);

    const waitlistBig = await fetch(`${baseUrl}/api/v1/waitlist`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: 'y'.repeat(5 * 1024),
    });
    assert.equal(waitlistBig.status, 413);

    // MCP GET /mcp startupTokens matches computed tools/list token count
    const mcpGet = await fetch(`${baseUrl}/mcp`);
    assert.equal(mcpGet.status, 200);
    const mcpInfo = await mcpGet.json();
    assert.equal(mcpInfo.startupTokens, getMcpStartupTokens());
    assert.equal(mcpInfo.startupTokens, countJsonTokens(MCP_TOOLS));

    // MCP initialize
    const mcpInit = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    });
    assert.equal(mcpInit.status, 200);
    const initJson = await mcpInit.json();
    assert.equal(initJson.result.serverInfo.name, 'ainfo.dev');

    // MCP notifications/initialized without id -> 202 empty body
    const mcpNotif = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    assert.equal(mcpNotif.status, 202);
    assert.equal(await mcpNotif.text(), '');

    // MCP malformed JSON -> 400 -32700
    const mcpParseErr = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad',
    });
    assert.equal(mcpParseErr.status, 400);
    assert.equal((await mcpParseErr.json()).error.code, -32700);

    // MCP non-object / missing method -> 400 -32600
    for (const badBody of ['123', '[]', '{}']) {
      const badReq = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: badBody,
      });
      assert.equal(badReq.status, 400);
      assert.equal((await badReq.json()).error.code, -32600);
    }

    // MCP unknown method & unknown tool -> -32601
    const unknownMethod = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'unknown/method' }),
    });
    assert.equal((await unknownMethod.json()).error.code, -32601);

    const unknownTool = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'no_such_tool', arguments: {} },
      }),
    });
    assert.equal((await unknownTool.json()).error.code, -32601);

    // MCP tools/list stays compact (disclaimer NOT embedded in MCP_TOOLS schema)
    const toolsListRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' }),
    });
    const toolsListJson = await toolsListRes.json();
    assert.equal(countJsonTokens(toolsListJson.result.tools), mcpInfo.startupTokens);
    assert.equal(JSON.stringify(toolsListJson.result.tools).includes(HEURISTIC_DISCLAIMER), false);

    // MCP tools/call outputs include _meta.disclaimer
    for (const [name, args] of [
      ['ainfo_search', { query: 'sample' }],
      ['ainfo_get', { slug: 'mcp-sample-measured' }],
      ['ainfo_check_stack', { slugs: ['mcp-sample-measured', 'mcp-estimated-demo'] }],
    ]) {
      const callRes = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      });
      assert.equal(callRes.status, 200);
      const callJson = await callRes.json();
      const payload = JSON.parse(callJson.result.content[0].text);
      assert.equal(payload._meta.disclaimer, HEURISTIC_DISCLAIMER);
    }
  });
});

test('7 & 8. Legacy cutover routing, opt-out/contested overlays, legal routes, UI compliance & SEO', async () => {
  const origCwd = process.cwd();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-cwd-'));
  const seededDir = await createSeededDir([
    makeRecord({
      slug: 'mcp-opted-out-demo',
      name: 'Opted Out Demo',
      registryId: 'com.example/opted-out',
    }),
    makeRecord({
      slug: 'skill-contested-demo',
      name: 'Contested Demo Skill',
      kind: 'skill',
      transport: 'markdown',
      measurementMethod: 'static-skill-md',
      findings: [
        {
          severity: 'critical',
          code: 'PROMPT_INJECTION_OVERRIDE',
          message: 'Static regex matched phrasing.',
        },
      ],
      overallScore: 45,
      grade: 'F',
      verdict: 'Critical-tier static pattern matched (may be a false positive) — inspect upstream source before use.',
    }),
  ]);

  try {
    fs.mkdirSync(path.join(workDir, 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(workDir, 'config', 'opt-out.json'),
      JSON.stringify({
        slugs: ['mcp-opted-out-demo'],
        registryIds: [],
        domains: [],
        repos: [],
        entries: [],
      }),
    );
    fs.writeFileSync(
      path.join(workDir, 'config', 'contested.json'),
      JSON.stringify({
        entries: [
          {
            slug: 'skill-contested-demo',
            findingCodes: ['PROMPT_INJECTION_OVERRIDE'],
            since: '2027-01-01',
            ticketRef: 'GH-99',
          },
        ],
      }),
    );

    process.chdir(workDir);
    await withServer({ seededDir }, async ({ baseUrl }) => {
      // Legacy redirects (301)
      const idxRedirect = await fetch(`${baseUrl}/index.html`, { redirect: 'manual' });
      assert.equal(idxRedirect.status, 301);
      assert.equal(idxRedirect.headers.get('location'), '/');

      const slashRedirect = await fetch(`${baseUrl}/item/mcp-ainfo-dev/`, { redirect: 'manual' });
      assert.equal(slashRedirect.status, 301);
      assert.equal(slashRedirect.headers.get('location'), '/item/mcp-ainfo-dev');

      // Legacy 410 Gone paths
      for (const gonePath of [
        '/deepseek-v4.html',
        '/llama-4.html',
        '/script.js',
        '/style.css',
        '/unknown.html',
      ]) {
        const res = await fetch(`${baseUrl}${gonePath}`);
        assert.equal(res.status, 410, `expected 410 for ${gonePath}`);
      }

      // Opted-out slug -> 410 on /item/:slug & /api/v1/items/:slug, excluded from search & sitemap
      const optItemPage = await fetch(`${baseUrl}/item/mcp-opted-out-demo`);
      assert.equal(optItemPage.status, 410);
      const optApi = await fetch(`${baseUrl}/api/v1/items/mcp-opted-out-demo`);
      assert.equal(optApi.status, 410);
      const optBadge = await fetch(`${baseUrl}/badge/mcp-opted-out-demo.svg`);
      assert.equal(optBadge.status, 200);
      assert.match(await optBadge.text(), /not indexed/);

      // Contested slug -> under-review pill & reviewStatus
      const contestedApi = await fetch(`${baseUrl}/api/v1/items/skill-contested-demo`);
      assert.equal(contestedApi.status, 200);
      const contestedJson = await contestedApi.json();
      assert.equal(contestedJson.reviewStatus?.status, 'under-review');

      const contestedHtml = await (await fetch(`${baseUrl}/item/skill-contested-demo`)).text();
      assert.match(contestedHtml, /under-review|Finding under maintainer review/i);

      // Unknown path -> 404
      const notFound = await fetch(`${baseUrl}/nonexistent`);
      assert.equal(notFound.status, 404);

      // Malformed Host / req.url -> 400 (never 500)
      const rawStatus = await new Promise((resolve, reject) => {
        const u = new URL(baseUrl);
        const sock = net.connect(Number(u.port), u.hostname, () => {
          sock.write('GET /api/v1/stats HTTP/1.1\r\nHost: bad host\r\nConnection: close\r\n\r\n');
        });
        let raw = '';
        sock.on('data', (chunk) => {
          raw += chunk.toString('utf8');
        });
        sock.on('end', () => {
          const m = /^HTTP\/1\.\d\s+(\d{3})/.exec(raw);
          resolve(m ? Number(m[1]) : 0);
        });
        sock.on('error', reject);
      });
      assert.equal(rawStatus, 400);

      // safeUrl / safeHref reject protocol-relative //evil.com
      const unsafeHtml = renderDetailHtml(
        makeRecord({
          slug: 'mcp-unsafe-href',
          sourceUrl: '//evil.com/repo',
          remoteUrl: '//evil.com/mcp',
        }),
        {
          dataSource: 'local-fallback',
          snapshotVersion: 'test',
          generatedAt: '2027-01-01T00:00:00.000Z',
          totalItems: 1,
          mcpStartupTokens: getMcpStartupTokens(),
          waitlistEnabled: false,
          contactEmail: 'legal@ainfo.dev',
          postalAddress: '',
          githubRepoUrl: 'https://github.com/sametweb/ainfo',
        },
      );
      assert.equal(unsafeHtml.includes('href="//evil.com'), false);

      const safeHrefMatch = /function safeHref\(url\)\s*\{[\s\S]*?\n  \}/.exec(APP_JS);
      assert.ok(safeHrefMatch, 'safeHref function not found in APP_JS');
      const safeHrefFn = vm.runInNewContext(
        `(${safeHrefMatch[0].replace('escHtml(', 'String(')})`,
        {},
      );
      assert.equal(safeHrefFn('//evil.com'), '#');
      assert.equal(safeHrefFn('https://github.com/example/repo'), 'https://github.com/example/repo');

      // Legal & trust routes + UI compliance checks
      for (const route of ['/', '/methodology', '/terms', '/privacy', '/dispute']) {
        const res = await fetch(`${baseUrl}${route}`);
        assert.equal(res.status, 200, `expected 200 for ${route}`);
        assert.equal(res.headers.get('set-cookie'), null);
        const csp = res.headers.get('content-security-policy') || '';
        assert.match(csp, /script-src 'self'/);
        assert.equal(res.headers.get('x-frame-options'), 'DENY');

        const html = await res.text();
        assert.ok(html.includes('/methodology'), `${route} footer missing /methodology`);
        assert.ok(html.includes('/dispute'), `${route} footer missing /dispute`);
        assert.ok(html.includes('/privacy'), `${route} footer missing /privacy`);
        assert.ok(html.includes('/terms'), `${route} footer missing /terms`);
        assert.ok(html.includes(NON_AFFILIATION_NOTICE), `${route} missing non-affiliation notice`);
        assert.doesNotMatch(html, /Bundlephobia|Snyk/);
        assert.doesNotMatch(html, /onclick=/i);
        assert.doesNotMatch(html, /alert\(/i);
        assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i);
        assert.equal(html.includes('·'), false, `${route} contains forbidden middle-dot`);
        assert.equal(html.includes('→'), false, `${route} contains forbidden arrow`);
      }

      // External scripts return 200
      assert.equal((await fetch(`${baseUrl}/theme-init.js`)).status, 200);
      assert.equal((await fetch(`${baseUrl}/app.js`)).status, 200);

      // /sitemap.xml includes legal routes, excludes opted-out slug, and XML-escapes '&'
      const sitemapXml = await (await fetch(`${baseUrl}/sitemap.xml`)).text();
      for (const url of [
        'https://ainfo.dev/',
        'https://ainfo.dev/methodology',
        'https://ainfo.dev/dispute',
        'https://ainfo.dev/privacy',
        'https://ainfo.dev/terms',
      ]) {
        assert.ok(sitemapXml.includes(`<loc>${url}</loc>`), `sitemap missing ${url}`);
      }
      assert.equal(sitemapXml.includes('mcp-opted-out-demo'), false);
      assert.ok(sitemapXml.includes('skill-amp%26test'));
      assert.equal(/[^&]&(?!(amp|lt|gt|quot|apos|#39);)/.test(sitemapXml), false, 'raw unescaped & in sitemap.xml');

      // /robots.txt disallows waitlist
      const robotsTxt = await (await fetch(`${baseUrl}/robots.txt`)).text();
      assert.match(robotsTxt, /Disallow:\s*\/api\/v1\/waitlist/);
      assert.match(robotsTxt, /Disallow:\s*\/waitlist\//);

      // /llms.txt matches dynamic token count
      const llmsTxt = await (await fetch(`${baseUrl}/llms.txt`)).text();
      assert.ok(llmsTxt.includes(`${getMcpStartupTokens()} tokens`));
    });
  } finally {
    process.chdir(origCwd);
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(seededDir, { recursive: true, force: true });
  }
});

test('9 & 10. SVG badges, daily-rotating HMAC rate limiter, 429 headers, /healthz exemption & zero PII logs', async () => {
  let now = 1_700_000_000_000;
  const unitLimiter = new RateLimiter({
    limits: { search: { limit: 2, windowMs: 60_000 } },
    secretRotationMs: 24 * 60 * 60 * 1000,
    nowMs: () => now,
  });
  assert.equal(unitLimiter.check('search', '203.0.113.10').allowed, true);
  assert.equal(unitLimiter.check('search', '203.0.113.10').allowed, true);
  assert.equal(unitLimiter.check('search', '203.0.113.10').allowed, false);

  // Advancing >= 24h rotates secret and clears keys
  now += 24 * 60 * 60 * 1000 + 1;
  assert.equal(unitLimiter.check('search', '203.0.113.10').allowed, true);

  // Rightmost Cloud Run hop extraction prevents X-Forwarded-For prepending spoof
  assert.equal(
    extractClientIp(
      { headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.77' }, socket: { remoteAddress: '10.0.0.1' } },
      true,
    ),
    '203.0.113.77',
  );

  const serverLimiter = new RateLimiter({
    limits: {
      search: { limit: 2, windowMs: 60_000 },
      badge: { limit: 4, windowMs: 60_000 },
      waitlist: { limit: 3, windowMs: 3_600_000 },
    },
  });

  const capturedLogs = [];
  const origLog = console.log;
  console.log = (...args) => {
    capturedLogs.push(args.map((a) => String(a)).join(' '));
  };

  try {
    await withServer({ rateLimiter: serverLimiter, trustProxy: true }, async ({ baseUrl }) => {
      // Valid measured badge
      const b1 = await fetch(`${baseUrl}/badge/mcp-ainfo-dev.svg`, {
        headers: { 'x-forwarded-for': '203.0.113.77' },
      });
      assert.equal(b1.status, 200);
      assert.equal(b1.headers.get('cache-control'), 'public, max-age=1800, stale-while-revalidate=86400');
      assert.equal(b1.headers.get('x-frame-options'), null);
      const b1Svg = await b1.text();
      assert.match(b1Svg, /<svg/);
      assert.equal(b1Svg.includes('(est.)'), false);

      // Valid estimated MCP badge renders ~ and (est.)
      const b2 = await fetch(`${baseUrl}/badge/mcp-estimated-demo.svg`, {
        headers: { 'x-forwarded-for': '203.0.113.77' },
      });
      assert.equal(b2.status, 200);
      const b2Svg = await b2.text();
      assert.match(b2Svg, /~1,200 tok \(est\.\)/);

      // Unknown slug badge -> 200 not indexed, max-age=300
      const b3 = await fetch(`${baseUrl}/badge/does-not-exist.svg`, {
        headers: { 'x-forwarded-for': '203.0.113.77' },
      });
      assert.equal(b3.status, 200);
      assert.equal(b3.headers.get('cache-control'), 'public, max-age=300');
      assert.match(await b3.text(), /not indexed/);

      // Empty or >120 char badge -> 400
      const bEmpty = await fetch(`${baseUrl}/badge/.svg`, {
        headers: { 'x-forwarded-for': '203.0.113.77' },
      });
      assert.equal(bEmpty.status, 400);

      const bLong = await fetch(`${baseUrl}/badge/${'a'.repeat(121)}.svg`, {
        headers: { 'x-forwarded-for': '198.51.100.50' },
      });
      assert.equal(bLong.status, 400);

      // Exhaust badge limit (4 allowed, 5th -> 429 valid SVG)
      const b5 = await fetch(`${baseUrl}/badge/mcp-ainfo-dev.svg`, {
        headers: { 'x-forwarded-for': '203.0.113.77' },
      });
      assert.equal(b5.status, 429);
      assert.ok(b5.headers.get('retry-after'));
      assert.equal(b5.headers.get('x-ratelimit-remaining'), '0');
      assert.match(await b5.text(), /<svg/);

      // Exhaust search limit (2 allowed, 3rd -> 429 + headers)
      const s1 = await fetch(`${baseUrl}/api/v1/stats`, { headers: { 'x-forwarded-for': '203.0.113.77' } });
      assert.equal(s1.status, 200);
      const s2 = await fetch(`${baseUrl}/api/v1/stats`, { headers: { 'x-forwarded-for': '203.0.113.77' } });
      assert.equal(s2.status, 200);
      const s3 = await fetch(`${baseUrl}/api/v1/stats`, { headers: { 'x-forwarded-for': '203.0.113.77' } });
      assert.equal(s3.status, 429);
      assert.ok(Number(s3.headers.get('retry-after')) >= 1);
      assert.equal(s3.headers.get('x-ratelimit-limit'), '2');
      assert.equal(s3.headers.get('x-ratelimit-remaining'), '0');
      assert.ok(s3.headers.get('x-ratelimit-reset'));

      // /healthz remains exempt even when search limit is exhausted
      const hz = await fetch(`${baseUrl}/healthz`, { headers: { 'x-forwarded-for': '203.0.113.77' } });
      assert.equal(hz.status, 200);
    });
  } finally {
    console.log = origLog;
  }

  const allLogs = capturedLogs.join('\n');
  assert.equal(allLogs.includes('203.0.113.77'), false, 'raw IP leaked to telemetry logs');
  assert.equal(allLogs.includes('198.51.100.50'), false, 'raw IP leaked to telemetry logs');
  assert.equal(/saltedIpHash|hmac|digest/i.test(allLogs), false, 'IP hash leaked to telemetry logs');
});

test('11. Waitlist DOI & compliance: fail-closed, Origin, consent, honeypot, DOI confirm/expire, unsubscribe, sink failures, 3/hr limit', async () => {
  // 1) Fail-closed when disabled or missing postal/sender
  for (const cfg of [
    new WaitlistStore({ enabled: false, postalAddress: '123 St', emailSender: { sendDoiConfirmation: async () => {} } }),
    new WaitlistStore({ enabled: true, postalAddress: '', emailSender: { sendDoiConfirmation: async () => {} } }),
    new WaitlistStore({ enabled: true, postalAddress: '123 St', emailSender: null }),
  ]) {
    await withServer({ waitlist: cfg }, async ({ baseUrl }) => {
      const res = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: baseUrl },
        body: JSON.stringify({ email: 'lead@example.com', consent: true }),
      });
      assert.equal(res.status, 503);
    });
  }

  // 2) Full enabled DOI lifecycle + error paths
  const tmpWaitlistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-wl-'));
  let now = 1_700_000_000_000;
  let shouldThrowSender = false;
  const sentEmails = [];
  const capturedLogs = [];
  const origLog = console.log;
  console.log = (...args) => capturedLogs.push(args.map(String).join(' '));

  try {
    const waitlist = new WaitlistStore({
      enabled: true,
      localDir: tmpWaitlistDir,
      postalAddress: 'ainfo.dev, P.O. Box 100, San Francisco, CA 94105',
      publicBaseUrl: 'https://ainfo.dev',
      nowMs: () => now,
      emailSender: {
        sendDoiConfirmation: async (msg) => {
          if (shouldThrowSender) throw new Error('SMTP down');
          sentEmails.push(msg);
        },
      },
    });

    await withServer({ waitlist, trustProxy: true }, async ({ baseUrl }) => {
      // Cross-origin -> 403 and zero ACAO: *
      const crossRes = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://evil.example',
          'x-forwarded-for': '203.0.113.20',
        },
        body: JSON.stringify({ email: 'lead@example.com', consent: true }),
      });
      assert.equal(crossRes.status, 403);
      assert.equal(crossRes.headers.get('access-control-allow-origin'), null);

      // Missing/false consent -> 400
      const noConsent = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.21',
        },
        body: JSON.stringify({ email: 'lead@example.com', consent: false }),
      });
      assert.equal(noConsent.status, 400);

      // Honeypot -> silent 200 without emailing
      const honeypot = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.22',
        },
        body: JSON.stringify({
          email: 'bot@example.com',
          consent: true,
          website: 'http://spam.example',
        }),
      });
      assert.equal(honeypot.status, 200);
      assert.equal(sentEmails.length, 0);

      // Valid submit -> pending_doi + email sent; duplicate -> idempotent neutral 200 without extra email
      const validSubmit = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.23',
        },
        body: JSON.stringify({
          email: 'Lead.User@Example.com',
          useCase: 'ci-pr-checks',
          consent: true,
        }),
      });
      assert.equal(validSubmit.status, 200);
      const validJson = await validSubmit.json();
      assert.match(validJson.message, /confirm your email/i);
      assert.equal(sentEmails.length, 1);

      const dupSubmit = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.23',
        },
        body: JSON.stringify({
          email: 'lead.user@example.com',
          consent: true,
        }),
      });
      assert.equal(dupSubmit.status, 200);
      assert.equal((await dupSubmit.json()).message, validJson.message);
      assert.equal(sentEmails.length, 1);

      // 3 req/hr waitlist rate limit (3rd succeeds/or validates, 4th -> 429)
      const thirdReq = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.23',
        },
        body: JSON.stringify({ email: 'second@example.com', consent: true }),
      });
      assert.equal(thirdReq.status, 200);

      const fourthReq = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.23',
        },
        body: JSON.stringify({ email: 'third@example.com', consent: true }),
      });
      assert.equal(fourthReq.status, 429);

      // Confirm valid DOI token -> 200 confirmed
      const doiToken = new URL(sentEmails[0].confirmUrl).searchParams.get('token');
      const unsubToken = new URL(sentEmails[0].unsubscribeUrl).searchParams.get('token');
      assert.ok(doiToken && unsubToken);

      const confirmRes = await fetch(`${baseUrl}/waitlist/confirm?token=${encodeURIComponent(doiToken)}`);
      assert.equal(confirmRes.status, 200);
      assert.match(await confirmRes.text(), /confirmed/i);

      // Bad DOI token -> 400
      const badConfirm = await fetch(`${baseUrl}/waitlist/confirm?token=invalid-token`);
      assert.equal(badConfirm.status, 400);

      // Expired DOI token -> 410
      const expRes = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.24',
        },
        body: JSON.stringify({ email: 'expire@example.com', consent: true }),
      });
      assert.equal(expRes.status, 200);
      const expToken = new URL(sentEmails[sentEmails.length - 1].confirmUrl).searchParams.get('token');
      now += 8 * 24 * 60 * 60 * 1000;
      const expiredConfirm = await fetch(`${baseUrl}/waitlist/confirm?token=${encodeURIComponent(expToken)}`);
      assert.equal(expiredConfirm.status, 410);

      // Unsubscribe valid -> 200, bad -> 400
      const unsubRes = await fetch(`${baseUrl}/waitlist/unsubscribe?token=${encodeURIComponent(unsubToken)}`);
      assert.equal(unsubRes.status, 200);
      assert.match(await unsubRes.text(), /unsubscribed/i);

      const badUnsub = await fetch(`${baseUrl}/waitlist/unsubscribe?token=bogus`);
      assert.equal(badUnsub.status, 400);

      // EmailSender throw on unsubscribed record preserves the unsubscribed record (does NOT delete it!)
      shouldThrowSender = true;
      const failUnsubResubmit = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.25',
        },
        body: JSON.stringify({ email: 'lead.user@example.com', consent: true }),
      });
      assert.equal(failUnsubResubmit.status, 503);
      assert.equal(await waitlist.unsubscribeToken(unsubToken), 'unsubscribed');

      // pruneExpired() prunes expired unsubscribed records past 30-day suppression
      now += 31 * 24 * 60 * 60 * 1000;
      const pruned = await waitlist.pruneExpired();
      assert.ok(pruned.deleted >= 1);
      assert.equal(await waitlist.unsubscribeToken(unsubToken), 'invalid');

      // EmailSender throw on fresh email -> 503
      const failSend = await fetch(`${baseUrl}/api/v1/waitlist`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseUrl,
          'x-forwarded-for': '203.0.113.27',
        },
        body: JSON.stringify({ email: 'fail@example.com', consent: true }),
      });
      assert.equal(failSend.status, 503);
    });

    // ORIGIN_ALLOWLIST env var honored by createAppServer
    const prevOriginAllowlist = process.env.ORIGIN_ALLOWLIST;
    process.env.ORIGIN_ALLOWLIST = 'https://custom.ainfo.test';
    try {
      shouldThrowSender = false;
      await withServer({ waitlist, trustProxy: true }, async ({ baseUrl }) => {
        const allowedCustom = await fetch(`${baseUrl}/api/v1/waitlist`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://custom.ainfo.test',
            'x-forwarded-for': '203.0.113.28',
          },
          body: JSON.stringify({ email: 'origin-ok@example.com', consent: true }),
        });
        assert.equal(allowedCustom.status, 200);

        const blockedOther = await fetch(`${baseUrl}/api/v1/waitlist`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://evil.example',
            'x-forwarded-for': '203.0.113.29',
          },
          body: JSON.stringify({ email: 'origin-bad@example.com', consent: true }),
        });
        assert.equal(blockedOther.status, 403);
      });
    } finally {
      if (prevOriginAllowlist === undefined) {
        delete process.env.ORIGIN_ALLOWLIST;
      } else {
        process.env.ORIGIN_ALLOWLIST = prevOriginAllowlist;
      }
    }

    // Storage sink throw -> 503 (using read-only / non-existent GCS bucket failure simulation via WaitlistStore)
    const brokenSinkStore = new WaitlistStore({
      enabled: true,
      localDir: path.join(tmpWaitlistDir, 'not-a-dir'),
      postalAddress: 'ainfo.dev, P.O. Box 100, San Francisco, CA 94105',
      emailSender: { sendDoiConfirmation: async () => {} },
    });
    fs.writeFileSync(path.join(tmpWaitlistDir, 'not-a-dir'), 'file-blocking-mkdir');
    const sinkRes = await brokenSinkStore.submit({
      email: 'sinkfail@example.com',
      consent: true,
      clientIp: '203.0.113.26',
    });
    assert.equal(sinkRes.status, 503);
  } finally {
    console.log = origLog;
    fs.rmSync(tmpWaitlistDir, { recursive: true, force: true });
  }

  // Ensure zero waitlist emails or raw IPs appear in telemetry logs
  const logsText = capturedLogs.join('\n');
  assert.equal(logsText.toLowerCase().includes('lead.user@example.com'), false);
  assert.equal(logsText.toLowerCase().includes('203.0.113.'), false);
});

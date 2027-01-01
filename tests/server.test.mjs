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
import { AUDIT_JS } from '../dist/server/audit-js.js';
import { CatalogStore } from '../dist/server/catalog-store.js';
import { createAppServer } from '../dist/server/index.js';
import { logEvent } from '../dist/server/logger.js';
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

test('12. GET /audit & GET /audit.js: CSP/privacy headers, nominative fair use, craft hygiene & behavioral vm sandbox', async () => {
  await withServer({}, async ({ baseUrl }) => {
    const auditRes = await fetch(`${baseUrl}/audit`);
    assert.equal(auditRes.status, 200);
    const csp = auditRes.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /connect-src 'self'/);
    assert.equal(auditRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(auditRes.headers.get('permissions-policy'), 'clipboard-read=()');
    assert.equal(auditRes.headers.get('cache-control'), 'no-store');
    assert.equal(auditRes.headers.get('set-cookie'), null);

    const html = await auditRes.text();
    assert.ok(html.includes('<link rel="canonical" href="https://ainfo.dev/audit"'));
    // Inline pre-paste privacy notice directly above <textarea>
    const noticeIdx = html.indexOf('Processed locally in your browser.');
    const textareaIdx = html.indexOf('<textarea');
    assert.ok(noticeIdx > 0 && textareaIdx > noticeIdx, 'pre-paste notice must appear above textarea');

    // Plain-text nominative fair use + CTA + unchecked includeUnmatched + Light/Dark tokens + footer
    assert.ok(html.includes('Cursor'));
    assert.doesNotMatch(html, /Cursor AI|Cursor Code|VS Code Auditor/);
    assert.ok(html.includes('Audit sanitized stack'));
    assert.ok(html.includes('Copy Markdown report'));
    const incMatch = /<input[^>]*id="includeUnmatched"[^>]*>/.exec(html);
    assert.ok(incMatch, 'expected includeUnmatched checkbox');
    assert.doesNotMatch(incMatch[0], /\bchecked\b/i);
    assert.ok(html.includes(NON_AFFILIATION_NOTICE));
    assert.ok(html.includes('prefers-color-scheme: dark'));
    assert.ok(html.includes('[data-theme="dark"]'));

    // Direction A craft hygiene check on /audit HTML
    assert.doesNotMatch(html, /linear-gradient|box-shadow|text-transform:\s*uppercase|font-style:\s*italic|font-weight:\s*(?:800|900)/i);
    assert.equal(/[—–·→]/.test(html), false, '/audit HTML must not contain —, –, ·, or →');

    // GET /audit.js
    const jsRes = await fetch(`${baseUrl}/audit.js`);
    assert.equal(jsRes.status, 200);
    const jsBody = await jsRes.text();
    assert.doesNotThrow(() => new vm.Script(jsBody));
    assert.doesNotMatch(
      jsBody,
      /localStorage|sessionStorage|indexedDB|document\.cookie|clipboard\.readText|console\.|sk-proj-|ghp_/,
    );
  });

  // Behavioral sandbox test on AUDIT_JS via vm.runInNewContext
  class FakeElement {
    constructor(id, attrs = {}) {
      this.id = id;
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.textContent = '';
      this.innerHTML = '';
      this.className = '';
      this.attrs = { ...attrs };
      this.listeners = new Map();
      this._classes = new Set();
      this.classList = {
        add: (...cls) => cls.forEach((c) => this._classes.add(c)),
        remove: (...cls) => cls.forEach((c) => this._classes.delete(c)),
        contains: (c) => this._classes.has(c),
      };
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    async dispatch(type, extra = {}) {
      const list = this.listeners.get(type) || [];
      for (const fn of list) {
        await fn({ target: this, ...extra });
      }
    }
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    }
    closest() {
      return null;
    }
  }
  class FakeInputElement extends FakeElement {}

  const elements = new Map();
  const elemIds = [
    'configInput',
    'loadSampleBtn',
    'clearInputBtn',
    'fileInput',
    'entryList',
    'auditBtn',
    'includeUnmatched',
    'fuzzyList',
    'fuzzySection',
    'copyMdBtn',
    'inputError',
    'statusPill',
    'previewMeta',
    'payloadDetails',
    'payloadPreview',
    'resultsSection',
    'sumTokens',
    'sumTokensNote',
    'sumShare',
    'shareBar',
    'sumCost',
    'sumGrade',
    'matchedTableBody',
    'collisionList',
    'unmatchedList',
    'swapSection',
    'swapGrid',
    'mdPreview',
    'mdDetails',
    'toast',
  ];
  for (const id of elemIds) {
    elements.set(id, id === 'includeUnmatched' ? new FakeInputElement(id) : new FakeElement(id));
  }
  elements.set('main-content', new FakeElement('main-content', { 'data-snapshot-date': '2027-01-01' }));

  const winBtns = ['128000', '200000', '1000000'].map(
    (w) => new FakeElement(`win-${w}`, { 'data-window': w, 'aria-pressed': String(w === '200000') }),
  );

  const fetchCalls = [];
  const sandbox = {
    Element: FakeElement,
    HTMLInputElement: FakeInputElement,
    URL,
    TextEncoder,
    Set,
    setTimeout,
    clearTimeout,
    navigator: { clipboard: { writeText: async () => {} } },
    window: { getSelection: () => null },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: (sel) => (sel === '[data-window]' ? winBtns : []),
      createRange: () => ({ selectNodeContents: () => {} }),
    },
    fetch: async (url, opts) => {
      fetchCalls.push({ url, opts });
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({
          matched: [],
          fuzzy: [],
          unmatched: [],
          contextWindow: 200000,
          snapshotDate: '2027-01-01',
          totalStartupTokens: 0,
          totalActivationTokens: 0,
          totalTools: 0,
          estimatedCount: 0,
          hasEstimated: false,
          estCostPer1kTurnsSonnetUsd: 0,
          estCostPer1kTurnsOpusUsd: 0,
          collisions: [],
          stackGrade: 'A+',
        }),
      };
    },
  };

  vm.runInNewContext(AUDIT_JS, sandbox);

  const configInput = elements.get('configInput');
  const statusPill = elements.get('statusPill');
  const payloadPreview = elements.get('payloadPreview');
  const auditBtn = elements.get('auditBtn');

  // 1) Load sample config -> zero fetch() calls, preview updates
  await elements.get('loadSampleBtn').dispatch('click');
  assert.equal(fetchCalls.length, 0);
  assert.match(statusPill.textContent, /^0 secrets sent;/);
  assert.equal(auditBtn.disabled, false);

  // 2) Paste secret-laden config -> zero fetch() calls, zero secret sentinels in payloadPreview
  const sentinels = [
    'sk-proj-SECRET_SENTINEL_1234567890',
    'ghp_SECRET_SENTINEL_ABCDEF1234',
    '/Users/jane/SENTINEL_SECRET_DIR',
    'SENTINEL_USER',
    'SENTINEL_PASS',
    'SENTINEL_QUERY_VAL',
    'SENTINEL_HEADER_VAL',
  ];
  configInput.value = JSON.stringify({
    mcpServers: {
      publicOne: {
        command: 'npx',
        args: ['-y', '@acme/safe-mcp', '--token', sentinels[0], sentinels[2]],
        env: { GH: sentinels[1] },
      },
      remoteOne: {
        url: `https://${sentinels[3]}:${sentinels[4]}@api.example.com/mcp?api_key=${sentinels[5]}`,
        headers: { Authorization: `Bearer ${sentinels[6]}` },
      },
      localOne: {
        url: 'http://192.168.1.25:3000/mcp',
      },
    },
  });
  await configInput.dispatch('input');
  assert.equal(fetchCalls.length, 0, 'pasting/inputting config must trigger ZERO fetch calls');
  assert.match(statusPill.textContent, /0 secrets sent; 2 sanitized entries ready/);
  assert.equal(auditBtn.disabled, false);
  for (const s of sentinels) {
    assert.equal(payloadPreview.textContent.includes(s), false, `payloadPreview leaked ${s}`);
  }

  // 3) Click Audit sanitized stack -> sends sanitized POST /api/v1/audit-match with zero sentinels
  await auditBtn.dispatch('click');
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, '/api/v1/audit-match');
  assert.equal(fetchCalls[0].opts.method, 'POST');
  const sentBody = fetchCalls[0].opts.body;
  for (const s of sentinels) {
    assert.equal(sentBody.includes(s), false, `POST body leaked ${s}`);
  }
  const parsedSent = JSON.parse(sentBody);
  assert.equal(parsedSent.entries.length, 2);
  assert.equal(parsedSent.entries[0].packageId, '@acme/safe-mcp');
  assert.equal(parsedSent.entries[1].urlOriginPath, 'https://api.example.com/mcp');
});

test('13. POST /api/v1/audit-match: defense-in-depth, CORS, rate limit, logger redaction & ainfo.audit_run spy', async () => {
  const capturedLogs = [];
  const origLog = console.log;
  console.log = (...args) => {
    capturedLogs.push(args.map(String).join(' '));
  };

  try {
    const limiter = new RateLimiter({
      limits: { 'check-stack': { limit: 30, windowMs: 60_000 } },
    });

    await withServer({ rateLimiter: limiter }, async ({ baseUrl }) => {
      // 1) Disallowed & missing Origin on OPTIONS & POST -> 403, no ACAO: *
      for (const method of ['OPTIONS', 'POST']) {
        const evilRes = await fetch(`${baseUrl}/api/v1/audit-match`, {
          method,
          headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
          body: method === 'POST' ? JSON.stringify({ entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }] }) : undefined,
        });
        assert.equal(evilRes.status, 403);
        assert.equal(evilRes.headers.get('access-control-allow-origin'), null);
        assert.equal(evilRes.headers.get('cache-control'), 'no-store');

        const noOriginRes = await fetch(`${baseUrl}/api/v1/audit-match`, {
          method,
          headers: { 'content-type': 'application/json' },
          body: method === 'POST' ? JSON.stringify({ entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }] }) : undefined,
        });
        assert.equal(noOriginRes.status, 403);
        assert.equal(noOriginRes.headers.get('access-control-allow-origin'), null);
      }

      // 2) Allowed Origin (https://ainfo.dev) on OPTIONS & POST
      const optOk = await fetch(`${baseUrl}/api/v1/audit-match`, {
        method: 'OPTIONS',
        headers: { origin: 'https://ainfo.dev' },
      });
      assert.equal(optOk.status, 204);
      assert.equal(optOk.headers.get('access-control-allow-origin'), 'https://ainfo.dev');
      assert.match(optOk.headers.get('vary') || '', /Origin/i);
      assert.equal(optOk.headers.get('cache-control'), 'no-store');

      // 3) Oversize > 32 KB -> 413
      const bigBody = JSON.stringify({
        entries: [{ id: 'e0', slug: 'mcp-ainfo-dev', name: 'x'.repeat(33 * 1024) }],
      });
      const res413 = await fetch(`${baseUrl}/api/v1/audit-match`, {
        method: 'POST',
        headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
        body: bigBody,
      });
      assert.equal(res413.status, 413);

      // 4) Wrong Content-Type -> 400
      const wrongCt = await fetch(`${baseUrl}/api/v1/audit-match`, {
        method: 'POST',
        headers: { origin: 'https://ainfo.dev', 'content-type': 'text/plain' },
        body: JSON.stringify({ entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }] }),
      });
      assert.equal(wrongCt.status, 400);

      // 5) Malformed JSON with secret sentinel -> 400 static non-echoing message, zero sentinel in body or logs
      const malformedRes = await fetch(`${baseUrl}/api/v1/audit-match`, {
        method: 'POST',
        headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
        body: '{"broken": "SENTINEL_SECRET_999"',
      });
      assert.equal(malformedRes.status, 400);
      const malformedText = await malformedRes.text();
      assert.equal(malformedText.includes('SENTINEL_SECRET_999'), false);
      assert.deepEqual(JSON.parse(malformedText), { error: 'Invalid JSON body' });

      // 6) Forbidden raw-config keys (top-level and nested) -> 400
      const forbiddenPayloads = [
        { mcpServers: {} },
        { servers: {} },
        { entries: [{ id: 'e0', env: { K: 'V' } }] },
        { entries: [{ id: 'e0', headers: { Authorization: 'Bearer x' } }] },
        { entries: [{ id: 'e0', args: ['-y', 'pkg'] }] },
        { entries: [{ id: 'e0', command: 'npx' }] },
        { entries: [{ id: 'e0', url: 'https://example.com/mcp' }] },
        { entries: [{ id: 'e0', serverUrl: 'https://example.com/mcp' }] },
        { entries: [{ id: 'e0', authorization: 'Bearer x' }] },
        { entries: [{ id: 'e0', token: 'x' }] },
        { entries: [{ id: 'e0', secret: 'x' }] },
        { entries: [{ id: 'e0', password: 'x' }] },
        { entries: [{ id: 'e0', slug: 'mcp-ainfo-dev', extra: { nested_token: 'x' } }] },
      ];
      for (const badPayload of forbiddenPayloads) {
        const badRes = await fetch(`${baseUrl}/api/v1/audit-match`, {
          method: 'POST',
          headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
          body: JSON.stringify(badPayload),
        });
        assert.equal(badRes.status, 400, `expected 400 for ${JSON.stringify(badPayload)}`);
      }

      // 7) 0 entries, 41 entries, invalid contextWindow, unknown keys -> 400
      const badShapes = [
        { entries: [] },
        { entries: Array.from({ length: 41 }, (_, i) => ({ id: `e${i}`, slug: 'mcp-ainfo-dev' })) },
        { entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }], contextWindow: 999999 },
        { entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }], unknownTop: true },
        { entries: [{ id: 'e0', slug: 'mcp-ainfo-dev', unknownField: true }] },
      ];
      for (const badShape of badShapes) {
        const r = await fetch(`${baseUrl}/api/v1/audit-match`, {
          method: 'POST',
          headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
          body: JSON.stringify(badShape),
        });
        assert.equal(r.status, 400);
      }

      // 8) Valid 200 POST + ainfo.audit_run aggregate telemetry spy
      const logsBeforeOk = capturedLogs.length;
      const okRes = await fetch(`${baseUrl}/api/v1/audit-match`, {
        method: 'POST',
        headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
        body: JSON.stringify({
          entries: [
            { id: 'e0', slug: 'mcp-ainfo-dev', name: 'AinfoSentinelName' },
            { id: 'e1', urlOriginPath: 'https://example.com/mcp', name: 'ExampleUrlSentinel' },
            { id: 'e2', packageId: 'unmatched-pkg-sentinel' },
            { id: 'e3', name: 'Estimated Demo' },
          ],
          contextWindow: 128000,
        }),
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get('access-control-allow-origin'), 'https://ainfo.dev');
      assert.match(okRes.headers.get('vary') || '', /Origin/i);
      assert.equal(okRes.headers.get('cache-control'), 'no-store');
      assert.equal(okRes.headers.get('referrer-policy'), 'no-referrer');
      const okJson = await okRes.json();
      assert.equal(okJson.contextWindow, 128000);
      assert.ok(okJson.matched.length >= 2);

      const newLogs = capturedLogs.slice(logsBeforeOk);
      const auditLogLine = newLogs.find((l) => l.includes('"ainfo.audit_run"'));
      assert.ok(auditLogLine, 'expected ainfo.audit_run log entry');
      const auditLogObj = JSON.parse(auditLogLine);
      assert.deepEqual(
        Object.keys(auditLogObj).sort(),
        [
          'collisionCount',
          'contextWindow',
          'durationMs',
          'entryCount',
          'event',
          'exactCount',
          'fuzzyCount',
          'hasEstimated',
          'packageCount',
          'route',
          'stackGrade',
          'ts',
          'unmatchedCount',
          'urlCount',
        ],
      );
      for (const secretMarker of [
        'mcp-ainfo-dev',
        'AinfoSentinelName',
        'ExampleUrlSentinel',
        'unmatched-pkg-sentinel',
        'https://example.com/mcp',
        'SENTINEL_SECRET_999',
      ]) {
        assert.equal(auditLogLine.includes(secretMarker), false, `log leaked ${secretMarker}`);
      }
    });

    // 9) Rate limit 429 sharing check-stack bucket (with tight limit: 2)
    const tightLimiter = new RateLimiter({
      limits: { 'check-stack': { limit: 2, windowMs: 60_000 } },
    });
    await withServer({ rateLimiter: tightLimiter }, async ({ baseUrl }) => {
      for (let i = 0; i < 2; i++) {
        const ok = await fetch(`${baseUrl}/api/v1/audit-match`, {
          method: 'POST',
          headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
          body: JSON.stringify({ entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }] }),
        });
        assert.equal(ok.status, 200);
      }

      const hit429 = await fetch(`${baseUrl}/api/v1/audit-match`, {
        method: 'POST',
        headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
        body: JSON.stringify({ entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }] }),
      });
      assert.equal(hit429.status, 429);
      assert.ok(hit429.headers.get('retry-after'));
      assert.match(hit429.headers.get('vary') || '', /Origin/i);
      assert.equal(hit429.headers.get('access-control-allow-origin'), 'https://ainfo.dev');
      assert.equal(hit429.headers.get('cache-control'), 'no-store');

      // Shared bucket: check-stack is also 429 for same IP immediately after
      const cs429 = await fetch(`${baseUrl}/api/v1/check-stack`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slugs: ['mcp-ainfo-dev'] }),
      });
      assert.equal(cs429.status, 429);
    });

    // 10) 503 when catalog unavailable
    const emptyStore = new CatalogStore({ gcsBucket: '', localLatestDir: '/nonexistent-dir', refreshIntervalMs: 0 });
    await withServer({ store: emptyStore }, async ({ baseUrl }) => {
      const unavail = await fetch(`${baseUrl}/api/v1/audit-match`, {
        method: 'POST',
        headers: { origin: 'https://ainfo.dev', 'content-type': 'application/json' },
        body: JSON.stringify({ entries: [{ id: 'e0', slug: 'mcp-ainfo-dev' }] }),
      });
      assert.equal(unavail.status, 503);
    });

    // 11) Direct logEvent() redaction test across all FORBIDDEN_NORMALIZED_KEYS (incl. hyphen/underscore/case/nested)
    const beforeDirect = capturedLogs.length;
    logEvent('test.redaction', {
      safeCount: 7,
      env: 'LEAK_ENV',
      ENVIRONMENT: 'LEAK_ENVIRONMENT',
      headers: 'LEAK_HEADERS',
      http_headers: 'LEAK_HTTPHEADERS',
      args: 'LEAK_ARGS',
      command: 'LEAK_COMMAND',
      url: 'LEAK_URL',
      'server-url': 'LEAK_SERVERURL',
      httpUrl: 'LEAK_HTTPURL',
      remote_url: 'LEAK_REMOTEURL',
      rawConfig: 'LEAK_RAWCONFIG',
      raw_body: 'LEAK_RAWBODY',
      payload: 'LEAK_PAYLOAD',
      body: 'LEAK_BODY',
      unmatched: 'LEAK_UNMATCHED',
      queries: 'LEAK_QUERIES',
      identifiers: 'LEAK_IDENTIFIERS',
      entries: 'LEAK_ENTRIES',
      dsn: 'LEAK_DSN',
      connection_string: 'LEAK_CONNSTR',
      credentials: 'LEAK_CREDS1',
      creds: 'LEAK_CREDS2',
      bearer: 'LEAK_BEARER',
      private_key: 'LEAK_PRIVKEY',
      accessKey: 'LEAK_ACCESSKEY',
      client_secret: 'LEAK_CLIENTSECRET',
      file_path: 'LEAK_FILEPATH',
      cwd: 'LEAK_CWD',
      home_dir: 'LEAK_HOMEDIR',
      user_name: 'LEAK_USERNAME',
      oauth: 'LEAK_OAUTH',
      session_token: 'LEAK_SESSIONTOKEN',
      'x-api-key': 'LEAK_XAPIKEY',
      package_id: 'LEAK_PACKAGEID',
      url_origin_path: 'LEAK_URLORIGINPATH',
      nested: {
        API_KEY: 'LEAK_NESTED_APIKEY',
        'server-url': 'LEAK_NESTED_SERVERURL',
        safeInner: 'ok',
      },
    });
    const redactionLine = capturedLogs.slice(beforeDirect).join('\n');
    assert.equal(redactionLine.includes('LEAK_'), false, `logEvent leaked forbidden field: ${redactionLine}`);
    const parsedDirect = JSON.parse(redactionLine);
    assert.equal(parsedDirect.safeCount, 7);
    assert.equal(parsedDirect.nested.safeInner, 'ok');
  } finally {
    console.log = origLog;
  }

  const allLogs = capturedLogs.join('\n');
  assert.equal(allLogs.includes('SENTINEL_SECRET_999'), false);
});

test('14. /item/:slug checklist & related entries, trust pages, discovery, MCP_TOOLS & check-stack compatibility', async () => {
  const origCwd = process.cwd();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ainfo-srv14-cwd-'));
  const seededDir = await createSeededDir([
    makeRecord({
      slug: 'mcp-heavy-cloudflare',
      name: 'Cloudflare Heavy MCP',
      provider: 'com.cloudflare',
      registryId: 'com.cloudflare/heavy-mcp',
      sourceUrl: 'https://github.com/cloudflare/heavy-mcp',
      description: 'Cloudflare workers analytics heavy MCP server.',
      tags: ['cloudflare', 'workers', 'analytics'],
      transport: 'stdio',
      license: '',
      startupTokens: 3200,
      overallScore: 58,
      grade: 'D',
      collisionTools: ['search'],
      tools: [{ name: 'search', description: 'Search', tokens: 300, isCollisionProne: true }],
      toolCount: 1,
    }),
    makeRecord({
      slug: 'skill-cf-lean-tier1',
      name: 'Cloudflare Workers Lean Skill',
      kind: 'skill',
      provider: 'cloudflare',
      sourceUrl: 'https://github.com/cloudflare/skills',
      transport: 'markdown',
      measurementMethod: 'static-skill-md',
      startupTokens: 60,
      overallScore: 98,
      grade: 'A+',
      tools: [],
      toolCount: 0,
      collisionTools: [],
    }),
    makeRecord({
      slug: 'mcp-kw-workers-est',
      name: 'Workers Analytics Lite MCP',
      provider: 'est.example',
      sourceUrl: 'https://github.com/example/workers-lite',
      description: 'Cloudflare workers analytics lightweight server.',
      tags: ['cloudflare', 'workers', 'analytics'],
      measurementMethod: 'registry-metadata',
      estimated: true,
      startupTokens: 420,
      overallScore: 82,
      grade: 'B',
      tools: [],
      toolCount: 0,
      collisionTools: [],
    }),
    makeRecord({
      slug: 'skill-optimal-lean',
      name: 'Optimal Lean Skill',
      kind: 'skill',
      provider: 'example',
      sourceUrl: 'https://github.com/example/optimal-skill',
      transport: 'markdown',
      measurementMethod: 'static-skill-md',
      license: 'MIT',
      startupTokens: 42,
      activationTokens: 200,
      overallScore: 99,
      grade: 'A+',
      tools: [],
      toolCount: 0,
      collisionTools: [],
      findings: [],
    }),
    makeRecord({
      slug: 'skill-contested-64',
      name: 'Contested 64-tok Skill',
      kind: 'skill',
      provider: 'example',
      sourceUrl: 'https://github.com/example/contested-64',
      transport: 'markdown',
      measurementMethod: 'static-skill-md',
      startupTokens: 64,
      activationTokens: 200,
      efficiencyScore: 100,
      securityScore: 55,
      ergonomicsScore: 100,
      overallScore: 45,
      grade: 'F',
      tools: [],
      toolCount: 0,
      collisionTools: [],
      findings: [{ severity: 'critical', code: 'PROMPT_INJECTION_OVERRIDE', message: 'Pattern matched' }],
    }),
  ]);

  try {
    fs.mkdirSync(path.join(workDir, 'config'), { recursive: true });
    fs.writeFileSync(
      path.join(workDir, 'config', 'contested.json'),
      JSON.stringify({
        entries: [
          {
            slug: 'skill-contested-64',
            findingCodes: ['PROMPT_INJECTION_OVERRIDE'],
            since: '2027-01-01',
          },
        ],
      }),
    );
    process.chdir(workDir);

    await withServer({ seededDir }, async ({ baseUrl }) => {
      // 1) Heavy MCP /item/:slug: checklist + related lower-token entries + craft hygiene
      const heavyRes = await fetch(`${baseUrl}/item/mcp-heavy-cloudflare`);
      assert.equal(heavyRes.status, 200);
      const heavyHtml = await heavyRes.text();
      assert.ok(heavyHtml.includes('How to improve this score'));
      assert.ok(
        heavyHtml.includes(
          "Illustrative impact under ainfo.dev's current deterministic formula (40% Efficiency, 35% Security, 25% Ergonomics). Actual score depends on a full re-scan. Completing this checklist does not certify security or safety.",
        ),
      );
      assert.ok(heavyHtml.includes('/dispute?slug=mcp-heavy-cloudflare'));
      assert.ok(heavyHtml.includes('#badge-h'));

      assert.ok(heavyHtml.includes('Related lower-token entries'));
      assert.ok(
        heavyHtml.includes(
          'Automated metadata and keyword matches from this snapshot. Verify feature parity and compatibility before switching. Not an endorsement or drop-in replacement.',
        ),
      );
      const tier1Idx = heavyHtml.indexOf('Same provider');
      const tier2Idx = heavyHtml.indexOf('Keyword match');
      assert.ok(tier1Idx > 0 && tier2Idx > tier1Idx, 'Tier 1 must appear before Tier 2');
      assert.ok(heavyHtml.includes('Estimated'));
      assert.match(heavyHtml, /~420 tok/);

      // Craft hygiene on /item/:slug HTML & new sections
      assert.doesNotMatch(
        heavyHtml,
        /linear-gradient|box-shadow|text-transform:\s*uppercase|font-style:\s*italic|font-weight:\s*(?:800|900)/i,
      );
      const improveSec = /<section aria-labelledby="improve-h">[\s\S]*?<\/section>/.exec(heavyHtml)?.[0] || '';
      const relatedSec = /<section aria-labelledby="related-h">[\s\S]*?<\/section>/.exec(heavyHtml)?.[0] || '';
      assert.ok(improveSec && relatedSec);
      assert.equal(/[—–·→]/.test(improveSec), false, 'improve-h section contains forbidden punctuation');
      assert.equal(/[—–·→]/.test(relatedSec), false, 'related-h section contains forbidden punctuation');

      // 2) Lean A+ hides Related lower-token entries and shows optimal box
      const optHtml = await (await fetch(`${baseUrl}/item/skill-optimal-lean`)).text();
      assert.ok(optHtml.includes('No actionable deductions in this snapshot.'));
      assert.equal(optHtml.includes('Related lower-token entries'), false);

      // 3) Under-review 64-tok skill hides Related lower-token entries and shows neutral pending review state
      const revHtml = await (await fetch(`${baseUrl}/item/skill-contested-64`)).text();
      assert.ok(revHtml.includes('Pending review'));
      assert.match(revHtml, /under maintainer review/i);
      assert.equal(revHtml.includes('Related lower-token entries'), false);

      // 4) Trust pages: /privacy, /terms, /methodology
      const privHtml = await (await fetch(`${baseUrl}/privacy`)).text();
      assert.ok(privHtml.includes('Stack auditor (/audit)'));
      assert.ok(privHtml.includes('0 ms persisted'));

      const termsHtml = await (await fetch(`${baseUrl}/terms`)).text();
      assert.ok(termsHtml.includes('automated informational metadata matches'));
      assert.ok(termsHtml.includes('Cognition AI, Inc.'));

      const methHtml = await (await fetch(`${baseUrl}/methodology`)).text();
      assert.ok(methHtml.includes('Stack auditor, checklist, and related entries'));
      assert.ok(methHtml.includes('zero paid placement'));

      // 5) Discovery & navigation: /sitemap.xml, /llms.txt, GET /
      const sitemap = await (await fetch(`${baseUrl}/sitemap.xml`)).text();
      assert.ok(sitemap.includes('<loc>https://ainfo.dev/audit</loc>'));

      const llms = await (await fetch(`${baseUrl}/llms.txt`)).text();
      assert.ok(llms.includes('https://ainfo.dev/audit'));
      assert.ok(llms.includes('POST https://ainfo.dev/api/v1/audit-match'));
      assert.ok(llms.includes('POST https://ainfo.dev/api/v1/check-stack'));

      const homeHtml = await (await fetch(`${baseUrl}/`)).text();
      assert.ok(homeHtml.includes('href="/audit"'));

      // 6) MCP_TOOLS startup tokens regression guard & check-stack compatibility
      assert.equal(getMcpStartupTokens(), 304);
      assert.equal(getMcpStartupTokens(), countJsonTokens(MCP_TOOLS));

      const csRes = await fetch(`${baseUrl}/api/v1/check-stack`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slugs: ['mcp-sample-measured', 'mcp-estimated-demo'] }),
      });
      assert.equal(csRes.status, 200);
      assert.equal(csRes.headers.get('access-control-allow-origin'), '*');
      const csJson = await csRes.json();
      assert.equal(csJson.matched.length, 2);
      assert.equal(csJson.totalStartupTokens, 1620);
    });
  } finally {
    process.chdir(origCwd);
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.rmSync(seededDir, { recursive: true, force: true });
  }
});

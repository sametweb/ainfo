import http from 'node:http';

import type { ExtensionKind } from '../types.js';
import { renderBadgeSvg } from './badge-svg.js';
import { CatalogStore } from './catalog-store.js';
import { handleMcpRequest } from './mcp-handler.js';
import { renderDetailHtml, renderHomeHtml } from './ui-html.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = '0.0.0.0';

function sendJson(res: http.ServerResponse, status: number, payload: unknown, cacheControl = 'public, max-age=60'): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id',
    'Cache-Control': cacheControl,
  });
  res.end(body);
}

function sendText(res: http.ServerResponse, status: number, contentType: string, body: string, cacheControl = 'public, max-age=300'): void {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': cacheControl,
  });
  res.end(body);
}

async function readBody(req: http.IncomingMessage, maxBytes = 256 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function start() {
  const store = new CatalogStore();
  await store.init();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'ainfo.dev'}`);
      const pathname = url.pathname;

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id',
        });
        res.end();
        return;
      }

      // 1. Health check
      if (pathname === '/api/v1/health' || pathname === '/healthz') {
        const m = store.getManifest();
        sendJson(res, 200, {
          ok: true,
          service: 'ainfo.dev',
          version: '1.0.0',
          snapshotVersion: m?.version || null,
          totalItems: m?.totalItems || 0,
          storage: process.env.GCS_BUCKET ? `gcs://${process.env.GCS_BUCKET}` : 'local-sqlite',
        }, 'no-store');
        return;
      }

      // 2. Ultra-Slim Remote MCP Endpoint (Streamable HTTP JSON-RPC 2.0)
      if (pathname === '/mcp') {
        if (req.method === 'GET') {
          sendJson(res, 200, {
            name: 'ainfo.dev Remote MCP',
            transport: 'streamable-http',
            endpoint: 'https://ainfo.dev/mcp',
            tools: ['ainfo_search', 'ainfo_get', 'ainfo_check_stack'],
            startupTokens: 280,
            grade: 'A+',
          });
          return;
        }
        if (req.method === 'POST') {
          const raw = await readBody(req);
          const parsed = JSON.parse(raw || '{}') as Record<string, unknown>;
          const rpcResp = handleMcpRequest(parsed, store);
          sendJson(res, 200, rpcResp, 'no-store');
          return;
        }
      }

      // 3. REST API
      if (pathname === '/api/v1/stats') {
        sendJson(res, 200, store.getManifest() || { error: 'Catalog not loaded' }, 'public, max-age=300');
        return;
      }

      if (pathname === '/api/v1/search') {
        const kindParam = url.searchParams.get('kind');
        const kind =
          kindParam === 'mcp' || kindParam === 'skill' || kindParam === 'plugin' || kindParam === 'agent'
            ? (kindParam as ExtensionKind)
            : undefined;
        const maxTokensRaw = url.searchParams.get('max_tokens');
        const minSecRaw = url.searchParams.get('min_security');
        const sortRaw = url.searchParams.get('sort');

        const data = store.search({
          q: url.searchParams.get('q') || undefined,
          kind,
          maxTokens: maxTokensRaw ? Number(maxTokensRaw) : undefined,
          minSecurity: minSecRaw ? Number(minSecRaw) : undefined,
          method: url.searchParams.get('method') || undefined,
          sort:
            sortRaw === 'bloated' || sortRaw === 'lean' || sortRaw === 'security'
              ? sortRaw
              : 'score',
          limit: Number(url.searchParams.get('limit') || 24),
          offset: Number(url.searchParams.get('offset') || 0),
        });
        sendJson(res, 200, data);
        return;
      }

      if (pathname.startsWith('/api/v1/items/')) {
        const slug = decodeURIComponent(pathname.slice('/api/v1/items/'.length));
        const item = store.getBySlug(slug);
        if (!item) {
          sendJson(res, 404, { error: 'Extension not found', slug });
          return;
        }
        sendJson(res, 200, item, 'public, max-age=300');
        return;
      }

      if (pathname === '/api/v1/check-stack' && req.method === 'POST') {
        const raw = await readBody(req);
        const body = JSON.parse(raw || '{}') as { slugs?: unknown };
        const slugs = Array.isArray(body.slugs) ? body.slugs.map((s) => String(s)) : [];
        sendJson(res, 200, store.checkStack(slugs), 'no-store');
        return;
      }

      // 4. Dynamic Shields-style SVG Badges
      if (pathname.startsWith('/badge/') && pathname.endsWith('.svg')) {
        const slug = decodeURIComponent(pathname.slice('/badge/'.length, -4));
        const rec = store.getBySlug(slug);
        sendText(res, 200, 'image/svg+xml; charset=utf-8', renderBadgeSvg(rec), 'public, max-age=1800');
        return;
      }

      // 5. Machine-readable llms.txt + SEO sitemap/robots
      if (pathname === '/llms.txt') {
        const m = store.getManifest();
        const txt = [
          '# ainfo.dev — AI Agent Extension Token-Tax & Security Registry',
          '',
          `Total audited extensions: ${m?.totalItems || 0} (MCPs, Agent Skills, Plugins, Subagents)`,
          '',
          '## Remote MCP Server (Streamable HTTP, Grade A+, <350 tokens)',
          'POST https://ainfo.dev/mcp',
          'Tools: ainfo_search, ainfo_get, ainfo_check_stack',
          '',
          '## Public REST API',
          '- GET https://ainfo.dev/api/v1/search?q=<query>&kind=<mcp|skill|plugin|agent>&max_tokens=<n>&min_security=<n>',
          '- GET https://ainfo.dev/api/v1/items/<slug>',
          '- POST https://ainfo.dev/api/v1/check-stack  {"slugs": ["..."]}',
          '- GET https://ainfo.dev/api/v1/stats',
          '- GET https://ainfo.dev/badge/<slug>.svg',
        ].join('\n');
        sendText(res, 200, 'text/plain; charset=utf-8', txt, 'public, max-age=600');
        return;
      }

      if (pathname === '/robots.txt') {
        sendText(res, 200, 'text/plain; charset=utf-8', 'User-agent: *\nAllow: /\nSitemap: https://ainfo.dev/sitemap.xml\n', 'public, max-age=3600');
        return;
      }

      if (pathname === '/sitemap.xml') {
        const slugs = store.listAllSlugs(1000);
        const urls = ['https://ainfo.dev/', ...slugs.map((s) => `https://ainfo.dev/item/${encodeURIComponent(s)}`)];
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
          .map((u) => `  <url><loc>${u}</loc></url>`)
          .join('\n')}\n</urlset>`;
        sendText(res, 200, 'application/xml; charset=utf-8', xml, 'public, max-age=3600');
        return;
      }

      // 6. SSR Web Pages
      if (pathname === '/' || pathname === '/index.html') {
        const top = store.search({ limit: 36, sort: 'score' }).items;
        sendText(res, 200, 'text/html; charset=utf-8', renderHomeHtml(store.getManifest(), top), 'public, max-age=120');
        return;
      }

      if (pathname.startsWith('/item/')) {
        const slug = decodeURIComponent(pathname.slice('/item/'.length));
        const item = store.getBySlug(slug);
        if (!item) {
          sendText(res, 404, 'text/html; charset=utf-8', '<h1>404 — Extension not found</h1><p><a href="/">Back to ainfo.dev</a></p>', 'no-store');
          return;
        }
        sendText(res, 200, 'text/html; charset=utf-8', renderDetailHtml(item), 'public, max-age=300');
        return;
      }

      sendText(res, 404, 'text/plain; charset=utf-8', 'Not Found', 'no-store');
    } catch (err) {
      console.error('[server] Error handling request:', err);
      sendJson(res, 500, { error: 'Internal Server Error' }, 'no-store');
    }
  });

  server.listen(PORT, HOST, () => {
    console.log(`[server] ainfo.dev listening on http://${HOST}:${PORT}`);
  });
}

start().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});

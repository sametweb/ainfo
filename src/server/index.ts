import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  ALLOWED_AUDIT_ENTRY_KEYS,
  hasForbiddenAuditKeys,
  MAX_AUDIT_ENTRIES,
  MAX_AUDIT_SERVER_BYTES,
  sanitizeServerDescriptor,
} from '../audit-sanitizer.js';
import {
  DEFAULT_CONTACT_EMAIL,
  GITHUB_REPO_URL,
  HEURISTIC_DISCLAIMER,
  LEGACY_GONE_PATHS,
  NON_AFFILIATION_NOTICE,
  RATE_LIMITS,
} from '../constants.js';
import { getMcpStartupTokens, MCP_TOOLS } from '../mcp-tools.js';
import {
  RELATED_LIMIT_AUDIT_ROW,
  RELATED_LIMIT_ITEM_PAGE,
  shouldShowRelatedLeaner,
} from '../recommendations.js';
import type { ExtensionKind, SanitizedAuditEntry } from '../types.js';
import { APP_JS } from './app-js.js';
import { AUDIT_JS } from './audit-js.js';
import { escapeXml, renderBadgeSvg, renderStatusBadgeSvg } from './badge-svg.js';
import { CatalogStore } from './catalog-store.js';
import { logEvent } from './logger.js';
import { handleMcpRequest } from './mcp-handler.js';
import { extractClientIp, RateLimiter, type RouteGroup } from './rate-limiter.js';
import { THEME_INIT_JS } from './theme-init-js.js';
import {
  renderAuditHtml,
  renderDetailHtml,
  renderDisputeHtml,
  renderHomeHtml,
  renderMethodologyHtml,
  renderPrivacyHtml,
  renderStatusHtml,
  renderTermsHtml,
  renderWaitlistStatusHtml,
  type SiteContext,
} from './ui-html.js';
import { WaitlistStore } from './waitlist-store.js';

export interface AppServerOptions {
  store?: CatalogStore;
  rateLimiter?: RateLimiter;
  waitlist?: WaitlistStore;
  trustProxy?: boolean;
  contactEmail?: string;
  postalAddress?: string;
  allowedOrigins?: string[];
  isProd?: boolean;
  port?: number;
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Payload too large');
  }
}

const HTML_CSP =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'";

function securityHeaders(
  req: http.IncomingMessage,
  kind: 'html' | 'json' | 'text' | 'svg' | 'js',
  isProd: boolean,
): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };

  if (isProd || req.headers['x-forwarded-proto'] === 'https') {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  if (kind === 'svg') {
    headers['Content-Security-Policy'] = SVG_CSP;
  } else {
    headers['X-Frame-Options'] = 'DENY';
    if (kind === 'html') {
      headers['Content-Security-Policy'] = HTML_CSP;
    }
  }

  return headers;
}

function sendJson(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  payload: unknown,
  isProd: boolean,
  options?: {
    cacheControl?: string;
    corsOrigin?: string | null;
    extraHeaders?: Record<string, string>;
  },
): void {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    ...securityHeaders(req, 'json', isProd),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': options?.cacheControl ?? 'public, max-age=60',
    ...options?.extraHeaders,
  };

  if (options?.corsOrigin !== null) {
    headers['Access-Control-Allow-Origin'] = options?.corsOrigin ?? '*';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Accept, Mcp-Session-Id';
  }

  res.writeHead(status, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

function sendBody(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  status: number,
  kind: 'html' | 'text' | 'svg' | 'js',
  contentType: string,
  body: string,
  isProd: boolean,
  options?: {
    cacheControl?: string;
    extraHeaders?: Record<string, string>;
    allowPublicCors?: boolean;
  },
): void {
  const headers: Record<string, string> = {
    ...securityHeaders(req, kind, isProd),
    'Content-Type': contentType,
    'Cache-Control': options?.cacheControl ?? 'public, max-age=300',
    ...options?.extraHeaders,
  };

  if (options?.allowPublicCors !== false && (kind === 'text' || kind === 'svg')) {
    headers['Access-Control-Allow-Origin'] = '*';
  }

  res.writeHead(status, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

async function readBody(req: http.IncomingMessage, maxBytes: number): Promise<string> {
  const rawLen = req.headers['content-length'];
  if (typeof rawLen === 'string' && rawLen.trim() !== '') {
    const parsedLen = Number(rawLen);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new PayloadTooLargeError();
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const onData = (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        req.off('data', onData);
        req.off('end', onEnd);
        req.off('error', onError);
        req.pause();
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(chunk);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString('utf8'));
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

function decodeSlugParam(raw: string): string {
  return decodeURIComponent(raw).trim();
}

export function createAppServer(options?: AppServerOptions): http.Server {
  const isProd = options?.isProd ?? process.env.NODE_ENV === 'production';
  const port = options?.port ?? Number(process.env.PORT || 8080);
  const trustProxy = options?.trustProxy ?? process.env.TRUST_PROXY === 'true';
  const contactEmail = options?.contactEmail ?? (process.env.CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL);
  const postalAddress = options?.postalAddress ?? (process.env.POSTAL_ADDRESS || '');

  const store = options?.store ?? new CatalogStore();
  if (!options?.store && !store.isReady()) {
    store.loadFromLocalSync();
  }

  const rateLimiter = options?.rateLimiter ?? new RateLimiter();
  const waitlist =
    options?.waitlist ??
    new WaitlistStore({
      postalAddress,
    });

  const explicitOrigins = options?.allowedOrigins !== undefined;
  const rawEnvOrigins = process.env.ORIGIN_ALLOWLIST || process.env.ALLOWED_ORIGINS;
  const envOrigins = rawEnvOrigins
    ? rawEnvOrigins
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : null;

  const allowedOriginSet = new Set<string>(
    options?.allowedOrigins ??
      envOrigins ?? [
        'https://ainfo.dev',
        'https://www.ainfo.dev',
        ...(isProd ? [] : [`http://localhost:${port}`, `http://127.0.0.1:${port}`]),
      ],
  );

  function isAllowedWaitlistOrigin(req: http.IncomingMessage): string | null {
    const originHeader = req.headers.origin;
    if (typeof originHeader !== 'string' || originHeader.trim() === '') return null;
    const origin = originHeader.trim();
    if (allowedOriginSet.has(origin)) return origin;

    if (!explicitOrigins && !envOrigins && !isProd && typeof req.headers.host === 'string') {
      const host = req.headers.host.trim();
      if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) && origin === `http://${host}`) {
        return origin;
      }
    }
    return null;
  }

  function buildSiteContext(): SiteContext {
    const status = store.getStatus();
    const manifest = store.getManifest();
    return {
      dataSource: status.dataSource,
      snapshotVersion: manifest?.version ?? null,
      generatedAt: manifest?.generatedAt ?? null,
      totalItems: manifest?.totalItems ?? 0,
      mcpStartupTokens: getMcpStartupTokens(),
      waitlistEnabled: waitlist.isEnabled(),
      contactEmail,
      postalAddress,
      githubRepoUrl: GITHUB_REPO_URL,
    };
  }

  function enforceRateLimit(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    routeGroup: RouteGroup,
    isBadge = false,
    corsOptions?: {
      corsOriginOverride?: string | null;
      extraCorsHeaders?: Record<string, string>;
    },
  ): { allowed: boolean; headers: Record<string, string> } {
    const rl = rateLimiter.checkRequest(routeGroup, req, trustProxy);
    const headers = rateLimiter.getHeaderMap(rl);
    if (!rl.allowed) {
      logEvent('ainfo.rate_limited', { routeGroup, limit: rl.limit });
      if (isBadge) {
        sendBody(
          req,
          res,
          429,
          'svg',
          'image/svg+xml; charset=utf-8',
          renderStatusBadgeSvg('rate limited', '#475569'),
          isProd,
          { cacheControl: 'no-store', extraHeaders: headers },
        );
      } else {
        const corsOrigin =
          corsOptions && 'corsOriginOverride' in corsOptions
            ? corsOptions.corsOriginOverride
            : routeGroup === 'waitlist'
              ? null
              : '*';
        sendJson(
          req,
          res,
          429,
          { error: 'Rate limit exceeded', retryAfterSeconds: rl.retryAfterSeconds },
          isProd,
          {
            cacheControl: 'no-store',
            corsOrigin,
            extraHeaders: { ...headers, ...corsOptions?.extraCorsHeaders },
          },
        );
      }
      return { allowed: false, headers };
    }
    return { allowed: true, headers };
  }

  function rejectMethodNotAllowed(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    allow: string,
    corsOrigin: string | null = '*',
  ): void {
    sendJson(req, res, 405, { error: 'Method Not Allowed' }, isProd, {
      cacheControl: 'no-store',
      corsOrigin,
      extraHeaders: { Allow: allow },
    });
  }

  return http.createServer(async (req, res) => {
    const reqStartMs = Date.now();
    let pathname = '/';
    try {
      let url: URL;
      try {
        url = new URL(req.url || '/', `http://${req.headers.host || 'ainfo.dev'}`);
      } catch {
        sendJson(req, res, 400, { error: 'Invalid request URL or Host header' }, isProd, {
          cacheControl: 'no-store',
        });
        return;
      }
      pathname = url.pathname;
      const method = (req.method || 'GET').toUpperCase();

      // 0. Waitlist strict Origin preflight & route handling (no ACAO: *)
      if (pathname === '/api/v1/waitlist') {
        if (method === 'OPTIONS') {
          const origin = isAllowedWaitlistOrigin(req);
          if (!origin) {
            sendJson(req, res, 403, { error: 'Origin not allowed' }, isProd, {
              cacheControl: 'no-store',
              corsOrigin: null,
            });
            return;
          }
          res.writeHead(204, {
            ...securityHeaders(req, 'json', isProd),
            'Access-Control-Allow-Origin': origin,
            Vary: 'Origin',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
          });
          res.end();
          return;
        }

        if (method !== 'POST') {
          rejectMethodNotAllowed(req, res, 'POST, OPTIONS', null);
          return;
        }

        const origin = isAllowedWaitlistOrigin(req);
        if (!origin) {
          sendJson(req, res, 403, { error: 'Origin not allowed' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: null,
          });
          return;
        }

        const rl = enforceRateLimit(req, res, 'waitlist');
        if (!rl.allowed) return;

        let raw: string;
        try {
          raw = await readBody(req, 4 * 1024);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(req, res, 413, { error: 'Payload too large' }, isProd, {
              cacheControl: 'no-store',
              corsOrigin: origin,
              extraHeaders: { ...rl.headers, Vary: 'Origin', Connection: 'close' },
            });
            return;
          }
          throw err;
        }

        const ct = String(req.headers['content-type'] || '').toLowerCase();
        if (!ct.includes('application/json')) {
          sendJson(req, res, 400, { error: 'Content-Type must be application/json' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: origin,
            extraHeaders: { ...rl.headers, Vary: 'Origin' },
          });
          return;
        }

        let body: Record<string, unknown>;
        try {
          const parsed = JSON.parse(raw || '{}');
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new SyntaxError('Expected JSON object');
          }
          body = parsed as Record<string, unknown>;
        } catch {
          sendJson(req, res, 400, { error: 'Invalid JSON body' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: origin,
            extraHeaders: { ...rl.headers, Vary: 'Origin' },
          });
          return;
        }

        const clientIp = extractClientIp(req, trustProxy);
        const submitRes = await waitlist.submit({
          email: body.email,
          useCase: body.useCase,
          consent: body.consent,
          website: body.website,
          clientIp,
        });

        if (submitRes.status === 200 && submitRes.telemetryStatus) {
          const source =
            body.source === 'detail' || body.source === 'methodology' ? body.source : 'home';
          logEvent('ainfo.waitlist_signup', {
            source,
            ...(typeof body.useCase === 'string' ? { useCase: body.useCase } : {}),
            status: submitRes.telemetryStatus,
          });
        }

        const jsonBody =
          submitRes.status === 200
            ? { ok: true, message: submitRes.message }
            : { error: submitRes.error };

        sendJson(req, res, submitRes.status, jsonBody, isProd, {
          cacheControl: 'no-store',
          corsOrigin: origin,
          extraHeaders: { ...rl.headers, Vary: 'Origin' },
        });
        return;
      }

      // 0b. Same-origin /api/v1/audit-match (no ACAO: *, fail-closed descriptor allowlist)
      if (pathname === '/api/v1/audit-match') {
        if (method === 'OPTIONS') {
          const origin = isAllowedWaitlistOrigin(req);
          if (!origin) {
            sendJson(req, res, 403, { error: 'Origin not allowed' }, isProd, {
              cacheControl: 'no-store',
              corsOrigin: null,
              extraHeaders: { Vary: 'Origin', 'Referrer-Policy': 'no-referrer' },
            });
            return;
          }
          res.writeHead(204, {
            ...securityHeaders(req, 'json', isProd),
            'Access-Control-Allow-Origin': origin,
            Vary: 'Origin',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'no-store',
          });
          res.end();
          return;
        }

        if (method !== 'POST') {
          sendJson(req, res, 405, { error: 'Method Not Allowed' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: null,
            extraHeaders: {
              Allow: 'POST, OPTIONS',
              Vary: 'Origin',
              'Referrer-Policy': 'no-referrer',
            },
          });
          return;
        }

        const origin = isAllowedWaitlistOrigin(req);
        if (!origin) {
          sendJson(req, res, 403, { error: 'Origin not allowed' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: null,
            extraHeaders: { Vary: 'Origin', 'Referrer-Policy': 'no-referrer' },
          });
          return;
        }

        const rl = enforceRateLimit(req, res, 'check-stack', false, {
          corsOriginOverride: origin,
          extraCorsHeaders: { Vary: 'Origin', 'Referrer-Policy': 'no-referrer' },
        });
        if (!rl.allowed) return;

        const auditHeaders = {
          ...rl.headers,
          Vary: 'Origin',
          'Referrer-Policy': 'no-referrer',
        };

        if (!store.isReady()) {
          sendJson(req, res, 503, { error: 'Catalog temporarily unavailable' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: origin,
            extraHeaders: auditHeaders,
          });
          return;
        }

        let raw: string;
        try {
          raw = await readBody(req, MAX_AUDIT_SERVER_BYTES);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(req, res, 413, { error: 'Payload too large' }, isProd, {
              cacheControl: 'no-store',
              corsOrigin: origin,
              extraHeaders: { ...auditHeaders, Connection: 'close' },
            });
            return;
          }
          throw err;
        }

        const ct = String(req.headers['content-type'] || '').toLowerCase();
        if (!ct.includes('application/json')) {
          sendJson(req, res, 400, { error: 'Content-Type must be application/json' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: origin,
            extraHeaders: auditHeaders,
          });
          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(raw || '{}');
        } catch {
          sendJson(req, res, 400, { error: 'Invalid JSON body' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: origin,
            extraHeaders: auditHeaders,
          });
          return;
        }

        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          sendJson(req, res, 400, { error: 'Invalid JSON body' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: origin,
            extraHeaders: auditHeaders,
          });
          return;
        }

        if (hasForbiddenAuditKeys(parsed)) {
          sendJson(
            req,
            res,
            400,
            {
              error:
                'Raw configuration objects or credential fields are not accepted. Send sanitized descriptors only.',
            },
            isProd,
            {
              cacheControl: 'no-store',
              corsOrigin: origin,
              extraHeaders: auditHeaders,
            },
          );
          return;
        }

        const bodyObj = parsed as Record<string, unknown>;
        for (const k of Object.keys(bodyObj)) {
          if (k !== 'entries' && k !== 'contextWindow') {
            sendJson(
              req,
              res,
              400,
              {
                error:
                  'Raw configuration objects or credential fields are not accepted. Send sanitized descriptors only.',
              },
              isProd,
              {
                cacheControl: 'no-store',
                corsOrigin: origin,
                extraHeaders: auditHeaders,
              },
            );
            return;
          }
        }

        let contextWindow: 128000 | 200000 | 1000000 = 200000;
        if (bodyObj.contextWindow !== undefined) {
          if (
            bodyObj.contextWindow !== 128000 &&
            bodyObj.contextWindow !== 200000 &&
            bodyObj.contextWindow !== 1000000
          ) {
            sendJson(
              req,
              res,
              400,
              { error: 'contextWindow must be 128000, 200000, or 1000000.' },
              isProd,
              {
                cacheControl: 'no-store',
                corsOrigin: origin,
                extraHeaders: auditHeaders,
              },
            );
            return;
          }
          contextWindow = bodyObj.contextWindow;
        }

        if (
          !Array.isArray(bodyObj.entries) ||
          bodyObj.entries.length < 1 ||
          bodyObj.entries.length > MAX_AUDIT_ENTRIES
        ) {
          sendJson(
            req,
            res,
            400,
            { error: `Provide between 1 and ${MAX_AUDIT_ENTRIES} sanitized entries.` },
            isProd,
            {
              cacheControl: 'no-store',
              corsOrigin: origin,
              extraHeaders: auditHeaders,
            },
          );
          return;
        }

        const allowedEntryKeySet = new Set<string>(ALLOWED_AUDIT_ENTRY_KEYS);
        const sanitizedEntries: SanitizedAuditEntry[] = [];
        for (const rawEntry of bodyObj.entries) {
          if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
            sendJson(
              req,
              res,
              400,
              {
                error:
                  'Raw configuration objects or credential fields are not accepted. Send sanitized descriptors only.',
              },
              isProd,
              {
                cacheControl: 'no-store',
                corsOrigin: origin,
                extraHeaders: auditHeaders,
              },
            );
            return;
          }
          for (const ek of Object.keys(rawEntry as Record<string, unknown>)) {
            if (!allowedEntryKeySet.has(ek)) {
              sendJson(
                req,
                res,
                400,
                {
                  error:
                    'Raw configuration objects or credential fields are not accepted. Send sanitized descriptors only.',
                },
                isProd,
                {
                  cacheControl: 'no-store',
                  corsOrigin: origin,
                  extraHeaders: auditHeaders,
                },
              );
              return;
            }
          }
          const { entry } = sanitizeServerDescriptor(rawEntry);
          if (entry) {
            sanitizedEntries.push(entry);
          }
        }

        if (sanitizedEntries.length === 0) {
          sendJson(req, res, 400, { error: 'No valid sanitized descriptors found.' }, isProd, {
            cacheControl: 'no-store',
            corsOrigin: origin,
            extraHeaders: auditHeaders,
          });
          return;
        }

        const result = store.matchConfigEntries(sanitizedEntries, {
          contextWindow,
          relatedLimit: RELATED_LIMIT_AUDIT_ROW,
        });

        let exactCount = 0;
        let urlCount = 0;
        let packageCount = 0;
        for (const m of result.matched) {
          if (m.confidence === 'exact') exactCount++;
          else if (m.confidence === 'url') urlCount++;
          else if (m.confidence === 'package') packageCount++;
        }

        logEvent('ainfo.audit_run', {
          route: 'audit',
          entryCount: sanitizedEntries.length,
          exactCount,
          urlCount,
          packageCount,
          fuzzyCount: result.fuzzy.length,
          unmatchedCount: result.unmatched.length,
          collisionCount: result.collisions.length,
          hasEstimated: result.hasEstimated,
          stackGrade: result.stackGrade,
          contextWindow,
          durationMs: Date.now() - reqStartMs,
        });

        sendJson(req, res, 200, result, isProd, {
          cacheControl: 'no-store',
          corsOrigin: origin,
          extraHeaders: auditHeaders,
        });
        return;
      }

      // Generic CORS preflight for public read API & /mcp
      if (method === 'OPTIONS') {
        res.writeHead(204, {
          ...securityHeaders(req, 'json', isProd),
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id',
        });
        res.end();
        return;
      }

      // 1. Health checks (exempt from rate limiting)
      if (pathname === '/api/v1/health' || pathname === '/healthz') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const m = store.getManifest();
        const st = store.getStatus();
        const ready = store.isReady();
        sendJson(
          req,
          res,
          ready ? 200 : 503,
          {
            ok: ready,
            service: 'ainfo.dev',
            version: '1.0.0',
            dataSource: st.dataSource,
            degraded: st.degraded,
            snapshotVersion: m?.version || null,
            totalItems: m?.totalItems || 0,
            lastSyncAt: st.lastSyncAt,
          },
          isProd,
          { cacheControl: 'no-store' },
        );
        return;
      }

      // 2. Remote MCP Endpoint (Streamable HTTP JSON-RPC 2.0)
      if (pathname === '/mcp') {
        if (method !== 'GET' && method !== 'POST') {
          rejectMethodNotAllowed(req, res, 'GET, POST, OPTIONS');
          return;
        }
        const rl = enforceRateLimit(req, res, 'mcp');
        if (!rl.allowed) return;

        if (method === 'GET') {
          const selfRec = store.getBySlug('mcp-ainfo-dev');
          sendJson(
            req,
            res,
            200,
            {
              name: 'ainfo.dev Remote MCP',
              transport: 'streamable-http',
              endpoint: 'https://ainfo.dev/mcp',
              tools: MCP_TOOLS.map((t) => t.name),
              startupTokens: getMcpStartupTokens(),
              grade: selfRec?.grade || 'A+',
              disclaimer: HEURISTIC_DISCLAIMER,
            },
            isProd,
            { extraHeaders: rl.headers },
          );
          return;
        }

        let raw: string;
        try {
          raw = await readBody(req, 64 * 1024);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(req, res, 413, { error: 'Payload too large' }, isProd, {
              cacheControl: 'no-store',
              extraHeaders: { ...rl.headers, Connection: 'close' },
            });
            return;
          }
          throw err;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(raw || '{}');
        } catch {
          sendJson(
            req,
            res,
            400,
            { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
            isProd,
            { cacheControl: 'no-store', extraHeaders: rl.headers },
          );
          return;
        }

        const rpcResp = handleMcpRequest(parsed, store);
        const rpcObj =
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
        const rpcMethod = typeof rpcObj?.method === 'string' ? rpcObj.method : 'invalid';
        const rpcParams =
          rpcObj?.params && typeof rpcObj.params === 'object' && !Array.isArray(rpcObj.params)
            ? (rpcObj.params as Record<string, unknown>)
            : null;
        const toolName = typeof rpcParams?.name === 'string' ? rpcParams.name : null;

        let callStatus: 'ok' | 'error' | 'not_found' = 'ok';
        if (rpcResp.body && 'error' in rpcResp.body) {
          callStatus = (rpcResp.body.error as { code?: number })?.code === -32601 ? 'not_found' : 'error';
        } else if (
          rpcResp.body &&
          (rpcResp.body.result as { isError?: boolean } | undefined)?.isError
        ) {
          callStatus = 'not_found';
        }

        logEvent('ainfo.mcp_call', {
          method: rpcMethod,
          toolName,
          status: callStatus,
        });

        if (rpcResp.status === 202 || rpcResp.body === null) {
          res.writeHead(202, {
            ...securityHeaders(req, 'json', isProd),
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id',
            'Cache-Control': 'no-store',
            ...rl.headers,
          });
          res.end();
          return;
        }

        sendJson(req, res, rpcResp.status, rpcResp.body, isProd, {
          cacheControl: 'no-store',
          extraHeaders: rl.headers,
        });
        return;
      }

      // 3. REST API
      if (pathname === '/api/v1/stats') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD, OPTIONS');
          return;
        }
        const rl = enforceRateLimit(req, res, 'search');
        if (!rl.allowed) return;

        if (!store.isReady()) {
          sendJson(req, res, 503, { error: 'Catalog temporarily unavailable' }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        sendJson(req, res, 200, store.getManifest(), isProd, {
          cacheControl: 'public, max-age=300',
          extraHeaders: rl.headers,
        });
        return;
      }

      if (pathname === '/api/v1/search') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD, OPTIONS');
          return;
        }
        const rl = enforceRateLimit(req, res, 'search');
        if (!rl.allowed) return;

        if (!store.isReady()) {
          sendJson(req, res, 503, { error: 'Catalog temporarily unavailable' }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        const kindParam = url.searchParams.get('kind');
        const kind =
          kindParam === 'mcp' || kindParam === 'skill' || kindParam === 'plugin' || kindParam === 'agent'
            ? (kindParam as ExtensionKind)
            : undefined;
        const maxTokensRaw = url.searchParams.get('max_tokens');
        const minSecRaw = url.searchParams.get('min_security');
        const sortRaw = url.searchParams.get('sort');
        const sort =
          sortRaw === 'notable' || sortRaw === 'bloated' || sortRaw === 'lean' || sortRaw === 'security'
            ? sortRaw
            : 'score';
        const limitRaw = url.searchParams.get('limit');
        const offsetRaw = url.searchParams.get('offset');
        const q = url.searchParams.get('q') || undefined;

        const data = store.search({
          q,
          kind,
          maxTokens: maxTokensRaw !== null && maxTokensRaw !== '' ? Number(maxTokensRaw) : undefined,
          minSecurity: minSecRaw !== null && minSecRaw !== '' ? Number(minSecRaw) : undefined,
          method: url.searchParams.get('method') || undefined,
          sort,
          limit: limitRaw !== null && limitRaw !== '' ? Number(limitRaw) : 24,
          offset: offsetRaw !== null && offsetRaw !== '' ? Number(offsetRaw) : 0,
        });

        logEvent('ainfo.search', {
          route: 'api',
          hasQuery: Boolean(q && q.trim()),
          kind: kind ?? 'all',
          sort,
          resultCount: data.items.length,
          durationMs: Date.now() - reqStartMs,
        });

        sendJson(
          req,
          res,
          200,
          {
            ...data,
            _meta: {
              disclaimer: HEURISTIC_DISCLAIMER,
              untrustedDataWarning: true,
            },
          },
          isProd,
          { extraHeaders: rl.headers },
        );
        return;
      }

      if (pathname.startsWith('/api/v1/items/')) {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD, OPTIONS');
          return;
        }
        const rl = enforceRateLimit(req, res, 'search');
        if (!rl.allowed) return;

        let slug: string;
        try {
          slug = decodeSlugParam(pathname.slice('/api/v1/items/'.length));
        } catch {
          sendJson(req, res, 400, { error: 'Invalid URL encoding' }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        if (!slug || slug.length > 120) {
          sendJson(req, res, 400, { error: 'Invalid slug' }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        if (store.isSlugOptedOut(slug)) {
          sendJson(req, res, 410, { error: 'Removed at maintainer request', slug }, isProd, {
            cacheControl: 'public, max-age=300',
            extraHeaders: rl.headers,
          });
          return;
        }

        if (!store.isReady()) {
          sendJson(req, res, 503, { error: 'Catalog temporarily unavailable' }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        const item = store.getBySlug(slug);
        if (!item) {
          sendJson(req, res, 404, { error: 'Extension not found', slug }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        logEvent('ainfo.item_view', {
          slug: item.slug,
          kind: item.kind,
          grade: item.grade,
          measurementMethod: item.measurementMethod,
          estimated: item.estimated,
          contested: Boolean(item.reviewStatus),
        });

        sendJson(
          req,
          res,
          200,
          {
            ...item,
            _meta: {
              disclaimer: HEURISTIC_DISCLAIMER,
              untrustedDataWarning: true,
            },
          },
          isProd,
          { cacheControl: 'public, max-age=300', extraHeaders: rl.headers },
        );
        return;
      }

      if (pathname === '/api/v1/check-stack') {
        if (method !== 'POST') {
          rejectMethodNotAllowed(req, res, 'POST, OPTIONS');
          return;
        }
        const rl = enforceRateLimit(req, res, 'check-stack');
        if (!rl.allowed) return;

        if (!store.isReady()) {
          sendJson(req, res, 503, { error: 'Catalog temporarily unavailable' }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        let raw: string;
        try {
          raw = await readBody(req, 64 * 1024);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            sendJson(req, res, 413, { error: 'Payload too large' }, isProd, {
              cacheControl: 'no-store',
              extraHeaders: { ...rl.headers, Connection: 'close' },
            });
            return;
          }
          throw err;
        }

        let body: { slugs?: unknown };
        try {
          const parsed = JSON.parse(raw || '{}');
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new SyntaxError('Expected JSON object');
          }
          body = parsed as { slugs?: unknown };
        } catch {
          sendJson(req, res, 400, { error: 'Invalid JSON body' }, isProd, {
            cacheControl: 'no-store',
            extraHeaders: rl.headers,
          });
          return;
        }

        const slugs = Array.isArray(body.slugs) ? body.slugs : [];
        const result = store.checkStack(slugs);

        logEvent('ainfo.stack_check', {
          route: 'api',
          requestedCount: slugs.length,
          matchedCount: result.matched.length,
          collisionCount: result.collisions.length,
          stackGrade: result.stackGrade,
        });

        sendJson(req, res, 200, result, isProd, {
          cacheControl: 'no-store',
          extraHeaders: rl.headers,
        });
        return;
      }

      // 4. Dynamic Shields-style SVG Badges (no X-Frame-Options!)
      if (pathname.startsWith('/badge/') && pathname.endsWith('.svg')) {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD, OPTIONS');
          return;
        }
        const rl = enforceRateLimit(req, res, 'badge', true);
        if (!rl.allowed) return;

        let slug: string;
        try {
          slug = decodeSlugParam(pathname.slice('/badge/'.length, -4));
        } catch {
          sendBody(
            req,
            res,
            400,
            'svg',
            'image/svg+xml; charset=utf-8',
            renderStatusBadgeSvg('invalid slug'),
            isProd,
            { cacheControl: 'no-store', extraHeaders: rl.headers },
          );
          return;
        }

        if (!slug || slug.length > 120) {
          sendBody(
            req,
            res,
            400,
            'svg',
            'image/svg+xml; charset=utf-8',
            renderStatusBadgeSvg('invalid slug'),
            isProd,
            { cacheControl: 'no-store', extraHeaders: rl.headers },
          );
          return;
        }

        const rec = store.isSlugOptedOut(slug) ? null : store.getBySlug(slug);
        logEvent('ainfo.badge_render', {
          slug,
          found: Boolean(rec),
          grade: rec?.grade ?? null,
          estimated: rec?.estimated ?? false,
        });

        sendBody(req, res, 200, 'svg', 'image/svg+xml; charset=utf-8', renderBadgeSvg(rec), isProd, {
          cacheControl: rec ? 'public, max-age=1800, stale-while-revalidate=86400' : 'public, max-age=300',
          extraHeaders: rl.headers,
        });
        return;
      }

      // 5. Client-side CSP-safe scripts
      if (pathname === '/theme-init.js') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        sendBody(req, res, 200, 'js', 'application/javascript; charset=utf-8', THEME_INIT_JS, isProd, {
          cacheControl: 'public, max-age=3600',
        });
        return;
      }

      if (pathname === '/app.js') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        sendBody(req, res, 200, 'js', 'application/javascript; charset=utf-8', APP_JS, isProd, {
          cacheControl: 'public, max-age=3600',
        });
        return;
      }

      if (pathname === '/audit.js') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        sendBody(req, res, 200, 'js', 'application/javascript; charset=utf-8', AUDIT_JS, isProd, {
          cacheControl: 'public, max-age=3600',
        });
        return;
      }

      // 6. Machine-readable llms.txt + SEO robots.txt + sitemap.xml
      if (pathname === '/llms.txt') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const m = store.getManifest();
        const mcpTokens = getMcpStartupTokens();
        const txt = [
          '# ainfo.dev — Token-Tax & Static Security Heuristic Registry',
          '',
          `Total indexed extensions: ${m?.totalItems || 0} (MCPs, Agent Skills, Plugins, Subagents)`,
          `Remote MCP startup tokens (o200k_base): ${mcpTokens} tokens`,
          '',
          '## Remote MCP Server (Streamable HTTP)',
          'POST https://ainfo.dev/mcp',
          `Tools: ${MCP_TOOLS.map((t) => t.name).join(', ')}`,
          '',
          '## Stack Auditor (Web UI)',
          '- https://ainfo.dev/audit (client-side secret stripping in volatile browser memory before explicit submission)',
          `- POST https://ainfo.dev/api/v1/audit-match (same-origin browser endpoint only; sanitized descriptors only, max ${MAX_AUDIT_ENTRIES} entries, max 32 KB; CLI callers should use POST https://ainfo.dev/api/v1/check-stack)`,
          '',
          '## Public REST API',
          '- GET https://ainfo.dev/api/v1/search?q=<query>&kind=<mcp|skill|plugin|agent>&max_tokens=<n>&min_security=<n>',
          '- GET https://ainfo.dev/api/v1/items/<slug>',
          '- POST https://ainfo.dev/api/v1/check-stack  {"slugs": ["..."]}',
          '- GET https://ainfo.dev/api/v1/stats',
          '- GET https://ainfo.dev/badge/<slug>.svg',
          '',
          '## Methodology, Legal & Disputes',
          '- Methodology: https://ainfo.dev/methodology',
          '- Dispute / Re-scan / Opt-Out: https://ainfo.dev/dispute',
          '- Terms & Disclaimers: https://ainfo.dev/terms',
          '- Privacy Policy: https://ainfo.dev/privacy',
          '',
          '## Rate Limits (Per IP HMAC Key)',
          `- Search / Items / Stats: ${RATE_LIMITS.searchPerMin} req/min`,
          `- Stack Check / Audit Match: ${RATE_LIMITS.checkStackPerMin} req/min`,
          `- Remote MCP: ${RATE_LIMITS.mcpPerMin} req/min`,
          `- SVG Badges: ${RATE_LIMITS.badgePerMin} req/min`,
          '',
          '## Disclaimers & Terms',
          `- ${HEURISTIC_DISCLAIMER}`,
          '- Upstream third-party repository metadata and excerpts may not be resold or redistributed as a commercial dataset; see https://ainfo.dev/terms.',
          `- ${NON_AFFILIATION_NOTICE}`,
        ].join('\n');
        sendBody(req, res, 200, 'text', 'text/plain; charset=utf-8', txt, isProd, {
          cacheControl: 'public, max-age=600',
        });
        return;
      }

      if (pathname === '/robots.txt') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const robots = [
          'User-agent: *',
          'Allow: /',
          'Disallow: /api/v1/waitlist',
          'Disallow: /waitlist/',
          'Sitemap: https://ainfo.dev/sitemap.xml',
          '',
        ].join('\n');
        sendBody(req, res, 200, 'text', 'text/plain; charset=utf-8', robots, isProd, {
          cacheControl: 'public, max-age=3600',
        });
        return;
      }

      if (pathname === '/sitemap.xml') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const manifest = store.getManifest();
        const lastmod = manifest?.generatedAt ? manifest.generatedAt.slice(0, 10) : null;
        const slugs = store.listAllSlugs(5000);
        const urls = [
          'https://ainfo.dev/',
          'https://ainfo.dev/audit',
          'https://ainfo.dev/methodology',
          'https://ainfo.dev/dispute',
          'https://ainfo.dev/privacy',
          'https://ainfo.dev/terms',
          ...slugs.map((s) => `https://ainfo.dev/item/${encodeURIComponent(s)}`),
        ];
        const lastmodTag = lastmod ? `<lastmod>${escapeXml(lastmod)}</lastmod>` : '';
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
          .map((u) => `  <url><loc>${escapeXml(u)}</loc>${lastmodTag}</url>`)
          .join('\n')}\n</urlset>`;
        sendBody(req, res, 200, 'text', 'application/xml; charset=utf-8', xml, isProd, {
          cacheControl: 'public, max-age=3600',
        });
        return;
      }

      // 7. Legacy cutover & canonical redirects
      if (pathname === '/index.html') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        res.writeHead(301, {
          ...securityHeaders(req, 'html', isProd),
          Location: '/',
          'Cache-Control': 'public, max-age=86400',
        });
        res.end();
        return;
      }

      if (pathname.startsWith('/item/') && pathname.endsWith('/') && pathname.length > '/item/'.length) {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        res.writeHead(301, {
          ...securityHeaders(req, 'html', isProd),
          Location: pathname.slice(0, -1),
          'Cache-Control': 'public, max-age=86400',
        });
        res.end();
        return;
      }

      if (LEGACY_GONE_PATHS.has(pathname) || /^\/[^/]+\.html$/i.test(pathname)) {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        if (/\.(js|css)$/i.test(pathname)) {
          sendBody(
            req,
            res,
            410,
            'text',
            'text/plain; charset=utf-8',
            '410 Gone — This legacy static asset has been retired. Visit https://ainfo.dev/',
            isProd,
            { cacheControl: 'public, max-age=86400' },
          );
          return;
        }

        const ctx = buildSiteContext();
        sendBody(
          req,
          res,
          410,
          'html',
          'text/html; charset=utf-8',
          renderStatusHtml({
            status: 410,
            title: 'This page has been retired',
            message:
              'ainfo.dev previously hosted static LLM comparison articles and has moved to a token-tax and static security registry for MCP servers, skills, plugins, and subagents.',
            ctaHref: '/',
            ctaLabel: 'Browse registry',
            secondaryHref: '/methodology',
            secondaryLabel: 'Read methodology',
            ctx,
          }),
          isProd,
          { cacheControl: 'public, max-age=86400' },
        );
        return;
      }

      // 8. Legal, Trust, Auditor & Waitlist Landing Pages
      if (pathname === '/audit') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        logEvent('ainfo.legal_page_view', { page: 'audit' });
        sendBody(
          req,
          res,
          200,
          'html',
          'text/html; charset=utf-8',
          renderAuditHtml(buildSiteContext()),
          isProd,
          {
            cacheControl: 'no-store',
            extraHeaders: {
              'Referrer-Policy': 'no-referrer',
              'Permissions-Policy': 'clipboard-read=()',
            },
          },
        );
        return;
      }

      if (pathname === '/methodology') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        logEvent('ainfo.legal_page_view', { page: 'methodology' });
        sendBody(req, res, 200, 'html', 'text/html; charset=utf-8', renderMethodologyHtml(buildSiteContext()), isProd, {
          cacheControl: 'public, max-age=300',
        });
        return;
      }

      if (pathname === '/dispute') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        logEvent('ainfo.legal_page_view', { page: 'dispute' });
        const prefill = {
          slug: url.searchParams.get('slug') || undefined,
          version: url.searchParams.get('version') || undefined,
          source: url.searchParams.get('source') || undefined,
        };
        sendBody(
          req,
          res,
          200,
          'html',
          'text/html; charset=utf-8',
          renderDisputeHtml(buildSiteContext(), prefill),
          isProd,
          { cacheControl: 'public, max-age=300' },
        );
        return;
      }

      if (pathname === '/privacy') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        logEvent('ainfo.legal_page_view', { page: 'privacy' });
        sendBody(req, res, 200, 'html', 'text/html; charset=utf-8', renderPrivacyHtml(buildSiteContext()), isProd, {
          cacheControl: 'public, max-age=300',
        });
        return;
      }

      if (pathname === '/terms') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        logEvent('ainfo.legal_page_view', { page: 'terms' });
        sendBody(req, res, 200, 'html', 'text/html; charset=utf-8', renderTermsHtml(buildSiteContext()), isProd, {
          cacheControl: 'public, max-age=300',
        });
        return;
      }

      if (pathname === '/waitlist/confirm') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const rawToken = url.searchParams.get('token') || '';
        const outcome = await waitlist.confirmToken(rawToken);
        logEvent('ainfo.waitlist_confirm', {
          status: outcome === 'confirmed' ? 'confirmed' : 'invalid_or_expired',
        });
        const ctx = buildSiteContext();
        const httpStatus = outcome === 'confirmed' ? 200 : outcome === 'expired' ? 410 : 400;
        const kind =
          outcome === 'confirmed'
            ? 'confirmed'
            : outcome === 'expired'
              ? 'confirm-expired'
              : 'confirm-invalid';
        sendBody(
          req,
          res,
          httpStatus,
          'html',
          'text/html; charset=utf-8',
          renderWaitlistStatusHtml({ kind, ctx }),
          isProd,
          { cacheControl: 'no-store' },
        );
        return;
      }

      if (pathname === '/waitlist/unsubscribe') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const rawToken = url.searchParams.get('token') || '';
        const outcome = await waitlist.unsubscribeToken(rawToken);
        logEvent('ainfo.waitlist_unsubscribe', {
          status: outcome === 'unsubscribed' ? 'unsubscribed' : 'invalid_or_expired',
        });
        const ctx = buildSiteContext();
        const httpStatus = outcome === 'unsubscribed' ? 200 : 400;
        const kind = outcome === 'unsubscribed' ? 'unsubscribed' : 'unsubscribe-invalid';
        sendBody(
          req,
          res,
          httpStatus,
          'html',
          'text/html; charset=utf-8',
          renderWaitlistStatusHtml({ kind, ctx }),
          isProd,
          { cacheControl: 'no-store' },
        );
        return;
      }

      // 9. SSR Home & Item Detail Pages
      if (pathname === '/') {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const ctx = buildSiteContext();
        if (!store.isReady()) {
          sendBody(
            req,
            res,
            503,
            'html',
            'text/html; charset=utf-8',
            renderStatusHtml({
              status: 503,
              title: 'Catalog snapshot unavailable',
              message: 'ainfo.dev is temporarily unable to load the extension catalog snapshot. Retry shortly.',
              ctaHref: '/',
              ctaLabel: 'Retry',
              secondaryHref: '/methodology',
              secondaryLabel: 'Read methodology',
              ctx,
            }),
            isProd,
            { cacheControl: 'no-store' },
          );
          return;
        }
        const top = store.search({ limit: 36, sort: 'notable' }).items;
        sendBody(
          req,
          res,
          200,
          'html',
          'text/html; charset=utf-8',
          renderHomeHtml(store.getManifest(), top, ctx),
          isProd,
          { cacheControl: 'public, max-age=120' },
        );
        return;
      }

      if (pathname.startsWith('/item/')) {
        if (method !== 'GET' && method !== 'HEAD') {
          rejectMethodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        const ctx = buildSiteContext();
        let slug: string;
        try {
          slug = decodeSlugParam(pathname.slice('/item/'.length));
        } catch {
          sendBody(
            req,
            res,
            400,
            'html',
            'text/html; charset=utf-8',
            renderStatusHtml({
              status: 400,
              title: 'Invalid extension URL',
              message: 'The requested URL contains malformed percent-encoding.',
              ctaHref: '/',
              ctaLabel: 'Search registry',
              ctx,
            }),
            isProd,
            { cacheControl: 'no-store' },
          );
          return;
        }

        if (!slug || slug.length > 120) {
          sendBody(
            req,
            res,
            404,
            'html',
            'text/html; charset=utf-8',
            renderStatusHtml({
              status: 404,
              title: 'Extension not found',
              message: 'We could not find that extension in the current snapshot. Search by name, provider, or tool.',
              ctaHref: '/',
              ctaLabel: 'Search registry',
              secondaryHref: '/methodology',
              secondaryLabel: 'Read methodology',
              ctx,
            }),
            isProd,
            { cacheControl: 'no-store' },
          );
          return;
        }

        if (store.isSlugOptedOut(slug)) {
          sendBody(
            req,
            res,
            410,
            'html',
            'text/html; charset=utf-8',
            renderStatusHtml({
              status: 410,
              title: 'Removed at maintainer request',
              message: "This extension entry is no longer listed in the ainfo.dev registry at the maintainer's request.",
              ctaHref: '/',
              ctaLabel: 'Browse registry',
              secondaryHref: '/dispute',
              secondaryLabel: 'Dispute / Opt-Out policy',
              ctx,
            }),
            isProd,
            { cacheControl: 'public, max-age=300' },
          );
          return;
        }

        if (!store.isReady()) {
          sendBody(
            req,
            res,
            503,
            'html',
            'text/html; charset=utf-8',
            renderStatusHtml({
              status: 503,
              title: 'Catalog snapshot unavailable',
              message: 'ainfo.dev is temporarily unable to load the extension catalog snapshot. Retry shortly.',
              ctaHref: '/',
              ctaLabel: 'Retry',
              secondaryHref: '/methodology',
              secondaryLabel: 'Read methodology',
              ctx,
            }),
            isProd,
            { cacheControl: 'no-store' },
          );
          return;
        }

        const item = store.getBySlug(slug);
        if (!item) {
          sendBody(
            req,
            res,
            404,
            'html',
            'text/html; charset=utf-8',
            renderStatusHtml({
              status: 404,
              title: 'Extension not found',
              message: 'We could not find that extension in the current snapshot. Search by name, provider, or tool.',
              ctaHref: '/',
              ctaLabel: 'Search registry',
              secondaryHref: '/methodology',
              secondaryLabel: 'Read methodology',
              ctx,
            }),
            isProd,
            { cacheControl: 'no-store' },
          );
          return;
        }

        logEvent('ainfo.item_view', {
          slug: item.slug,
          kind: item.kind,
          grade: item.grade,
          measurementMethod: item.measurementMethod,
          estimated: item.estimated,
          contested: Boolean(item.reviewStatus),
        });

        const related = shouldShowRelatedLeaner(item)
          ? store.findRelatedLeaner(item, RELATED_LIMIT_ITEM_PAGE)
          : [];

        sendBody(req, res, 200, 'html', 'text/html; charset=utf-8', renderDetailHtml(item, ctx, related), isProd, {
          cacheControl: 'public, max-age=300',
        });
        return;
      }

      // 10. 404 fallback
      if (pathname.startsWith('/api/')) {
        sendJson(req, res, 404, { error: 'Not Found' }, isProd, { cacheControl: 'no-store' });
        return;
      }

      sendBody(
        req,
        res,
        404,
        'html',
        'text/html; charset=utf-8',
        renderStatusHtml({
          status: 404,
          title: 'Page not found',
          message: 'We could not find that page on ainfo.dev. Search the registry or read our methodology.',
          ctaHref: '/',
          ctaLabel: 'Search registry',
          secondaryHref: '/methodology',
          secondaryLabel: 'Read methodology',
          ctx: buildSiteContext(),
        }),
        isProd,
        { cacheControl: 'no-store' },
      );
    } catch (err) {
      logEvent('ainfo.server_error', {
        path: pathname,
        message:
          pathname === '/api/v1/audit-match'
            ? 'Audit match handler error'
            : err instanceof Error
              ? err.message
              : 'Internal Server Error',
      });
      if (!res.headersSent) {
        const isAuditMatch = pathname === '/api/v1/audit-match';
        sendJson(req, res, 500, { error: 'Internal Server Error' }, isProd, {
          cacheControl: 'no-store',
          corsOrigin: isAuditMatch ? null : '*',
          ...(isAuditMatch
            ? { extraHeaders: { Vary: 'Origin', 'Referrer-Policy': 'no-referrer' } }
            : {}),
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });
}

async function start(): Promise<void> {
  const port = Number(process.env.PORT || 8080);
  const host = '0.0.0.0';
  const store = new CatalogStore();
  await store.init();

  const server = createAppServer({ store, port });
  server.listen(port, host, () => {
    logEvent('ainfo.server_started', {
      port,
      dataSource: store.getStatus().dataSource,
      totalItems: store.getManifest()?.totalItems ?? 0,
    });
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logEvent('ainfo.server_shutdown', { signal });
    const forceTimer = setTimeout(() => {
      store.close();
      process.exit(0);
    }, 5_000);
    forceTimer.unref();

    server.close(() => {
      clearTimeout(forceTimer);
      store.close();
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

const isMainModule =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  start().catch((err) => {
    logEvent('ainfo.server_fatal', {
      message: err instanceof Error ? err.message : 'Fatal startup error',
    });
    process.exit(1);
  });
}

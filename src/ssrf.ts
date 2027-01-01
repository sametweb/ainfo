import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';

import { getCrawlerUserAgent } from './constants.js';

export type LookupAddress = { address: string; family: number };
export type LookupFn = (hostname: string) => Promise<LookupAddress[]>;

export interface SafeFetchInit extends RequestInit {
  maxRedirects?: number;
  maxBytes?: number;
  timeoutMs?: number;
  lookupFn?: LookupFn;
  fetchFn?: typeof fetch;
}

const defaultLookup: LookupFn = async (hostname: string) => {
  const res = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  return res.map((entry) => ({ address: entry.address, family: entry.family }));
};

function isPrivateIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function parseIpv6ToWords(ip: string): number[] | null {
  const zoneIdx = ip.indexOf('%');
  const clean = (zoneIdx !== -1 ? ip.slice(0, zoneIdx) : ip).toLowerCase();

  let work = clean;
  let embeddedIpv4: number[] | null = null;
  const lastColon = work.lastIndexOf(':');
  if (lastColon !== -1 && work.slice(lastColon + 1).includes('.')) {
    const ipv4Part = work.slice(lastColon + 1);
    if (!net.isIPv4(ipv4Part)) return null;
    const octets = ipv4Part.split('.').map(Number);
    embeddedIpv4 = [(octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]];
    work = work.slice(0, lastColon);
    if (work === ':') work = '::';
  }

  const targetLen = embeddedIpv4 ? 6 : 8;
  const doubleColonParts = work.split('::');
  if (doubleColonParts.length > 2) return null;

  let words: number[] = [];
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = targetLen - (left.length + right.length);
    if (missing < 0) return null;
    const leftNums = left.map((h) => parseInt(h, 16));
    const rightNums = right.map((h) => parseInt(h, 16));
    if ([...leftNums, ...rightNums].some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) {
      return null;
    }
    words = [...leftNums, ...Array<number>(missing).fill(0), ...rightNums];
  } else {
    const parts = work ? work.split(':') : [];
    if (parts.length !== targetLen) return null;
    words = parts.map((h) => parseInt(h, 16));
    if (words.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null;
  }

  if (embeddedIpv4) {
    words.push(...embeddedIpv4);
  }
  return words.length === 8 ? words : null;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().replace(/^\[|\]$/g, '');
  if (!clean) return false;

  const zoneIdx = clean.indexOf('%');
  const withoutZone = zoneIdx !== -1 ? clean.slice(0, zoneIdx) : clean;

  if (net.isIPv4(withoutZone)) {
    const [a, b, c, d] = withoutZone.split('.').map(Number);
    return isPrivateIpv4Octets(a, b, c, d);
  }

  if (net.isIPv6(withoutZone)) {
    const words = parseIpv6ToWords(withoutZone);
    if (!words) return true;

    const allZeroExceptLast =
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      words[5] === 0;
    // :: (unspecified) and ::1 (loopback)
    if (allZeroExceptLast && words[6] === 0 && (words[7] === 0 || words[7] === 1)) {
      return true;
    }
    // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
    if (
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      (words[5] === 0xffff || words[5] === 0)
    ) {
      const a = (words[6] >> 8) & 0xff;
      const b = words[6] & 0xff;
      const c = (words[7] >> 8) & 0xff;
      const d = words[7] & 0xff;
      return isPrivateIpv4Octets(a, b, c, d);
    }
    // NAT64 well-known prefix 64:ff9b::/96 (and 64:ff9b:1::/48)
    if (
      words[0] === 0x0064 &&
      words[1] === 0xff9b &&
      ((words[2] === 0 && words[3] === 0 && words[4] === 0 && words[5] === 0) ||
        words[2] === 1)
    ) {
      return true;
    }
    // 6to4 2002::/16
    if (words[0] === 0x2002) return true;
    // Unique local fc00::/7
    if ((words[0] & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((words[0] & 0xffc0) === 0xfe80) return true;
    // Multicast ff00::/8
    if ((words[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return false;
}

export async function validateSafeUrl(
  rawUrl: string,
  lookupFn: LookupFn = defaultLookup,
): Promise<{ url: URL; addresses: string[] }> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`SSRF blocked: invalid URL "${rawUrl}"`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`SSRF blocked: unsupported scheme "${url.protocol}"`);
  }

  const host = url.hostname.trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (!host) {
    throw new Error('SSRF blocked: empty hostname');
  }

  if (net.isIP(host) !== 0) {
    throw new Error(`SSRF blocked: raw IP literal "${host}" is not allowed`);
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error(`SSRF blocked: reserved local hostname "${host}"`);
  }

  const resolved = await lookupFn(host);
  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`SSRF blocked: DNS lookup returned no addresses for "${host}"`);
  }

  const addresses: string[] = [];
  for (const entry of resolved) {
    const addr = (entry?.address || '').trim();
    if (!addr || net.isIP(addr) === 0 || isPrivateOrReservedIp(addr)) {
      throw new Error(`SSRF blocked: resolved private or invalid IP "${addr}" for "${host}"`);
    }
    addresses.push(addr);
  }

  return { url, addresses };
}

export async function readResponseWithCap(res: Response, maxBytes: number): Promise<string> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const len = Number(contentLengthHeader);
    if (Number.isFinite(len) && len > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Response body exceeded maxBytes cap (${len} > ${maxBytes})`);
    }
  }

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`Response body exceeded maxBytes cap (${buf.byteLength} > ${maxBytes})`);
    }
    return buf.toString('utf8');
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Response body exceeded maxBytes cap (> ${maxBytes} bytes)`);
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks, totalBytes).toString('utf8');
}

function normalizeHeaders(headersInit?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;
  const h = new Headers(headersInit);
  h.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/**
 * Performs an HTTP/HTTPS request pinned directly to the validated IP address from `validateSafeUrl()`
 * to eliminate DNS-rebinding TOCTOU while preserving Host header and TLS SNI.
 */
async function pinnedHttpRequest(
  url: URL,
  pinnedIp: string,
  init: RequestInit & { signal: AbortSignal },
): Promise<Response> {
  const pinnedFamily = net.isIP(pinnedIp);
  if (pinnedFamily !== 4 && pinnedFamily !== 6) {
    throw new Error(`SSRF blocked: invalid pinned IP "${pinnedIp}"`);
  }

  const method = (init.method || 'GET').toUpperCase();
  const headers = normalizeHeaders(init.headers);
  if (!Object.keys(headers).some((k) => k.toLowerCase() === 'host')) {
    headers.Host = url.host;
  }

  let bodyBuf: Buffer | null = null;
  if (init.body !== undefined && init.body !== null) {
    if (typeof init.body === 'string') {
      bodyBuf = Buffer.from(init.body, 'utf8');
    } else if (init.body instanceof Uint8Array) {
      bodyBuf = Buffer.from(init.body);
    } else if (init.body instanceof ArrayBuffer) {
      bodyBuf = Buffer.from(init.body);
    } else {
      throw new Error('safeFetch pinned transport only supports string or binary bodies');
    }
    if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-length')) {
      headers['Content-Length'] = String(bodyBuf.byteLength);
    }
  }

  const pinnedLookup = (
    _hostname: string,
    opts:
      | dns.LookupOptions
      | ((err: NodeJS.ErrnoException | null, address: string, family: number) => void),
    cb?: (err: NodeJS.ErrnoException | null, address: string, family: number) => void,
  ) => {
    const callback = typeof opts === 'function' ? opts : cb!;
    const all = typeof opts === 'object' && opts !== null && Boolean(opts.all);
    if (all) {
      (callback as unknown as (err: null, addrs: LookupAddress[]) => void)(null, [
        { address: pinnedIp, family: pinnedFamily },
      ]);
    } else {
      callback(null, pinnedIp, pinnedFamily);
    }
  };

  return await new Promise<Response>((resolve, reject) => {
    if (init.signal.aborted) {
      reject(init.signal.reason ?? new Error('Aborted'));
      return;
    }

    const transport = url.protocol === 'https:' ? https : http;
    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80,
      path: `${url.pathname}${url.search}`,
      method,
      headers,
      lookup: pinnedLookup as unknown as http.RequestOptions['lookup'],
      ...(url.protocol === 'https:' ? { servername: url.hostname } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      cleanupAbort();
      const status = res.statusCode ?? 500;
      const statusText = res.statusMessage ?? '';
      const resHeaders = new Headers();
      for (const [k, v] of Object.entries(res.headers)) {
        if (v === undefined) continue;
        if (Array.isArray(v)) {
          for (const item of v) resHeaders.append(k, item);
        } else {
          resHeaders.set(k, v);
        }
      }

      if (NULL_BODY_STATUSES.has(status) || method === 'HEAD' || (status >= 300 && status < 400)) {
        res.destroy();
        resolve(new Response(null, { status, statusText, headers: resHeaders }));
        return;
      }

      const webStream = Readable.toWeb(res) as ReadableStream<Uint8Array>;
      resolve(new Response(webStream, { status, statusText, headers: resHeaders }));
    });

    const onAbort = () => {
      const reason = init.signal.reason instanceof Error ? init.signal.reason : new Error('Aborted');
      req.destroy(reason);
      reject(reason);
    };
    const cleanupAbort = () => {
      init.signal.removeEventListener('abort', onAbort);
    };
    init.signal.addEventListener('abort', onAbort, { once: true });

    req.on('error', (err) => {
      cleanupAbort();
      reject(err);
    });

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

export async function safeFetch(rawUrl: string, init?: SafeFetchInit): Promise<Response> {
  const maxRedirects = init?.maxRedirects ?? 2;
  const timeoutMs = init?.timeoutMs ?? 4500;
  const lookupFn = init?.lookupFn ?? defaultLookup;
  const customFetchFn = init?.fetchFn;
  const maxBytes = init?.maxBytes;

  const {
    maxRedirects: _mr,
    maxBytes: _mb,
    timeoutMs: _tm,
    lookupFn: _lf,
    fetchFn: _ff,
    signal: callerSignal,
    redirect: _rd,
    ...restInit
  } = init || {};

  let currentUrl = rawUrl;
  let currentInit: RequestInit = { ...restInit };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const { url, addresses } = await validateSafeUrl(currentUrl, lookupFn);

    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;

    const res = customFetchFn
      ? await customFetchFn(currentUrl, {
          ...currentInit,
          redirect: 'manual',
          signal,
        })
      : await pinnedHttpRequest(url, addresses[0], {
          ...currentInit,
          signal,
        });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location) {
        return res;
      }
      if (hop >= maxRedirects) {
        throw new Error(`SSRF/redirect guard: exceeded max redirects (${maxRedirects})`);
      }

      // On 301/302/303 switch non-GET/HEAD requests to GET and drop body per Fetch spec;
      // preserve method/body on 307/308.
      const method = (currentInit.method || 'GET').toUpperCase();
      if (res.status !== 307 && res.status !== 308 && method !== 'GET' && method !== 'HEAD') {
        const nextHeaders = new Headers(currentInit.headers);
        nextHeaders.delete('content-type');
        nextHeaders.delete('content-length');
        currentInit = {
          ...currentInit,
          method: 'GET',
          body: undefined,
          headers: nextHeaders,
        };
      }

      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (typeof maxBytes === 'number') {
      const cl = res.headers.get('content-length');
      if (cl) {
        const len = Number(cl);
        if (Number.isFinite(len) && len > maxBytes) {
          await res.body?.cancel().catch(() => {});
          throw new Error(`Response body exceeded maxBytes cap (${len} > ${maxBytes})`);
        }
      }
    }

    return res;
  }

  throw new Error(`SSRF/redirect guard: exceeded max redirects (${maxRedirects})`);
}

interface RobotsRule {
  allow: boolean;
  pattern: string;
}

function isSpecificUaMatch(uaLower: string, targetLower: string): boolean {
  if (!targetLower || targetLower === '*') return false;
  return uaLower === targetLower || uaLower.startsWith(`${targetLower}/`);
}

function selectRobotsRules(text: string, userAgent: string): RobotsRule[] {
  const uaLower = userAgent.trim().toLowerCase();
  const specificRules: RobotsRule[] = [];
  const wildcardRules: RobotsRule[] = [];

  let activeTargets: string[] = [];
  let seenDirectiveInGroup = false;
  let hasSpecificGroup = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const commentIdx = rawLine.indexOf('#');
    const line = (commentIdx !== -1 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!line) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();

    if (key === 'user-agent') {
      if (seenDirectiveInGroup) {
        activeTargets = [];
        seenDirectiveInGroup = false;
      }
      if (val) {
        const target = val.toLowerCase();
        activeTargets.push(target);
        if (isSpecificUaMatch(uaLower, target)) {
          hasSpecificGroup = true;
        }
      }
    } else if (key === 'disallow' || key === 'allow') {
      seenDirectiveInGroup = true;
      if (!val) continue; // empty Disallow means allow all
      const rule: RobotsRule = { allow: key === 'allow', pattern: val };
      for (const target of activeTargets) {
        if (target === '*') {
          wildcardRules.push(rule);
        } else if (isSpecificUaMatch(uaLower, target)) {
          specificRules.push(rule);
        }
      }
    }
  }

  return hasSpecificGroup ? specificRules : wildcardRules;
}

export function parseRobotsTxt(text: string, userAgent = 'ainfo-dev-crawler'): string[] {
  return selectRobotsRules(text, userAgent)
    .filter((r) => !r.allow)
    .map((r) => r.pattern);
}

function matchesRobotsPattern(reqPath: string, pattern: string): boolean {
  if (!pattern) return false;
  const anchorEnd = pattern.endsWith('$');
  const core = anchorEnd ? pattern.slice(0, -1) : pattern;
  const escaped = core.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  const regex = new RegExp(`^${escaped}${anchorEnd ? '$' : ''}`);
  return regex.test(reqPath);
}

export function isPathAllowedByRobots(
  urlOrPath: string,
  robotsText: string,
  userAgent = 'ainfo-dev-crawler',
): boolean {
  let reqPath = urlOrPath;
  try {
    if (/^https?:\/\//i.test(urlOrPath)) {
      const parsed = new URL(urlOrPath);
      reqPath = `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    reqPath = urlOrPath;
  }
  if (!reqPath.startsWith('/')) reqPath = `/${reqPath}`;

  const rules = selectRobotsRules(robotsText, userAgent);
  let bestMatch: RobotsRule | null = null;

  for (const rule of rules) {
    if (matchesRobotsPattern(reqPath, rule.pattern)) {
      if (
        !bestMatch ||
        rule.pattern.length > bestMatch.pattern.length ||
        (rule.pattern.length === bestMatch.pattern.length && rule.allow)
      ) {
        bestMatch = rule;
      }
    }
  }

  return bestMatch ? bestMatch.allow : true;
}

const robotsCache = new Map<string, { allowedAll?: boolean; blockedAll?: boolean; text?: string }>();
const MAX_ROBOTS_CACHE_ORIGINS = 5000;

export function clearRobotsCache(): void {
  robotsCache.clear();
}

export async function isAllowedByRobots(
  rawUrl: string,
  options?: { userAgent?: string; fetchFn?: typeof fetch; lookupFn?: LookupFn },
): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  const origin = parsed.origin;
  const ua = options?.userAgent || 'ainfo-dev-crawler';
  const cached = robotsCache.get(origin);
  if (cached) {
    if (cached.allowedAll) return true;
    if (cached.blockedAll) return false;
    if (typeof cached.text === 'string') {
      return isPathAllowedByRobots(rawUrl, cached.text, ua);
    }
  }

  if (robotsCache.size >= MAX_ROBOTS_CACHE_ORIGINS) {
    const oldestKey = robotsCache.keys().next().value;
    if (oldestKey) robotsCache.delete(oldestKey);
  }

  try {
    const res = await safeFetch(`${origin}/robots.txt`, {
      method: 'GET',
      headers: {
        'User-Agent': getCrawlerUserAgent('crawler'),
        Accept: 'text/plain, */*;q=0.1',
      },
      timeoutMs: 3000,
      maxRedirects: 2,
      maxBytes: 256 * 1024,
      fetchFn: options?.fetchFn,
      lookupFn: options?.lookupFn,
    });

    if (res.status === 404 || res.status === 410) {
      await res.body?.cancel().catch(() => {});
      robotsCache.set(origin, { allowedAll: true });
      return true;
    }

    if (res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500 || !res.ok) {
      await res.body?.cancel().catch(() => {});
      robotsCache.set(origin, { blockedAll: true });
      return false;
    }

    const text = await readResponseWithCap(res, 256 * 1024);
    robotsCache.set(origin, { text });
    return isPathAllowedByRobots(rawUrl, text, ua);
  } catch {
    robotsCache.set(origin, { blockedAll: true });
    return false;
  }
}

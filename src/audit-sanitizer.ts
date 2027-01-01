import type { SanitizedAuditEntry } from './types.js';

export const MAX_AUDIT_CLIENT_BYTES = 256 * 1024;
export const MAX_AUDIT_SERVER_BYTES = 32 * 1024;
export const MAX_AUDIT_ENTRIES = 40;

export const ALLOWED_AUDIT_ENTRY_KEYS = [
  'id',
  'name',
  'slug',
  'urlOriginPath',
  'packageId',
  'repo',
] as const;

export const FORBIDDEN_AUDIT_KEYS_NORM = [
  'mcpservers',
  'servers',
  'env',
  'environment',
  'envfile',
  'headers',
  'header',
  'httpheaders',
  'auth',
  'authentication',
  'authorization',
  'oauth',
  'bearer',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'apikey',
  'xapikey',
  'key',
  'secret',
  'clientsecret',
  'clientid',
  'password',
  'passwd',
  'pwd',
  'cookie',
  'cookies',
  'session',
  'sessionid',
  'signature',
  'credential',
  'credentials',
  'creds',
  'dsn',
  'connectionstring',
  'privatekey',
  'accesskey',
  'cert',
  'certificate',
  'pem',
  'tls',
  'proxy',
  'args',
  'command',
  'url',
  'serverurl',
  'httpurl',
  'remoteurl',
  'cwd',
  'rawconfig',
  'inputs',
] as const;

export interface ParsedAuditEntry extends SanitizedAuditEntry {
  droppedNotes: string[];
  offline: boolean;
}

export interface ParsedAuditConfigResult {
  entries: ParsedAuditEntry[];
  redactedCount: number;
  offlineCount: number;
  truncatedCount: number;
  duplicateCount: number;
  error: string | null;
}

export interface SanitizeUrlResult {
  urlOriginPath: string | null;
  privateOffline: boolean;
  stripped: boolean;
}

export interface ExtractArgsResult {
  packageId?: string;
  urlOriginPath?: string;
  repo?: string;
  droppedCount: number;
  privateOffline: boolean;
  droppedNotes: string[];
}

export interface AuditSanitizerApi {
  MAX_AUDIT_CLIENT_BYTES: number;
  MAX_AUDIT_SERVER_BYTES: number;
  MAX_AUDIT_ENTRIES: number;
  ALLOWED_AUDIT_ENTRY_KEYS: readonly string[];
  FORBIDDEN_AUDIT_KEYS_NORM: readonly string[];
  stripJsonCommentsAndTrailingCommas: (raw: string) => string;
  shannonEntropy: (str: string) => number;
  looksSecret: (val: string) => boolean;
  isPrivateOrLocalHostname: (hostname: string) => boolean;
  sanitizePublicUrl: (rawUrl: string) => SanitizeUrlResult;
  extractGitHubRepo: (rawUrl: string) => string | null;
  normalizePackageId: (raw: string, cmd?: string) => string | null;
  extractFromArgs: (command: string, args: unknown[]) => ExtractArgsResult;
  parseAndSanitizeConfig: (rawText: string) => ParsedAuditConfigResult;
  hasForbiddenAuditKeys: (value: unknown) => boolean;
  sanitizeServerDescriptor: (raw: unknown) => {
    entry: SanitizedAuditEntry | null;
    droppedFieldCount: number;
  };
}

/**
 * Self-contained factory with zero external imports, zero outer references, and
 * object-method helpers (avoiding esbuild keepNames __name injections) so that
 * `(${createAuditSanitizer.toString()})()` executes cleanly in both browsers
 * (`/audit.js`) and Node/tsx (`node:test`).
 */
export function createAuditSanitizer(): AuditSanitizerApi {
  const MAX_CLIENT_BYTES = 256 * 1024;
  const MAX_SERVER_BYTES = 32 * 1024;
  const MAX_ENTRIES = 40;

  const ALLOWED_KEYS = ['id', 'name', 'slug', 'urlOriginPath', 'packageId', 'repo'] as const;
  const ALLOWED_KEY_SET = new Set<string>(ALLOWED_KEYS);

  const FORBIDDEN_KEYS = [
    'mcpservers',
    'servers',
    'env',
    'environment',
    'envfile',
    'headers',
    'header',
    'httpheaders',
    'auth',
    'authentication',
    'authorization',
    'oauth',
    'bearer',
    'token',
    'accesstoken',
    'refreshtoken',
    'idtoken',
    'apikey',
    'xapikey',
    'key',
    'secret',
    'clientsecret',
    'clientid',
    'password',
    'passwd',
    'pwd',
    'cookie',
    'cookies',
    'session',
    'sessionid',
    'signature',
    'credential',
    'credentials',
    'creds',
    'dsn',
    'connectionstring',
    'privatekey',
    'accesskey',
    'cert',
    'certificate',
    'pem',
    'tls',
    'proxy',
    'args',
    'command',
    'url',
    'serverurl',
    'httpurl',
    'remoteurl',
    'cwd',
    'rawconfig',
    'inputs',
  ] as const;
  const FORBIDDEN_KEY_SET = new Set<string>(FORBIDDEN_KEYS);

  const PROTO_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

  const SENSITIVE_FLAGS_CASE = new Set<string>(['-e', '-p', '-H', '-v']);
  const SENSITIVE_FLAGS_LOWER = new Set<string>([
    '--env',
    '--env-file',
    '--token',
    '--api-key',
    '--apikey',
    '--auth',
    '--authorization',
    '--bearer',
    '--bearer-token',
    '--secret',
    '--password',
    '--pass',
    '--key',
    '--header',
    '--cookie',
    '--dsn',
    '--database-url',
    '--connection-string',
    '--access-token',
    '--client-secret',
    '--client-id',
    '--pat',
    '--session',
    '--cert',
    '--ca-cert',
    '--private-key',
    '--proxy',
    '--basic-auth',
    '--config',
    '--cwd',
    '--root',
    '--dir',
    '--project',
    '--volume',
    '--mount',
    '--publish',
    '--add-host',
    '--network',
    '--entrypoint',
    '--workdir',
    '-w',
    '--label',
    '-l',
    '--user',
    '-u',
  ]);

  const RECOGNIZED_RUNNERS = new Set<string>([
    'npx',
    'npm',
    'pnpx',
    'bunx',
    'uvx',
    'uv',
    'pipx',
    'docker',
    'podman',
    'mcp-remote',
    'node',
    'python',
    'python3',
  ]);

  const PACKAGE_RUNNERS = new Set<string>([
    'npx',
    'npm',
    'pnpx',
    'bunx',
    'uvx',
    'uv',
    'pipx',
    'docker',
    'podman',
    'mcp-remote',
  ]);

  const PYPI_RUNNERS = new Set<string>(['uvx', 'uv', 'pipx', 'pip', 'pip3', 'python', 'python3']);
  const OCI_RUNNERS = new Set<string>(['docker', 'podman']);
  const RUNNER_SUBCOMMANDS = new Set<string>(['exec', 'run', 'dlx', 'x']);

  const KNOWN_SECRET_PREFIX_RE =
    /(?:^|[^A-Za-z0-9_])(sk-(?:proj-|ant-|live-|test-|svcacct-)[A-Za-z0-9_-]*|sk-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]*[0-9][A-Za-z0-9_-]{6,}|pk_(?:live|test)_[A-Za-z0-9_]+|rk_live_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]+|glpat-[A-Za-z0-9_-]+|xox[baprs]-[A-Za-z0-9-]+|xapp-[A-Za-z0-9-]+|AIza[0-9A-Za-z_-]{10,}|(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{8,}|ya29\.[0-9A-Za-z_-]+|eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]+|npm_[A-Za-z0-9]{8,}|pypi-[A-Za-z0-9_-]{8,}|hf_[A-Za-z0-9]{8,}|re_[A-Za-z0-9_]{8,}|whsec_[A-Za-z0-9_]+|fc-[A-Za-z0-9]{8,}|tvly-[A-Za-z0-9_-]{8,}|pplx-[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9_-]{8,}|csk-[A-Za-z0-9_-]{8,}|sq0(?:atp|csp)-[A-Za-z0-9_-]+|SG\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/;

  const SHORT_SK_RE = /(?:^|[\s:='",/?&])sk-[A-Za-z0-9_-]{4,}/;
  const BOOLEAN_RUNNER_FLAGS = new Set<string>([
    '-y',
    '--yes',
    '-i',
    '--interactive',
    '-t',
    '--tty',
    '--rm',
    '-q',
    '--quiet',
    '--no-install',
    '--prefer-offline',
    '--offline',
    '--verbose',
    '--silent',
    '--frozen-lockfile',
    '--refresh',
    '--reinstall',
    '--isolated',
    '--pull',
    '--no-cache',
    '--init',
    '--debug',
    '--help',
    '--version',
  ]);
  const DB_URI_RE = /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\//i;
  const AUTH_HEADER_VAL_RE = /(?:^|\s)(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/i;
  const PLACEHOLDER_SECRET_RE = /\b(?:YOUR_[A-Z0-9_]+|EXAMPLE_PLACEHOLDER)\b/;
  const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=(?!=)/;
  const HEX_SECRET_RE = /^[0-9a-fA-F]{32,}$/;
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,119}$/;
  const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;

  const core = {
    normalizeKey(key: string): string {
      return key.toLowerCase().replace(/[-_]/g, '');
    },

    stripJsonCommentsAndTrailingCommas(raw: string): string {
      const input = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
      let noComments = '';
      let inString = false;
      let escaped = false;

      for (let i = 0; i < input.length; i++) {
        const ch = input[i];
        if (inString) {
          noComments += ch;
          if (escaped) {
            escaped = false;
          } else if (ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }

        if (ch === '"') {
          inString = true;
          noComments += ch;
          continue;
        }

        if (ch === '/' && input[i + 1] === '/') {
          i += 2;
          while (i < input.length && input[i] !== '\n' && input[i] !== '\r') {
            i++;
          }
          if (i < input.length) {
            noComments += input[i];
          }
          continue;
        }

        if (ch === '/' && input[i + 1] === '*') {
          i += 2;
          while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
            if (input[i] === '\n') noComments += '\n';
            i++;
          }
          i++;
          continue;
        }

        noComments += ch;
      }

      let out = '';
      inString = false;
      escaped = false;
      for (let i = 0; i < noComments.length; i++) {
        const ch = noComments[i];
        if (inString) {
          out += ch;
          if (escaped) {
            escaped = false;
          } else if (ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }

        if (ch === '"') {
          inString = true;
          out += ch;
          continue;
        }

        if (ch === ',') {
          let j = i + 1;
          while (
            j < noComments.length &&
            (noComments[j] === ' ' ||
              noComments[j] === '\t' ||
              noComments[j] === '\n' ||
              noComments[j] === '\r')
          ) {
            j++;
          }
          if (noComments[j] === '}' || noComments[j] === ']') {
            continue;
          }
        }

        out += ch;
      }

      return out;
    },

    shannonEntropy(str: string): number {
      if (!str) return 0;
      const counts: Record<string, number> = Object.create(null);
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        counts[ch] = (counts[ch] || 0) + 1;
      }
      let entropy = 0;
      const len = str.length;
      const keys = Object.keys(counts);
      for (let i = 0; i < keys.length; i++) {
        const p = counts[keys[i]] / len;
        entropy -= p * Math.log2(p);
      }
      return entropy;
    },

    isHighEntropySecretToken(token: string): boolean {
      if (token.length < 24 || token.includes('/')) return false;
      if (HEX_SECRET_RE.test(token)) return true;

      const hasLower = /[a-z]/.test(token);
      const hasUpper = /[A-Z]/.test(token);
      const digitMatches = token.match(/[0-9]/g);
      const digitCount = digitMatches ? digitMatches.length : 0;
      const hasDigit = digitCount > 0;
      const hasSecretSym = /[+/=_~$!@#%^&*:;]/.test(token);

      let classes = 0;
      if (hasLower) classes++;
      if (hasUpper) classes++;
      if (hasDigit) classes++;
      if (hasSecretSym) classes++;

      if (classes < 2) return false;
      if (!hasUpper && !hasSecretSym && digitCount < 3) return false;

      return core.shannonEntropy(token) >= 3.5;
    },

    looksSecret(val: string): boolean {
      if (typeof val !== 'string') return false;
      const s = val.trim();
      if (!s) return false;
      if (s.includes('-----BEGIN')) return true;
      if (KNOWN_SECRET_PREFIX_RE.test(s) || SHORT_SK_RE.test(s)) return true;
      if (AUTH_HEADER_VAL_RE.test(s)) return true;
      if (PLACEHOLDER_SECRET_RE.test(s)) return true;
      if (DB_URI_RE.test(s)) return true;
      if (/^[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]*@/i.test(s)) return true;
      if (ENV_ASSIGN_RE.test(s)) return true;

      const parts = s.split(/\s+/);
      for (let i = 0; i < parts.length; i++) {
        const tok = parts[i];
        if (!tok) continue;
        if (ENV_ASSIGN_RE.test(tok)) return true;
        if (HEX_SECRET_RE.test(tok)) return true;
        if (core.isHighEntropySecretToken(tok)) return true;
      }
      return false;
    },

    isOsPath(val: string): boolean {
      const s = val.trim();
      if (!s) return false;
      if (s.startsWith('file://') || s.startsWith('~/') || s.startsWith('\\\\')) return true;
      if (s.startsWith('./') || s.startsWith('../') || s.startsWith('.\\') || s.startsWith('..\\')) {
        return true;
      }
      if (/^[A-Za-z]:[\\/]/.test(s)) return true;
      if (
        /^\/(?:Users|home|root|var|tmp|etc|opt|usr|Volumes|private|mnt|srv|Applications)\b/i.test(
          s,
        )
      ) {
        return true;
      }
      if (s.startsWith('/')) return true;
      return false;
    },

    isPrivateIpv4Octets(a: number, b: number): boolean {
      if (a === 127 || a === 10 || a === 0) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 169 && b === 254) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      return false;
    },

    isPrivateOrLocalHostname(hostname: string): boolean {
      if (typeof hostname !== 'string') return true;
      let host = hostname.trim().toLowerCase();
      if (host.startsWith('[') && host.endsWith(']')) {
        host = host.slice(1, -1);
      }
      host = host.replace(/\.+$/, '');
      if (!host) return true;

      if (host === 'localhost' || host.endsWith('.localhost')) return true;

      const privateSuffixes = [
        '.local',
        '.internal',
        '.corp',
        '.lan',
        '.home',
        '.ts.net',
        '.arpa',
        '.intranet',
        '.localdomain',
      ];
      for (let i = 0; i < privateSuffixes.length; i++) {
        if (host.endsWith(privateSuffixes[i])) return true;
      }

      if (host.includes(':')) {
        if (host === '::' || host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
        const mappedDotted = /^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
        if (mappedDotted) {
          const a = Number(mappedDotted[1]);
          const b = Number(mappedDotted[2]);
          const c = Number(mappedDotted[3]);
          const d = Number(mappedDotted[4]);
          if (a > 255 || b > 255 || c > 255 || d > 255) return true;
          return core.isPrivateIpv4Octets(a, b);
        }
        const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
        if (mappedHex) {
          const hi = parseInt(mappedHex[1], 16);
          return core.isPrivateIpv4Octets((hi >> 8) & 0xff, hi & 0xff);
        }
        const firstHextet = host.split(':')[0] || '';
        if (/^f[cd][0-9a-f]{0,2}$/.test(firstHextet)) return true;
        if (/^fe[89ab][0-9a-f]?$/.test(firstHextet)) return true;
        if (/^ff[0-9a-f]{2}$/.test(firstHextet)) return true;
        if (host.startsWith('64:ff9b:')) return true;
        const sixToFour = /^2002:([0-9a-f]{1,4}):/.exec(host);
        if (sixToFour) {
          const hi = parseInt(sixToFour[1], 16);
          if (core.isPrivateIpv4Octets((hi >> 8) & 0xff, hi & 0xff)) return true;
        }
        return false;
      }

      const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
      if (ipv4) {
        const a = Number(ipv4[1]);
        const b = Number(ipv4[2]);
        const c = Number(ipv4[3]);
        const d = Number(ipv4[4]);
        if (a > 255 || b > 255 || c > 255 || d > 255) return true;
        return core.isPrivateIpv4Octets(a, b);
      }

      if (!host.includes('.')) return true;

      return false;
    },

    sanitizePublicUrl(rawUrl: string): SanitizeUrlResult {
      if (typeof rawUrl !== 'string') {
        return { urlOriginPath: null, privateOffline: false, stripped: false };
      }
      const trimmed = rawUrl.trim();
      if (!trimmed) {
        return { urlOriginPath: null, privateOffline: false, stripped: false };
      }
      if (!/^https?:\/\//i.test(trimmed)) {
        return { urlOriginPath: null, privateOffline: false, stripped: true };
      }

      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        return { urlOriginPath: null, privateOffline: false, stripped: true };
      }

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { urlOriginPath: null, privateOffline: false, stripped: true };
      }

      let stripped = Boolean(parsed.username || parsed.password || parsed.search || parsed.hash);

      if (core.isPrivateOrLocalHostname(parsed.hostname)) {
        return { urlOriginPath: null, privateOffline: true, stripped: true };
      }

      const host = parsed.hostname.toLowerCase();
      const port =
        !parsed.port ||
        (parsed.protocol === 'http:' && parsed.port === '80') ||
        (parsed.protocol === 'https:' && parsed.port === '443')
          ? ''
          : `:${parsed.port}`;

      const rawSegments = parsed.pathname.split('/').filter((seg) => seg.length > 0);
      const cleanSegments: string[] = [];
      for (let i = 0; i < rawSegments.length; i++) {
        const seg = rawSegments[i];
        let decoded = seg;
        let malformedEncoding = false;
        for (let pass = 0; pass < 2; pass++) {
          if (!decoded.includes('%')) break;
          try {
            const next = decodeURIComponent(decoded);
            if (next === decoded) break;
            decoded = next;
          } catch {
            malformedEncoding = true;
            break;
          }
        }
        if (
          malformedEncoding ||
          decoded.includes('=') ||
          UUID_RE.test(seg) ||
          UUID_RE.test(decoded) ||
          /^[0-9a-f]{24,}$/i.test(seg) ||
          /^[0-9a-f]{24,}$/i.test(decoded) ||
          KNOWN_SECRET_PREFIX_RE.test(seg) ||
          KNOWN_SECRET_PREFIX_RE.test(decoded) ||
          SHORT_SK_RE.test(seg) ||
          SHORT_SK_RE.test(decoded) ||
          ENV_ASSIGN_RE.test(decoded) ||
          core.looksSecret(seg) ||
          core.looksSecret(decoded)
        ) {
          stripped = true;
          break;
        }
        cleanSegments.push(seg);
      }

      const origin = `${parsed.protocol}//${host}${port}`;
      const pathname = cleanSegments.length > 0 ? `/${cleanSegments.join('/')}` : '/';
      const normalized = `${origin}${pathname}`;

      if (normalized.length > 200) {
        return { urlOriginPath: null, privateOffline: false, stripped: true };
      }

      return { urlOriginPath: normalized, privateOffline: false, stripped };
    },

    extractGitHubRepo(rawUrl: string): string | null {
      if (typeof rawUrl !== 'string') return null;
      const trimmed = rawUrl.trim();
      if (!/^https?:\/\//i.test(trimmed)) return null;

      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        return null;
      }

      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (host !== 'github.com') return null;

      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length < 2) return null;

      const owner = segments[0].toLowerCase();
      const repo = segments[1].replace(/\.git$/i, '').toLowerCase();

      if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(owner)) return null;
      if (!/^[a-z0-9._-]{1,100}$/.test(repo)) return null;

      const full = `${owner}/${repo}`;
      if (full === 'modelcontextprotocol/registry') return null;
      if (core.looksSecret(full)) return null;

      return full;
    },

    extractAinfoSlugFromUrl(rawUrl: string): string | null {
      if (typeof rawUrl !== 'string') return null;
      const trimmed = rawUrl.trim();
      if (!/^https?:\/\//i.test(trimmed)) return null;
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        return null;
      }
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (host !== 'ainfo.dev') return null;
      const m = /^\/item\/([a-z0-9][a-z0-9-]{1,119})\/?$/i.exec(parsed.pathname);
      return m ? m[1].toLowerCase() : null;
    },

    normalizePackageId(raw: string, cmd?: string): string | null {
      if (typeof raw !== 'string') return null;
      let val = raw.trim().replace(/^['"]|['"]$/g, '');
      if (!val || val.length > 220) return null;
      if (val.startsWith('-') || /\s/.test(val) || val.includes('://')) return null;
      if (core.isOsPath(val)) return null;
      if (ENV_ASSIGN_RE.test(val)) return null;

      const baseCmd = cmd
        ? cmd
            .trim()
            .split(/[\\/]/)
            .pop()!
            .toLowerCase()
            .replace(/\.(?:exe|cmd|bat)$/i, '')
        : '';

      const looksPypi =
        PYPI_RUNNERS.has(baseCmd) ||
        /(?:==|>=|<=|~=|!=|===)/.test(val) ||
        /^[^@/]+\[[^\]]+\]/.test(val);

      if (looksPypi && !val.startsWith('@')) {
        val = val.replace(/\[[^\]]*\](?=(?:==|>=|<=|~=|!=|===|@|$))/, '');
        val = val.replace(/(?:==|>=|<=|~=|!=|===|@).*$/, '');
        if (core.looksSecret(val)) return null;
        val = val.toLowerCase().replace(/[-_.]+/g, '-').replace(/^-+|-+$/g, '');
        if (!val || val.length > 160) return null;
        if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(val)) return null;
        if (core.looksSecret(val)) return null;
        return val;
      }

      const looksOci = OCI_RUNNERS.has(baseCmd) || (val.includes('/') && !val.startsWith('@'));
      if (looksOci && !val.startsWith('@')) {
        val = val.replace(/@sha256:[a-f0-9]+$/i, '');
        const lastSlash = val.lastIndexOf('/');
        if (lastSlash >= 0) {
          const colonIdx = val.indexOf(':', lastSlash + 1);
          if (colonIdx > lastSlash) {
            val = val.slice(0, colonIdx);
          }
        }
        if (core.looksSecret(val)) return null;
        val = val.toLowerCase();
        if (!val || val.length > 160) return null;
        const firstSeg = val.split('/')[0];
        if (
          (firstSeg.includes('.') || firstSeg.includes(':') || firstSeg === 'localhost') &&
          core.isPrivateOrLocalHostname(firstSeg.split(':')[0])
        ) {
          return null;
        }
        if (
          !/^(?:[a-z0-9.-]+(?::\d+)?\/)?[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/.test(val)
        ) {
          return null;
        }
        if (core.looksSecret(val)) return null;
        return val;
      }

      if (val.startsWith('@')) {
        const secondAt = val.indexOf('@', 1);
        if (secondAt > 1) val = val.slice(0, secondAt);
      } else {
        const atIdx = val.indexOf('@');
        if (atIdx > 0) val = val.slice(0, atIdx);
      }
      if (core.looksSecret(val)) return null;
      val = val.toLowerCase();
      if (!val || val.length > 160) return null;
      if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(val)) return null;
      if (core.looksSecret(val)) return null;
      return val;
    },

    isSensitiveFlagToken(arg: string): { isSensitive: boolean; takesValue: boolean } {
      if (SENSITIVE_FLAGS_CASE.has(arg)) {
        return { isSensitive: true, takesValue: true };
      }
      const lower = arg.toLowerCase();
      if (SENSITIVE_FLAGS_LOWER.has(lower)) {
        return { isSensitive: true, takesValue: true };
      }
      const eqIdx = arg.indexOf('=');
      if (eqIdx > 0) {
        const prefix = arg.slice(0, eqIdx);
        if (SENSITIVE_FLAGS_CASE.has(prefix) || SENSITIVE_FLAGS_LOWER.has(prefix.toLowerCase())) {
          return { isSensitive: true, takesValue: false };
        }
      }
      if (/^-e[A-Za-z_]/.test(arg) || /^-H\S/.test(arg) || /^-p\S/.test(arg)) {
        return { isSensitive: true, takesValue: false };
      }
      return { isSensitive: false, takesValue: false };
    },

    extractFromArgs(command: string, args: unknown[]): ExtractArgsResult {
      const rawCmd = typeof command === 'string' ? command.trim() : '';
      const baseCmd = rawCmd
        ? rawCmd
            .split(/[\\/]/)
            .pop()!
            .toLowerCase()
            .replace(/\.(?:exe|cmd|bat)$/i, '')
        : '';
      const recognized = RECOGNIZED_RUNNERS.has(baseCmd);
      const packageRunner = PACKAGE_RUNNERS.has(baseCmd);

      let packageId: string | undefined;
      let urlOriginPath: string | undefined;
      let repo: string | undefined;
      let droppedCount = 0;
      let privateOffline = false;
      const droppedNotesSet = new Set<string>();

      if (rawCmd && core.isOsPath(rawCmd) && !recognized) {
        droppedCount++;
        droppedNotesSet.add('local path dropped');
      }

      const list = Array.isArray(args) ? args : [];
      let consumedSubcommand = false;

      for (let i = 0; i < list.length; i++) {
        const rawArg = list[i];
        if (typeof rawArg !== 'string') continue;
        const arg = rawArg.trim();
        if (!arg) continue;

        const flagInfo = core.isSensitiveFlagToken(arg);
        if (flagInfo.isSensitive) {
          droppedCount++;
          droppedNotesSet.add('sensitive CLI flags dropped');
          if (flagInfo.takesValue && i + 1 < list.length) {
            i++;
          }
          continue;
        }

        if (arg === '--') continue;

        if (arg.startsWith('-')) {
          const lowerFlag = arg.toLowerCase();
          if (
            (lowerFlag === '--from' || lowerFlag === '--package') &&
            i + 1 < list.length &&
            typeof list[i + 1] === 'string'
          ) {
            const nextPkg = core.normalizePackageId(String(list[i + 1]), baseCmd);
            if (nextPkg && !packageId && packageRunner) {
              packageId = nextPkg;
            }
            i++;
            continue;
          }
          if (
            (lowerFlag === '--python' || lowerFlag === '--with' || lowerFlag === '-m') &&
            i + 1 < list.length
          ) {
            i++;
            continue;
          }
          if (
            !lowerFlag.includes('=') &&
            !BOOLEAN_RUNNER_FLAGS.has(lowerFlag) &&
            i + 1 < list.length &&
            typeof list[i + 1] === 'string' &&
            !String(list[i + 1]).trim().startsWith('-')
          ) {
            droppedCount++;
            droppedNotesSet.add('unknown CLI flag value dropped');
            i++;
          }
          continue;
        }

        if (/^https?:\/\//i.test(arg)) {
          const ghRepo = core.extractGitHubRepo(arg);
          if (ghRepo && !repo) {
            repo = ghRepo;
          }
          const urlRes = core.sanitizePublicUrl(arg);
          if (urlRes.privateOffline) {
            privateOffline = true;
            droppedCount++;
            droppedNotesSet.add('private endpoint kept offline');
          } else if (urlRes.urlOriginPath) {
            if (!urlOriginPath) urlOriginPath = urlRes.urlOriginPath;
            if (urlRes.stripped) {
              droppedCount++;
              droppedNotesSet.add('URL params stripped');
            }
          } else {
            droppedCount++;
            droppedNotesSet.add('URL secret dropped');
          }
          continue;
        }

        if (core.isOsPath(arg)) {
          droppedCount++;
          droppedNotesSet.add('local path dropped');
          continue;
        }

        if (ENV_ASSIGN_RE.test(arg)) {
          droppedCount++;
          droppedNotesSet.add('inline env dropped');
          continue;
        }

        if (
          !consumedSubcommand &&
          RUNNER_SUBCOMMANDS.has(arg.toLowerCase()) &&
          (baseCmd === 'npm' ||
            baseCmd === 'uv' ||
            baseCmd === 'pipx' ||
            baseCmd === 'docker' ||
            baseCmd === 'podman')
        ) {
          consumedSubcommand = true;
          continue;
        }

        if (packageRunner && !packageId) {
          const pkg = core.normalizePackageId(arg, baseCmd);
          if (pkg) {
            packageId = pkg;
            continue;
          }
        }

        if (core.looksSecret(arg)) {
          droppedCount++;
          droppedNotesSet.add('secret token dropped');
          continue;
        }
      }

      if (packageId === 'mcp-remote' && (urlOriginPath || privateOffline)) {
        packageId = undefined;
      }

      return {
        packageId,
        urlOriginPath,
        repo,
        droppedCount,
        privateOffline,
        droppedNotes: Array.from(droppedNotesSet),
      };
    },

    isPlainRecord(val: unknown): val is Record<string, unknown> {
      return typeof val === 'object' && val !== null && !Array.isArray(val);
    },

    hasOwn(obj: Record<string, unknown>, key: string): boolean {
      return Object.prototype.hasOwnProperty.call(obj, key);
    },

    sanitizeDisplayName(rawName: string, fallbackIndex: number): {
      name: string;
      masked: boolean;
    } {
      const cleaned = rawName.replace(/[\u0000-\u001f\u007f]/g, '').trim();
      if (
        !cleaned ||
        core.looksSecret(cleaned) ||
        core.isOsPath(cleaned) ||
        ENV_ASSIGN_RE.test(cleaned)
      ) {
        return { name: `server-${fallbackIndex + 1}`, masked: true };
      }
      return { name: cleaned.slice(0, 80), masked: false };
    },

    sanitizeStringItem(
      rawToken: string,
      index: number,
    ): {
      entry: ParsedAuditEntry | null;
      redacted: number;
      offline: number;
    } {
      const token = rawToken.trim();
      if (!token) return { entry: null, redacted: 0, offline: 0 };

      if (token.includes('-----BEGIN') || ENV_ASSIGN_RE.test(token) || core.isOsPath(token)) {
        return { entry: null, redacted: 1, offline: 0 };
      }

      if (!/^https?:\/\//i.test(token) && !/\s/.test(token) && /(?:==|>=|<=|~=|!=|===|@)/.test(token)) {
        const pinnedPkg = core.normalizePackageId(token);
        if (pinnedPkg) {
          return {
            entry: {
              id: `e${index}`,
              name: pinnedPkg.slice(0, 80),
              packageId: pinnedPkg,
              droppedNotes: [],
              offline: false,
            },
            redacted: 0,
            offline: 0,
          };
        }
      }

      if (core.looksSecret(token)) {
        return { entry: null, redacted: 1, offline: 0 };
      }

      const ainfoSlug = core.extractAinfoSlugFromUrl(token);
      if (ainfoSlug) {
        return {
          entry: {
            id: `e${index}`,
            name: ainfoSlug,
            slug: ainfoSlug,
            droppedNotes: [],
            offline: false,
          },
          redacted: 0,
          offline: 0,
        };
      }

      if (/^https?:\/\//i.test(token)) {
        const ghRepo = core.extractGitHubRepo(token);
        const urlRes = core.sanitizePublicUrl(token);
        if (urlRes.privateOffline) {
          return {
            entry: {
              id: `e${index}`,
              name: `local-endpoint-${index + 1}`,
              droppedNotes: ['private endpoint kept offline'],
              offline: true,
            },
            redacted: 1,
            offline: 1,
          };
        }
        if (!urlRes.urlOriginPath) {
          return { entry: null, redacted: 1, offline: 0 };
        }
        const notes = urlRes.stripped ? ['URL params stripped'] : [];
        return {
          entry: {
            id: `e${index}`,
            name: (ghRepo || urlRes.urlOriginPath).slice(0, 80),
            urlOriginPath: urlRes.urlOriginPath,
            repo: ghRepo || undefined,
            droppedNotes: notes,
            offline: false,
          },
          redacted: urlRes.stripped ? 1 : 0,
          offline: 0,
        };
      }

      if (SLUG_RE.test(token.toLowerCase())) {
        const low = token.toLowerCase();
        const pkg = core.normalizePackageId(low);
        const isPrefixedSlug =
          low.startsWith('mcp-') ||
          low.startsWith('skill-') ||
          low.startsWith('plugin-') ||
          low.startsWith('agent-');
        return {
          entry: {
            id: `e${index}`,
            name: low.slice(0, 80),
            slug: low,
            packageId: !isPrefixedSlug && pkg ? pkg : undefined,
            droppedNotes: [],
            offline: false,
          },
          redacted: 0,
          offline: 0,
        };
      }

      if (/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/.test(token)) {
        const low = token.toLowerCase();
        if (low === 'modelcontextprotocol/registry') {
          return { entry: null, redacted: 1, offline: 0 };
        }
        const pkg = core.normalizePackageId(low);
        return {
          entry: {
            id: `e${index}`,
            name: low.slice(0, 80),
            repo: low,
            packageId: pkg || undefined,
            droppedNotes: [],
            offline: false,
          },
          redacted: 0,
          offline: 0,
        };
      }

      const pkg = core.normalizePackageId(token);
      if (pkg) {
        return {
          entry: {
            id: `e${index}`,
            name: pkg.slice(0, 80),
            packageId: pkg,
            droppedNotes: [],
            offline: false,
          },
          redacted: 0,
          offline: 0,
        };
      }

      return { entry: null, redacted: 1, offline: 0 };
    },

    sanitizeConfigObjectEntry(
      rawKey: string,
      rawCfg: unknown,
      index: number,
    ): {
      entry: ParsedAuditEntry | null;
      redacted: number;
      offline: number;
    } {
      if (!core.isPlainRecord(rawCfg)) {
        return { entry: null, redacted: 1, offline: 0 };
      }

      const nameInfo = core.sanitizeDisplayName(rawKey, index);
      let redacted = nameInfo.masked ? 1 : 0;
      const notes = new Set<string>();
      if (nameInfo.masked) {
        notes.add('secret key masked');
      }

      const ownKeys = Object.getOwnPropertyNames(rawCfg);
      for (let i = 0; i < ownKeys.length; i++) {
        const k = ownKeys[i];
        if (PROTO_KEYS.has(k)) {
          redacted++;
          continue;
        }
        if (
          k === 'command' ||
          k === 'args' ||
          k === 'url' ||
          k === 'serverUrl' ||
          k === 'httpUrl' ||
          k === 'type' ||
          k === 'disabled' ||
          k === 'alwaysAllow' ||
          k === 'autoApprove' ||
          k === 'description' ||
          k === 'transport'
        ) {
          continue;
        }
        redacted++;
        const norm = core.normalizeKey(k);
        if (FORBIDDEN_KEY_SET.has(norm) && !core.looksSecret(k)) {
          notes.add(`${k} stripped`);
        } else {
          notes.add('extra fields stripped');
        }
      }

      let urlOriginPath: string | undefined;
      let repo: string | undefined;
      let packageId: string | undefined;
      let offline = false;

      const urlCandidate =
        (typeof rawCfg.url === 'string' && rawCfg.url) ||
        (typeof rawCfg.serverUrl === 'string' && rawCfg.serverUrl) ||
        (typeof rawCfg.httpUrl === 'string' && rawCfg.httpUrl) ||
        '';

      if (urlCandidate) {
        const ghRepo = core.extractGitHubRepo(urlCandidate);
        if (ghRepo) repo = ghRepo;
        const urlRes = core.sanitizePublicUrl(urlCandidate);
        if (urlRes.privateOffline) {
          offline = true;
          redacted++;
          notes.add('private endpoint kept offline');
        } else if (urlRes.urlOriginPath) {
          urlOriginPath = urlRes.urlOriginPath;
          if (urlRes.stripped) {
            redacted++;
            notes.add('URL params stripped');
          }
        } else {
          redacted++;
          notes.add('unsafe URL stripped');
        }
      }

      const cmd = typeof rawCfg.command === 'string' ? rawCfg.command : '';
      const args = Array.isArray(rawCfg.args) ? rawCfg.args : [];
      if (cmd || args.length > 0) {
        const argsRes = core.extractFromArgs(cmd, args);
        if (argsRes.packageId && !packageId) packageId = argsRes.packageId;
        if (argsRes.urlOriginPath && !urlOriginPath) urlOriginPath = argsRes.urlOriginPath;
        if (argsRes.repo && !repo) repo = argsRes.repo;
        if (argsRes.privateOffline && !urlOriginPath) offline = true;
        redacted += argsRes.droppedCount;
        for (let i = 0; i < argsRes.droppedNotes.length; i++) {
          notes.add(argsRes.droppedNotes[i]);
        }
      }

      if (offline && !urlOriginPath && !packageId && !repo) {
        return {
          entry: {
            id: `e${index}`,
            name: nameInfo.name,
            droppedNotes: Array.from(notes),
            offline: true,
          },
          redacted,
          offline: 1,
        };
      }

      const hasSafeIdentifier = Boolean(urlOriginPath || packageId || repo);
      const hasCleanNonMaskedName =
        !nameInfo.masked &&
        nameInfo.name.length >= 2 &&
        nameInfo.name.toLowerCase() !== 'server' &&
        nameInfo.name.toLowerCase() !== 'mcp';

      if (!hasSafeIdentifier && !hasCleanNonMaskedName) {
        return { entry: null, redacted: Math.max(1, redacted), offline: 0 };
      }

      return {
        entry: {
          id: `e${index}`,
          name: nameInfo.name,
          urlOriginPath,
          packageId,
          repo,
          droppedNotes: Array.from(notes),
          offline: false,
        },
        redacted,
        offline: 0,
      };
    },

    parseAndSanitizeConfig(rawText: string): ParsedAuditConfigResult {
      if (typeof rawText !== 'string') {
        return {
          entries: [],
          redactedCount: 0,
          offlineCount: 0,
          truncatedCount: 0,
          duplicateCount: 0,
          error: 'Paste an MCP config JSON or entry list.',
        };
      }

      const byteLen = new TextEncoder().encode(rawText).length;
      if (byteLen > MAX_CLIENT_BYTES) {
        return {
          entries: [],
          redactedCount: 0,
          offlineCount: 0,
          truncatedCount: 0,
          duplicateCount: 0,
          error: 'Input exceeds 256 KB. Trim your file to 40 servers or fewer and try again.',
        };
      }

      const trimmed = (rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText).trim();
      if (!trimmed) {
        return {
          entries: [],
          redactedCount: 0,
          offlineCount: 0,
          truncatedCount: 0,
          duplicateCount: 0,
          error: null,
        };
      }

      const entries: ParsedAuditEntry[] = [];
      const seenKeys = new Set<string>();
      const state = {
        redactedCount: 0,
        offlineCount: 0,
        truncatedCount: 0,
        duplicateCount: 0,
        pushCandidate(res: {
          entry: ParsedAuditEntry | null;
          redacted: number;
          offline: number;
        }): void {
          state.redactedCount += res.redacted;
          state.offlineCount += res.offline;
          if (!res.entry) return;

          if (!res.entry.offline) {
            const dedupKey = res.entry.slug
              ? `slug:${res.entry.slug}`
              : res.entry.urlOriginPath
                ? `url:${res.entry.urlOriginPath}`
                : res.entry.packageId
                  ? `pkg:${res.entry.packageId}`
                  : res.entry.repo
                    ? `repo:${res.entry.repo}`
                    : null;
            if (dedupKey) {
              if (seenKeys.has(dedupKey)) {
                state.duplicateCount++;
                return;
              }
              seenKeys.add(dedupKey);
            }
          }

          if (entries.length >= MAX_ENTRIES) {
            state.truncatedCount++;
            return;
          }

          res.entry.id = `e${entries.length}`;
          entries.push(res.entry);
        },
      };

      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        const cleanedJson = core.stripJsonCommentsAndTrailingCommas(trimmed);
        let parsed: unknown;
        try {
          parsed = JSON.parse(cleanedJson);
        } catch {
          return {
            entries: [],
            redactedCount: 0,
            offlineCount: 0,
            truncatedCount: 0,
            duplicateCount: 0,
            error:
              'Could not parse JSON. Check for missing quotes or braces, or paste one slug or URL per line.',
          };
        }

        if (Array.isArray(parsed)) {
          for (let i = 0; i < parsed.length; i++) {
            const item = parsed[i];
            if (typeof item === 'string') {
              state.pushCandidate(core.sanitizeStringItem(item, entries.length));
            } else if (core.isPlainRecord(item)) {
              const key =
                typeof item.name === 'string'
                  ? item.name
                  : typeof item.id === 'string'
                    ? item.id
                    : `server-${i + 1}`;
              state.pushCandidate(core.sanitizeConfigObjectEntry(key, item, entries.length));
            } else {
              state.redactedCount++;
            }
          }
        } else if (core.isPlainRecord(parsed)) {
          if (core.hasOwn(parsed, 'inputs')) {
            state.redactedCount++;
          }

          const serverContainer =
            core.hasOwn(parsed, 'mcpServers') && core.isPlainRecord(parsed.mcpServers)
              ? parsed.mcpServers
              : core.hasOwn(parsed, 'servers') &&
                  (core.isPlainRecord(parsed.servers) || Array.isArray(parsed.servers))
                ? parsed.servers
                : null;

          if (Array.isArray(serverContainer)) {
            for (let i = 0; i < serverContainer.length; i++) {
              const item = serverContainer[i];
              if (typeof item === 'string') {
                state.pushCandidate(core.sanitizeStringItem(item, entries.length));
              } else if (core.isPlainRecord(item)) {
                const key =
                  typeof item.name === 'string'
                    ? item.name
                    : typeof item.id === 'string'
                      ? item.id
                      : `server-${i + 1}`;
                state.pushCandidate(core.sanitizeConfigObjectEntry(key, item, entries.length));
              }
            }
          } else if (core.isPlainRecord(serverContainer)) {
            const keys = Object.getOwnPropertyNames(serverContainer);
            for (let i = 0; i < keys.length; i++) {
              const k = keys[i];
              if (PROTO_KEYS.has(k)) {
                state.redactedCount++;
                continue;
              }
              state.pushCandidate(
                core.sanitizeConfigObjectEntry(k, serverContainer[k], entries.length),
              );
            }
          } else if (
            core.hasOwn(parsed, 'command') ||
            core.hasOwn(parsed, 'url') ||
            core.hasOwn(parsed, 'serverUrl') ||
            core.hasOwn(parsed, 'httpUrl')
          ) {
            state.pushCandidate(core.sanitizeConfigObjectEntry('server-1', parsed, entries.length));
          } else {
            return {
              entries: [],
              redactedCount: 0,
              offlineCount: 0,
              truncatedCount: 0,
              duplicateCount: 0,
              error:
                'Unrecognized JSON structure. Paste an mcpServers or servers object, or one slug or URL per line.',
            };
          }
        } else {
          return {
            entries: [],
            redactedCount: 0,
            offlineCount: 0,
            truncatedCount: 0,
            duplicateCount: 0,
            error:
              'Unrecognized JSON structure. Paste an mcpServers or servers object, or one slug or URL per line.',
          };
        }

        return {
          entries,
          redactedCount: state.redactedCount,
          offlineCount: state.offlineCount,
          truncatedCount: state.truncatedCount,
          duplicateCount: state.duplicateCount,
          error: null,
        };
      }

      const lines = trimmed.split(/\r?\n/);
      let envLikeLines = 0;
      let pemLines = 0;
      let nonEmptyLines = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith('#') || line.startsWith('//')) continue;
        nonEmptyLines++;
        if (line.includes('-----BEGIN') || line.includes('-----END')) {
          pemLines++;
          state.redactedCount++;
          continue;
        }
        if (ENV_ASSIGN_RE.test(line)) {
          envLikeLines++;
          state.redactedCount++;
          continue;
        }

        const tokens = line.split(',');
        for (let j = 0; j < tokens.length; j++) {
          const tok = tokens[j].trim();
          if (!tok) continue;
          state.pushCandidate(core.sanitizeStringItem(tok, entries.length));
        }
      }

      if (entries.length === 0 && nonEmptyLines > 0 && envLikeLines + pemLines === nonEmptyLines) {
        return {
          entries: [],
          redactedCount: state.redactedCount,
          offlineCount: state.offlineCount,
          truncatedCount: state.truncatedCount,
          duplicateCount: state.duplicateCount,
          error:
            'No public extension identifiers found. Sensitive values or environment assignments were kept offline and not sent.',
        };
      }

      return {
        entries,
        redactedCount: state.redactedCount,
        offlineCount: state.offlineCount,
        truncatedCount: state.truncatedCount,
        duplicateCount: state.duplicateCount,
        error: null,
      };
    },

    walkForbidden(node: unknown, depth: number, visited: WeakSet<object>): boolean {
      if (depth > 8) return true;
      if (node === null || typeof node !== 'object') return false;
      if (visited.has(node)) return true;
      visited.add(node);

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          if (core.walkForbidden(node[i], depth + 1, visited)) return true;
        }
        return false;
      }

      const obj = node as Record<string, unknown>;
      const keys = Object.getOwnPropertyNames(obj);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (PROTO_KEYS.has(k)) return true;
        if (FORBIDDEN_KEY_SET.has(core.normalizeKey(k))) return true;
        if (core.walkForbidden(obj[k], depth + 1, visited)) return true;
      }
      return false;
    },

    hasForbiddenAuditKeys(value: unknown): boolean {
      return core.walkForbidden(value, 0, new WeakSet<object>());
    },

    sanitizeServerDescriptor(raw: unknown): {
      entry: SanitizedAuditEntry | null;
      droppedFieldCount: number;
    } {
      if (!core.isPlainRecord(raw)) {
        return { entry: null, droppedFieldCount: 1 };
      }

      let droppedFieldCount = 0;
      const keys = Object.getOwnPropertyNames(raw);
      for (let i = 0; i < keys.length; i++) {
        if (!ALLOWED_KEY_SET.has(keys[i])) {
          droppedFieldCount++;
        }
      }

      const rawId = core.hasOwn(raw, 'id') ? raw.id : null;
      if (typeof rawId !== 'string' || !SAFE_ID_RE.test(rawId)) {
        return { entry: null, droppedFieldCount: droppedFieldCount + 1 };
      }

      const entry: SanitizedAuditEntry = { id: rawId };

      if (core.hasOwn(raw, 'slug') && raw.slug !== undefined) {
        if (typeof raw.slug === 'string') {
          const s = raw.slug.trim().toLowerCase();
          if (
            s &&
            s.length <= 120 &&
            /^[a-z0-9][a-z0-9._:/-]{0,119}$/.test(s) &&
            !core.isOsPath(s) &&
            !core.looksSecret(s)
          ) {
            entry.slug = s;
          } else {
            droppedFieldCount++;
          }
        } else {
          droppedFieldCount++;
        }
      }

      if (core.hasOwn(raw, 'urlOriginPath') && raw.urlOriginPath !== undefined) {
        if (typeof raw.urlOriginPath === 'string') {
          const urlRes = core.sanitizePublicUrl(raw.urlOriginPath);
          let isHub = false;
          if (urlRes.urlOriginPath) {
            try {
              const parsed = new URL(urlRes.urlOriginPath);
              const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
              if (
                host === 'registry.modelcontextprotocol.io' ||
                (host === 'github.com' &&
                  /^\/modelcontextprotocol\/registry(?:\/|$)/i.test(parsed.pathname))
              ) {
                isHub = true;
              }
            } catch {
              isHub = true;
            }
          }
          if (!urlRes.privateOffline && urlRes.urlOriginPath && !isHub) {
            entry.urlOriginPath = urlRes.urlOriginPath;
            if (urlRes.stripped) droppedFieldCount++;
          } else {
            droppedFieldCount++;
          }
        } else {
          droppedFieldCount++;
        }
      }

      if (core.hasOwn(raw, 'packageId') && raw.packageId !== undefined) {
        if (typeof raw.packageId === 'string') {
          const pkg = core.normalizePackageId(raw.packageId);
          if (pkg && !core.looksSecret(pkg)) {
            entry.packageId = pkg;
          } else {
            droppedFieldCount++;
          }
        } else {
          droppedFieldCount++;
        }
      }

      if (core.hasOwn(raw, 'repo') && raw.repo !== undefined) {
        if (typeof raw.repo === 'string') {
          const r = raw.repo.trim().toLowerCase();
          if (
            r &&
            r.length <= 140 &&
            r !== 'modelcontextprotocol/registry' &&
            /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100}$/.test(r) &&
            !core.looksSecret(r)
          ) {
            entry.repo = r;
          } else {
            droppedFieldCount++;
          }
        } else {
          droppedFieldCount++;
        }
      }

      if (core.hasOwn(raw, 'name') && raw.name !== undefined) {
        if (typeof raw.name === 'string') {
          const cleaned = raw.name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
          if (
            cleaned &&
            !core.looksSecret(cleaned) &&
            !core.isOsPath(cleaned) &&
            !ENV_ASSIGN_RE.test(cleaned)
          ) {
            entry.name = cleaned.slice(0, 80);
          } else {
            droppedFieldCount++;
          }
        } else {
          droppedFieldCount++;
        }
      }

      if (!entry.slug && !entry.urlOriginPath && !entry.packageId && !entry.repo && !entry.name) {
        return { entry: null, droppedFieldCount };
      }

      return { entry, droppedFieldCount };
    },
  };

  return {
    MAX_AUDIT_CLIENT_BYTES: MAX_CLIENT_BYTES,
    MAX_AUDIT_SERVER_BYTES: MAX_SERVER_BYTES,
    MAX_AUDIT_ENTRIES: MAX_ENTRIES,
    ALLOWED_AUDIT_ENTRY_KEYS: ALLOWED_KEYS,
    FORBIDDEN_AUDIT_KEYS_NORM: FORBIDDEN_KEYS,
    stripJsonCommentsAndTrailingCommas: core.stripJsonCommentsAndTrailingCommas,
    shannonEntropy: core.shannonEntropy,
    looksSecret: core.looksSecret,
    isPrivateOrLocalHostname: core.isPrivateOrLocalHostname,
    sanitizePublicUrl: core.sanitizePublicUrl,
    extractGitHubRepo: core.extractGitHubRepo,
    normalizePackageId: core.normalizePackageId,
    extractFromArgs: core.extractFromArgs,
    parseAndSanitizeConfig: core.parseAndSanitizeConfig,
    hasForbiddenAuditKeys: core.hasForbiddenAuditKeys,
    sanitizeServerDescriptor: core.sanitizeServerDescriptor,
  };
}

const _sanitizer = createAuditSanitizer();

export const stripJsonCommentsAndTrailingCommas = _sanitizer.stripJsonCommentsAndTrailingCommas;
export const shannonEntropy = _sanitizer.shannonEntropy;
export const looksSecret = _sanitizer.looksSecret;
export const isPrivateOrLocalHostname = _sanitizer.isPrivateOrLocalHostname;
export const sanitizePublicUrl = _sanitizer.sanitizePublicUrl;
export const extractGitHubRepo = _sanitizer.extractGitHubRepo;
export const normalizePackageId = _sanitizer.normalizePackageId;
export const extractFromArgs = _sanitizer.extractFromArgs;
export const parseAndSanitizeConfig = _sanitizer.parseAndSanitizeConfig;
export const hasForbiddenAuditKeys = _sanitizer.hasForbiddenAuditKeys;
export const sanitizeServerDescriptor = _sanitizer.sanitizeServerDescriptor;

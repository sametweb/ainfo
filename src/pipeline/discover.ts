import { COMMUNITY_SKILL_QUERIES, getCrawlerUserAgent, OFFICIAL_SKILL_REPOS } from '../constants.js';
import { isOptedOutCandidate, loadOptOutConfig } from '../overrides.js';
import { isAllowedByRobots, readResponseWithCap } from '../ssrf.js';
import type { ExtensionKind, OptOutConfig, TransportType } from '../types.js';

export { OFFICIAL_SKILL_REPOS } from '../constants.js';

export interface DiscoverMetrics {
  blockedByRobots: number;
  optOutSkipped: number;
  githubRateLimitRemaining?: number;
  errorCount: number;
}

export interface DiscoveredMcp {
  kind: 'mcp';
  registryId: string;
  slug: string;
  name: string;
  provider: string;
  description: string;
  version: string;
  sourceUrl: string;
  transport: TransportType;
  remoteUrl?: string;
  robotsBlocked?: boolean;
  installCommand: string;
  packageRegistry?: string;
  packageIdentifier?: string;
  rawServerJson: unknown;
}

export interface DiscoveredRepoFile {
  kind: Exclude<ExtensionKind, 'mcp'>;
  registryId: string;
  slug: string;
  repo: string;
  branch: string;
  filePath: string;
  rawUrl: string;
  sourceUrl: string;
  provider: string;
  hasScripts: boolean;
  refFilesCount: number;
  stars: number;
  repoLicense?: string;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function githubHeaders(accept = 'application/vnd.github+json'): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': getCrawlerUserAgent('crawler'),
    Accept: accept,
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelayMs(res: Response, attempt: number): number | null {
  const retryAfter = res.headers.get('retry-after');
  if (retryAfter) {
    const sec = Number(retryAfter);
    if (Number.isFinite(sec)) {
      if (sec > 60) return null; // Too long to wait politely inside a single run
      return Math.max(250, sec * 1000);
    }
  }
  const resetHeader = res.headers.get('x-ratelimit-reset');
  const remaining = res.headers.get('x-ratelimit-remaining');
  if (remaining === '0' && resetHeader) {
    const resetSec = Number(resetHeader);
    if (Number.isFinite(resetSec)) {
      const waitSec = resetSec - Math.floor(Date.now() / 1000);
      if (waitSec > 60) return null;
      if (waitSec > 0) return waitSec * 1000;
    }
  }
  const base = 500 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(8000, base + jitter);
}

export async function fetchGitHubWithPoliteness(
  url: string,
  options?: {
    accept?: string;
    timeoutMs?: number;
    maxBytes?: number;
    etagCache?: Map<string, { etag: string; body: string }>;
    metrics?: { githubRateLimitRemaining?: number };
    fetchFn?: typeof fetch;
  },
): Promise<{ ok: boolean; status: number; text: string }> {
  const fetchFn = options?.fetchFn ?? fetch;
  const maxBytes = options?.maxBytes ?? 2 * 1024 * 1024;
  const timeoutMs = options?.timeoutMs ?? 10000;
  const maxRetries = 2;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers = githubHeaders(options?.accept);
    const cached = options?.etagCache?.get(url);
    if (cached?.etag) {
      headers['If-None-Match'] = cached.etag;
    }

    const res = await fetchFn(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });

    const rlRemaining = res.headers.get('x-ratelimit-remaining');
    if (rlRemaining !== null && options?.metrics) {
      const parsed = Number(rlRemaining);
      if (Number.isFinite(parsed)) {
        options.metrics.githubRateLimitRemaining = parsed;
      }
    }

    if (res.status === 304 && cached) {
      await res.body?.cancel().catch(() => {});
      return { ok: true, status: 304, text: cached.body };
    }

    if ((res.status === 403 || res.status === 429) && attempt < maxRetries) {
      await res.body?.cancel().catch(() => {});
      const delayMs = parseRetryDelayMs(res, attempt);
      if (delayMs === null) {
        return { ok: false, status: res.status, text: '' };
      }
      await sleep(delayMs);
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, status: res.status, text: '' };
    }

    const text = await readResponseWithCap(res, maxBytes);
    const etag = res.headers.get('etag');
    if (etag && options?.etagCache) {
      options.etagCache.set(url, { etag, body: text });
    }
    return { ok: true, status: res.status, text };
  }

  return { ok: false, status: 429, text: '' };
}

interface RegistryServerEnvelope {
  server?: {
    name?: string;
    description?: string;
    version?: string;
    repository?: { url?: string };
    remotes?: Array<{ type?: string; url?: string }>;
    packages?: Array<{
      registryType?: string;
      registry_type?: string;
      identifier?: string;
      name?: string;
      transport?: { type?: string };
    }>;
  };
  _meta?: Record<string, unknown>;
}

/**
 * Stage 1A: Pull live MCP servers from the official Model Context Protocol Registry API.
 */
export async function discoverOfficialMcpRegistry(
  maxPages = 5,
  options?: {
    optOutConfig?: OptOutConfig;
    metrics?: DiscoverMetrics;
    checkRobots?: boolean;
  },
): Promise<DiscoveredMcp[]> {
  const byName = new Map<string, DiscoveredMcp>();
  const optOutConfig = options?.optOutConfig || loadOptOutConfig();
  const checkRobots = options?.checkRobots !== false;
  let cursor: string | undefined;

  if (checkRobots) {
    const registryAllowed = await isAllowedByRobots('https://registry.modelcontextprotocol.io/v0.1/servers');
    if (!registryAllowed) {
      if (options?.metrics) options.metrics.blockedByRobots++;
      return [];
    }
  }

  for (let page = 0; page < maxPages; page++) {
    const url = new URL('https://registry.modelcontextprotocol.io/v0.1/servers');
    url.searchParams.set('limit', '100');
    if (cursor) url.searchParams.set('cursor', cursor);

    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': getCrawlerUserAgent('crawler') },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.warn(`[discover:mcp] Registry page ${page + 1} failed: HTTP ${res.status}`);
      if (options?.metrics) options.metrics.errorCount++;
      break;
    }

    const data = (await res.json()) as {
      servers?: RegistryServerEnvelope[];
      metadata?: { nextCursor?: string; next_cursor?: string };
    };

    const entries = data.servers || [];
    for (const env of entries) {
      const s = env.server || (env as unknown as RegistryServerEnvelope['server']);
      if (!s?.name) continue;

      const rawName = s.name.trim();
      const [nsOrOwner, ...rest] = rawName.split('/');
      const shortName = rest.length > 0 ? rest.join('/') : rawName;
      // Preserve full namespace without naive reverse-DNS segment spoofing
      const provider = nsOrOwner;

      const remote = (s.remotes || []).find((r) => r.url && r.url.startsWith('http'));
      const pkg = (s.packages || [])[0];
      const pkgType = pkg?.registryType || pkg?.registry_type || '';
      const pkgId = pkg?.identifier || pkg?.name || '';

      let transport: TransportType = 'stdio';
      let installCommand = '';
      if (remote?.url) {
        transport = 'remote-http';
        installCommand = remote.url;
      } else if (pkgType === 'npm' && pkgId) {
        installCommand = `npx -y ${pkgId}`;
      } else if (pkgType === 'pypi' && pkgId) {
        installCommand = `uvx ${pkgId}`;
      } else if (pkgType === 'oci' && pkgId) {
        installCommand = `docker run -i --rm ${pkgId}`;
      } else {
        installCommand = s.repository?.url || rawName;
      }

      const slug = `mcp-${slugify(rawName)}`;
      const sourceUrl =
        s.repository?.url ||
        `https://registry.modelcontextprotocol.io/v0.1/servers/${encodeURIComponent(rawName)}/versions/latest`;

      if (
        isOptedOutCandidate(
          {
            slug,
            registryId: rawName,
            sourceUrl,
            remoteUrl: remote?.url,
          },
          optOutConfig,
        )
      ) {
        if (options?.metrics) options.metrics.optOutSkipped++;
        continue;
      }

      const item: DiscoveredMcp = {
        kind: 'mcp',
        registryId: rawName,
        slug,
        name: shortName,
        provider,
        description: (s.description || '').trim(),
        version: s.version || 'latest',
        sourceUrl,
        transport,
        remoteUrl: remote?.url,
        installCommand,
        packageRegistry: pkgType || undefined,
        packageIdentifier: pkgId || undefined,
        rawServerJson: s,
      };

      const existing = byName.get(rawName);
      if (!existing || item.version > existing.version) {
        byName.set(rawName, item);
      }
    }

    cursor = data.metadata?.nextCursor || data.metadata?.next_cursor;
    if (!cursor || entries.length === 0) break;
  }

  return Array.from(byName.values());
}

async function scanGitHubRepoForExtensions(
  repo: string,
  maxPerRepo: number,
  options: {
    optOutConfig: OptOutConfig;
    metrics?: DiscoverMetrics;
    etagCache: Map<string, { etag: string; body: string }>;
  },
): Promise<DiscoveredRepoFile[]> {
  const discovered: DiscoveredRepoFile[] = [];
  const { optOutConfig, metrics, etagCache } = options;

  if (
    isOptedOutCandidate(
      {
        repo,
        sourceUrl: `https://github.com/${repo}`,
      },
      optOutConfig,
    )
  ) {
    if (metrics) metrics.optOutSkipped++;
    return discovered;
  }

  try {
    const metaRes = await fetchGitHubWithPoliteness(`https://api.github.com/repos/${repo}`, {
      timeoutMs: 10000,
      etagCache,
      metrics,
    });
    if (!metaRes.ok) {
      if (metrics) metrics.errorCount++;
      return discovered;
    }

    const meta = JSON.parse(metaRes.text) as {
      default_branch?: string;
      stargazers_count?: number;
      license?: { spdx_id?: string | null } | null;
    };
    const branch = meta.default_branch || 'main';
    const stars = meta.stargazers_count || 0;
    const rawSpdx = meta.license?.spdx_id?.trim();
    const repoLicense = rawSpdx && rawSpdx !== 'NOASSERTION' ? rawSpdx : undefined;

    const treeRes = await fetchGitHubWithPoliteness(
      `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      {
        timeoutMs: 12000,
        maxBytes: 5 * 1024 * 1024,
        etagCache,
        metrics,
      },
    );
    if (!treeRes.ok) {
      if (metrics) metrics.errorCount++;
      return discovered;
    }

    const treeData = JSON.parse(treeRes.text) as {
      tree?: Array<{ path?: string; type?: string }>;
    };
    const paths = (treeData.tree || [])
      .filter((e) => e.type === 'blob' && typeof e.path === 'string')
      .map((e) => e.path as string);

    const provider = repo.split('/')[0];
    let addedForRepo = 0;

    // 1. Discover SKILL.md files
    for (const p of paths) {
      if (addedForRepo >= maxPerRepo) break;
      if (!p.endsWith('/SKILL.md') && p !== 'SKILL.md') continue;
      if (
        p.startsWith('plugins/') &&
        paths.some((other) => other.startsWith('skills/') && other.endsWith('/SKILL.md'))
      ) {
        continue;
      }

      const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      const dirPrefix = dir ? `${dir}/` : '';
      const hasScripts = paths.some((x) => x.startsWith(`${dirPrefix}scripts/`));
      const refFilesCount = paths.filter((x) => x.startsWith(`${dirPrefix}references/`)).length;
      const folderName = dir ? dir.split('/').pop() || repo.split('/')[1] : repo.split('/')[1];

      const slug = `skill-${slugify(`${provider}-${folderName}`)}`;
      const registryId = `${repo}:${p}`;
      const sourceUrl = `https://github.com/${repo}/blob/${branch}/${p}`;
      if (isOptedOutCandidate({ slug, registryId, repo, sourceUrl }, optOutConfig)) {
        if (metrics) metrics.optOutSkipped++;
        continue;
      }

      discovered.push({
        kind: 'skill',
        registryId,
        slug,
        repo,
        branch,
        filePath: p,
        rawUrl: `https://raw.githubusercontent.com/${repo}/${branch}/${p}`,
        sourceUrl,
        provider,
        hasScripts,
        refFilesCount,
        stars,
        repoLicense,
      });
      addedForRepo++;
    }

    // 2. Discover plugin manifests (plugin.json / marketplace.json)
    for (const p of paths) {
      if (addedForRepo >= maxPerRepo + 20) break;
      if (!p.endsWith('plugin.json') && !p.endsWith('marketplace.json')) continue;
      if (p.includes('node_modules/') || p.includes('test')) continue;
      const folderName = p.includes('/') ? p.split('/').slice(-2, -1)[0] : repo.split('/')[1];

      const slug = `plugin-${slugify(`${provider}-${folderName}`)}`;
      const registryId = `${repo}:${p}`;
      const sourceUrl = `https://github.com/${repo}/blob/${branch}/${p}`;
      if (isOptedOutCandidate({ slug, registryId, repo, sourceUrl }, optOutConfig)) {
        if (metrics) metrics.optOutSkipped++;
        continue;
      }

      discovered.push({
        kind: 'plugin',
        registryId,
        slug,
        repo,
        branch,
        filePath: p,
        rawUrl: `https://raw.githubusercontent.com/${repo}/${branch}/${p}`,
        sourceUrl,
        provider,
        hasScripts: false,
        refFilesCount: 0,
        stars,
        repoLicense,
      });
      addedForRepo++;
    }

    // 3. Discover subagent definitions (.claude/agents/*.md, agents/*.md, or *.agent.md)
    for (const p of paths) {
      if (addedForRepo >= maxPerRepo + 45) break;
      const isAgentsDirMd = /(^|\/)agents\/[^/]+\.md$/i.test(p);
      const isDotAgentMd = /\.agent\.md$/i.test(p);
      if (!isAgentsDirMd && !isDotAgentMd) continue;
      if (/readme\.md$/i.test(p)) continue;
      const agentFile = p
        .split('/')
        .pop()!
        .replace(/\.agent\.md$/i, '')
        .replace(/\.md$/i, '');

      const slug = `agent-${slugify(`${provider}-${agentFile}`)}`;
      const registryId = `${repo}:${p}`;
      const sourceUrl = `https://github.com/${repo}/blob/${branch}/${p}`;
      if (isOptedOutCandidate({ slug, registryId, repo, sourceUrl }, optOutConfig)) {
        if (metrics) metrics.optOutSkipped++;
        continue;
      }

      discovered.push({
        kind: 'agent',
        registryId,
        slug,
        repo,
        branch,
        filePath: p,
        rawUrl: `https://raw.githubusercontent.com/${repo}/${branch}/${p}`,
        sourceUrl,
        provider,
        hasScripts: false,
        refFilesCount: 0,
        stars,
        repoLicense,
      });
      addedForRepo++;
    }
  } catch (err) {
    if (metrics) metrics.errorCount++;
    console.warn(`[discover:skills] Failed repo ${repo}:`, err instanceof Error ? err.message : String(err));
  }

  return discovered;
}

/**
 * Stage 1B: Discover real SKILL.md, plugin.json, and agent definitions from official GitHub repos
 * via the GitHub Git Trees API.
 */
export async function discoverOfficialSkillsAndPlugins(
  maxPerRepo = 40,
  options?: {
    optOutConfig?: OptOutConfig;
    metrics?: DiscoverMetrics;
    etagCache?: Map<string, { etag: string; body: string }>;
  },
): Promise<DiscoveredRepoFile[]> {
  const discovered: DiscoveredRepoFile[] = [];
  const optOutConfig = options?.optOutConfig || loadOptOutConfig();
  const etagCache = options?.etagCache || new Map<string, { etag: string; body: string }>();

  for (const repo of OFFICIAL_SKILL_REPOS) {
    const found = await scanGitHubRepoForExtensions(repo, maxPerRepo, {
      optOutConfig,
      metrics: options?.metrics,
      etagCache,
    });
    discovered.push(...found);
  }

  return discovered;
}

/**
 * Stage 1C: Discover additional high-star community SKILL.md, plugin, and agent repos via
 * GitHub Search API topics (never granted CURATED_OFFICIAL_REPO trust bonus).
 */
export async function discoverCommunitySkillsAndPlugins(
  maxRepos = 35,
  maxPerRepo = 25,
  options?: {
    optOutConfig?: OptOutConfig;
    metrics?: DiscoverMetrics;
    etagCache?: Map<string, { etag: string; body: string }>;
  },
): Promise<DiscoveredRepoFile[]> {
  if (maxRepos <= 0) return [];
  const optOutConfig = options?.optOutConfig || loadOptOutConfig();
  const etagCache = options?.etagCache || new Map<string, { etag: string; body: string }>();
  const officialSet = new Set<string>(OFFICIAL_SKILL_REPOS.map((r) => r.toLowerCase()));
  const seenRepos = new Set<string>();
  const candidateRepos: string[] = [];

  for (const q of COMMUNITY_SKILL_QUERIES) {
    if (candidateRepos.length >= maxRepos) break;
    const searchUrl = new URL('https://api.github.com/search/repositories');
    searchUrl.searchParams.set('q', q);
    searchUrl.searchParams.set('sort', 'stars');
    searchUrl.searchParams.set('order', 'desc');
    searchUrl.searchParams.set('per_page', '25');

    try {
      const res = await fetchGitHubWithPoliteness(searchUrl.toString(), {
        timeoutMs: 10000,
        etagCache,
        metrics: options?.metrics,
      });
      if (!res.ok) continue;
      const data = JSON.parse(res.text) as {
        items?: Array<{ full_name?: string; archived?: boolean; fork?: boolean }>;
      };
      for (const item of data.items || []) {
        if (candidateRepos.length >= maxRepos) break;
        const fullName = item.full_name?.trim();
        if (!fullName || item.archived || item.fork) continue;
        const key = fullName.toLowerCase();
        if (officialSet.has(key) || seenRepos.has(key)) continue;
        seenRepos.add(key);
        candidateRepos.push(fullName);
      }
    } catch (err) {
      if (options?.metrics) options.metrics.errorCount++;
      console.warn(
        `[discover:community] Query "${q}" failed:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  const discovered: DiscoveredRepoFile[] = [];
  for (const repo of candidateRepos) {
    const found = await scanGitHubRepoForExtensions(repo, maxPerRepo, {
      optOutConfig,
      metrics: options?.metrics,
      etagCache,
    });
    discovered.push(...found);
  }
  return discovered;
}

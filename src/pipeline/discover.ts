import type { ExtensionKind, TransportType } from '../types.js';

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
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'ainfo-dev-crawler/1.0 (+https://ainfo.dev)',
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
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
export async function discoverOfficialMcpRegistry(maxPages = 5): Promise<DiscoveredMcp[]> {
  const byName = new Map<string, DiscoveredMcp>();
  let cursor: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const url = new URL('https://registry.modelcontextprotocol.io/v0.1/servers');
    url.searchParams.set('limit', '100');
    if (cursor) url.searchParams.set('cursor', cursor);

    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': 'ainfo-dev-crawler/1.0 (+https://ainfo.dev)' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.warn(`[discover:mcp] Registry page ${page + 1} failed: HTTP ${res.status}`);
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
      const provider = nsOrOwner.includes('.')
        ? nsOrOwner.split('.').reverse()[0] || nsOrOwner
        : nsOrOwner;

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

      const item: DiscoveredMcp = {
        kind: 'mcp',
        registryId: rawName,
        slug: `mcp-${slugify(rawName)}`,
        name: shortName,
        provider,
        description: (s.description || '').trim(),
        version: s.version || 'latest',
        sourceUrl: s.repository?.url || `https://registry.modelcontextprotocol.io/v0.1/servers/${encodeURIComponent(rawName)}/versions/latest`,
        transport,
        remoteUrl: remote?.url,
        installCommand,
        packageRegistry: pkgType || undefined,
        packageIdentifier: pkgId || undefined,
        rawServerJson: s,
      };

      // Deduplicate versions: keep latest seen per server name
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

/**
 * Curated high-signal official repositories hosting Agent Skills (SKILL.md), Plugins, & Subagents.
 */
const OFFICIAL_SKILL_REPOS = [
  'anthropics/skills',
  'vercel-labs/agent-skills',
  'cloudflare/skills',
  'expo/skills',
  'google/skills',
  'supabase/agent-skills',
  'stripe/ai',
  'angular/skills',
  'firebase/agent-skills',
];

/**
 * Stage 1B: Discover real SKILL.md, plugin.json, and agent definitions from official GitHub repos
 * via the GitHub Git Trees API (1 API call per repo — zero scraping, respects rate limits!).
 */
export async function discoverOfficialSkillsAndPlugins(maxPerRepo = 40): Promise<DiscoveredRepoFile[]> {
  const discovered: DiscoveredRepoFile[] = [];

  for (const repo of OFFICIAL_SKILL_REPOS) {
    try {
      const metaRes = await fetch(`https://api.github.com/repos/${repo}`, {
        headers: githubHeaders(),
        signal: AbortSignal.timeout(10000),
      });
      if (!metaRes.ok) continue;
      const meta = (await metaRes.json()) as {
        default_branch?: string;
        stargazers_count?: number;
      };
      const branch = meta.default_branch || 'main';
      const stars = meta.stargazers_count || 0;

      const treeRes = await fetch(
        `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
        {
          headers: githubHeaders(),
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!treeRes.ok) continue;
      const treeData = (await treeRes.json()) as {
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
        // Skip duplicate plugin-bundled copies if repo also has top-level skills/
        if (p.startsWith('plugins/') && paths.some((other) => other.startsWith('skills/') && other.endsWith('/SKILL.md'))) {
          continue;
        }

        const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
        const dirPrefix = dir ? `${dir}/` : '';
        const hasScripts = paths.some((x) => x.startsWith(`${dirPrefix}scripts/`));
        const refFilesCount = paths.filter((x) => x.startsWith(`${dirPrefix}references/`)).length;
        const folderName = dir ? dir.split('/').pop() || repo.split('/')[1] : repo.split('/')[1];

        discovered.push({
          kind: 'skill',
          registryId: `${repo}:${p}`,
          slug: `skill-${slugify(`${provider}-${folderName}`)}`,
          repo,
          branch,
          filePath: p,
          rawUrl: `https://raw.githubusercontent.com/${repo}/${branch}/${p}`,
          sourceUrl: `https://github.com/${repo}/blob/${branch}/${p}`,
          provider,
          hasScripts,
          refFilesCount,
          stars,
        });
        addedForRepo++;
      }

      // 2. Discover plugin manifests (plugin.json / marketplace.json)
      for (const p of paths) {
        if (addedForRepo >= maxPerRepo + 10) break;
        if (!p.endsWith('plugin.json') && !p.endsWith('marketplace.json')) continue;
        if (p.includes('node_modules/') || p.includes('test')) continue;
        const folderName = p.includes('/') ? p.split('/').slice(-2, -1)[0] : repo.split('/')[1];
        discovered.push({
          kind: 'plugin',
          registryId: `${repo}:${p}`,
          slug: `plugin-${slugify(`${provider}-${folderName}`)}`,
          repo,
          branch,
          filePath: p,
          rawUrl: `https://raw.githubusercontent.com/${repo}/${branch}/${p}`,
          sourceUrl: `https://github.com/${repo}/blob/${branch}/${p}`,
          provider,
          hasScripts: false,
          refFilesCount: 0,
          stars,
        });
        addedForRepo++;
      }

      // 3. Discover subagent definitions (.claude/agents/*.md or agents/*.md)
      for (const p of paths) {
        if (addedForRepo >= maxPerRepo + 18) break;
        if (!/(^|\/)agents\/[^/]+\.md$/i.test(p)) continue;
        if (/readme\.md$/i.test(p)) continue;
        const agentFile = p.split('/').pop()!.replace(/\.md$/i, '');
        discovered.push({
          kind: 'agent',
          registryId: `${repo}:${p}`,
          slug: `agent-${slugify(`${provider}-${agentFile}`)}`,
          repo,
          branch,
          filePath: p,
          rawUrl: `https://raw.githubusercontent.com/${repo}/${branch}/${p}`,
          sourceUrl: `https://github.com/${repo}/blob/${branch}/${p}`,
          provider,
          hasScripts: false,
          refFilesCount: 0,
          stars,
        });
        addedForRepo++;
      }
    } catch (err) {
      console.warn(`[discover:skills] Failed repo ${repo}:`, err instanceof Error ? err.message : String(err));
    }
  }

  return discovered;
}

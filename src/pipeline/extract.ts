import {
  getCrawlerUserAgent,
  MAX_DESCRIPTION_CHARS,
  MAX_TOOL_DESCRIPTION_CHARS,
} from '../constants.js';
import { applyContestedOverlay, loadContestedConfig } from '../overrides.js';
import { computeScores, GENERIC_COLLISION_TOOL_NAMES } from '../scorer.js';
import { auditSecurity } from '../security.js';
import { isAllowedByRobots, type LookupFn, readResponseWithCap, safeFetch } from '../ssrf.js';
import { countJsonTokens, countTokens } from '../tokenizer.js';
import type { ContestedConfig, ExtensionRecord, MeasurementMethod, ToolSummary } from '../types.js';
import { type DiscoveredMcp, type DiscoveredRepoFile, fetchGitHubWithPoliteness } from './discover.js';

export interface RawMcpTool {
  name?: string;
  description?: string;
  inputSchema?: unknown;
}

export interface ExtractMetrics {
  blockedByRobots: number;
  ssrfBlockedCount: number;
  githubRateLimitRemaining?: number;
  errorCount: number;
}

const MAX_PROBE_BYTES = 2 * 1024 * 1024;
const MAX_REPO_FILE_BYTES = 1024 * 1024;

function isAllowedMcpContentType(headerValue: string | null): boolean {
  if (!headerValue) return false;
  const mediaType = headerValue.split(';')[0].trim().toLowerCase();
  return mediaType === 'application/json' || mediaType === 'text/event-stream';
}

/**
 * Safely probes a remote HTTP/Streamable-HTTP MCP server via read-only JSON-RPC `initialize` -> `tools/list`.
 * Enforces SSRF protection, redirect validation, response size caps, Content-Type validation, and robots.txt.
 */
export async function probeRemoteMcpTools(
  remoteUrl: string,
  options?: {
    fetchFn?: typeof fetch;
    lookupFn?: LookupFn;
    checkRobots?: boolean;
    metrics?: ExtractMetrics;
  },
): Promise<RawMcpTool[] | null> {
  try {
    if (options?.checkRobots !== false) {
      const allowed = await isAllowedByRobots(remoteUrl, {
        fetchFn: options?.fetchFn,
        lookupFn: options?.lookupFn,
      });
      if (!allowed) {
        if (options?.metrics) options.metrics.blockedByRobots++;
        return null;
      }
    }

    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'User-Agent': getCrawlerUserAgent('auditor'),
    };

    const initRes = await safeFetch(remoteUrl, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'ainfo-dev-auditor', version: '1.0.0' },
        },
      }),
      timeoutMs: 4500,
      maxRedirects: 2,
      maxBytes: MAX_PROBE_BYTES,
      fetchFn: options?.fetchFn,
      lookupFn: options?.lookupFn,
    });

    if (!initRes.ok) {
      await initRes.body?.cancel().catch(() => {});
      return null;
    }

    const sessionId = initRes.headers.get('mcp-session-id');
    await initRes.body?.cancel().catch(() => {});

    const listHeaders: Record<string, string> = { ...baseHeaders };
    if (sessionId) listHeaders['mcp-session-id'] = sessionId;

    const listRes = await safeFetch(remoteUrl, {
      method: 'POST',
      headers: listHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      }),
      timeoutMs: 4500,
      maxRedirects: 2,
      maxBytes: MAX_PROBE_BYTES,
      fetchFn: options?.fetchFn,
      lookupFn: options?.lookupFn,
    });

    if (!listRes.ok) {
      await listRes.body?.cancel().catch(() => {});
      return null;
    }

    if (!isAllowedMcpContentType(listRes.headers.get('content-type'))) {
      await listRes.body?.cancel().catch(() => {});
      return null;
    }

    const rawText = await readResponseWithCap(listRes, MAX_PROBE_BYTES);

    // Handle either direct JSON or SSE (`data: {...}`)
    let payload: { result?: { tools?: RawMcpTool[] } } | null = null;
    if (rawText.trim().startsWith('{')) {
      payload = JSON.parse(rawText) as { result?: { tools?: RawMcpTool[] } };
    } else {
      for (const line of rawText.split('\n')) {
        if (line.startsWith('data:')) {
          const chunk = line.slice(5).trim();
          if (chunk.startsWith('{') && chunk.includes('"tools"')) {
            payload = JSON.parse(chunk) as { result?: { tools?: RawMcpTool[] } };
            break;
          }
        }
      }
    }

    const tools = payload?.result?.tools;
    if (Array.isArray(tools) && tools.length > 0) {
      return tools;
    }
    return null;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('SSRF') && options?.metrics) {
      options.metrics.ssrfBlockedCount++;
    }
    return null;
  }
}

export async function extractAndScoreMcp(
  item: DiscoveredMcp,
  options?: {
    fetchFn?: typeof fetch;
    lookupFn?: LookupFn;
    checkRobots?: boolean;
    contestedConfig?: ContestedConfig;
    metrics?: ExtractMetrics;
  },
): Promise<ExtensionRecord> {
  let tools: ToolSummary[] = [];
  let startupTokens = 0;
  let measurementMethod: MeasurementMethod = 'registry-metadata';
  let textCorpus = `${item.name}\n${item.description}\n${item.installCommand}`;

  // 1. If remote HTTP MCP (and not blocked by robots.txt), attempt live safe `tools/list` probe
  if (item.transport === 'remote-http' && item.remoteUrl && !item.robotsBlocked) {
    const liveTools = await probeRemoteMcpTools(item.remoteUrl, {
      fetchFn: options?.fetchFn,
      lookupFn: options?.lookupFn,
      checkRobots: options?.checkRobots,
      metrics: options?.metrics,
    });
    if (liveTools && liveTools.length > 0) {
      measurementMethod = 'live-mcp-probe';
      tools = liveTools.map((t) => {
        const name = (t.name || 'unnamed_tool').trim();
        const desc = (t.description || '').trim();
        const tokens = countJsonTokens(t);
        return {
          name,
          description: desc.slice(0, MAX_TOOL_DESCRIPTION_CHARS),
          tokens,
          isCollisionProne: GENERIC_COLLISION_TOOL_NAMES.has(name.toLowerCase()),
        };
      });
      startupTokens = countJsonTokens(liveTools);
      textCorpus += '\n' + liveTools.map((t) => `${t.name || ''} ${t.description || ''}`).join('\n');
    }
  }

  // 2. Fallback when auth-gated, robots-disallowed, or STDIO-only: estimate from registry metadata
  if (measurementMethod === 'registry-metadata') {
    const metaTokens = countJsonTokens(item.rawServerJson);
    startupTokens = Math.max(450, Math.round(metaTokens * 2.4));
  }

  const security = auditSecurity({
    kind: 'mcp',
    transport: item.transport,
    textCorpus,
    sourceUrl: item.sourceUrl,
    remoteUrl: item.remoteUrl,
    provider: item.provider,
    registryId: item.registryId,
  });

  const scores = computeScores({
    kind: 'mcp',
    startupTokens,
    activationTokens: 0,
    tools,
    securityScore: security.securityScore,
    findings: security.findings,
    hasDescription: item.description.length > 10,
    hasSourceUrl: Boolean(item.sourceUrl),
    estimated: measurementMethod === 'registry-metadata',
  });

  const avgTokensPerTool =
    tools.length > 0 ? Math.round(startupTokens / tools.length) : startupTokens;

  const tags = new Set<string>(['mcp', item.transport]);
  if (item.packageRegistry) tags.add(item.packageRegistry);
  if (measurementMethod === 'live-mcp-probe') tags.add('live-verified');
  if (startupTokens <= 1500) tags.add('lean');
  if (startupTokens >= 8000) tags.add('heavy-context');

  const rawDesc = (item.description || `Model Context Protocol server (${item.registryId}).`).slice(
    0,
    MAX_DESCRIPTION_CHARS,
  );

  const rec: ExtensionRecord = {
    slug: item.slug,
    name: item.name,
    kind: 'mcp',
    provider: item.provider,
    description: rawDesc,
    sourceUrl: item.sourceUrl,
    registryId: item.registryId,
    version: item.version,
    transport: item.transport,
    measurementMethod,
    estimated: measurementMethod === 'registry-metadata',
    installCommand: item.installCommand,
    remoteUrl: item.remoteUrl,
    startupTokens,
    activationTokens: 0,
    totalTokens: startupTokens,
    toolCount: tools.length,
    avgTokensPerTool,
    tools,
    collisionTools: scores.collisionTools,
    efficiencyScore: scores.efficiencyScore,
    securityScore: security.securityScore,
    ergonomicsScore: scores.ergonomicsScore,
    overallScore: scores.overallScore,
    grade: scores.grade,
    verdict: scores.verdict,
    findings: security.findings,
    tags: Array.from(tags),
    compatibleClients:
      item.transport === 'remote-http'
        ? ['Claude Code', 'Cursor', 'Antigravity', 'Windsurf', 'Codex']
        : ['Claude Code', 'Cursor', 'Claude Desktop', 'Antigravity'],
    auditedAt: new Date().toISOString(),
  };

  return applyContestedOverlay(rec, options?.contestedConfig || loadContestedConfig());
}

function parseFrontmatter(markdown: string): {
  name?: string;
  description?: string;
  license?: string;
  frontmatterText: string;
  bodyText: string;
} {
  const clean = markdown.startsWith('\uFEFF') ? markdown.slice(1) : markdown;
  const match = clean.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatterText: '', bodyText: markdown };
  }

  const fm = match[1];
  const bodyText = match[2] || '';
  const nameMatch = fm.match(/^name:\s*["']?([^\n"']+)["']?/m);
  const licenseMatch = fm.match(/^license:\s*["']?([^\n"']+)["']?/m);

  let description = '';
  const descIdx = fm.search(/^description:/m);
  if (descIdx !== -1) {
    const rest = fm.slice(descIdx + 'description:'.length);
    const lines = rest.split(/\r?\n/);
    const first = lines[0].trim();
    if (first === '>' || first === '|-' || first === '>-' || first === '|') {
      const collected: string[] = [];
      for (let i = 1; i < lines.length; i++) {
        if (/^\s+/.test(lines[i])) collected.push(lines[i].trim());
        else break;
      }
      description = collected.join(' ');
    } else {
      description = first.replace(/^["']|["']$/g, '');
    }
  }

  return {
    name: nameMatch?.[1]?.trim(),
    description: description.trim(),
    license: licenseMatch?.[1]?.trim(),
    frontmatterText: fm,
    bodyText,
  };
}

export async function extractAndScoreRepoFile(
  item: DiscoveredRepoFile,
  options?: {
    etagCache?: Map<string, { etag: string; body: string }>;
    contestedConfig?: ContestedConfig;
    metrics?: ExtractMetrics;
    fetchFn?: typeof fetch;
  },
): Promise<ExtensionRecord | null> {
  try {
    const [owner, repoName] = item.repo.split('/');
    const encodedPath = item.filePath.split('/').map(encodeURIComponent).join('/');
    const contentsUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/contents/${encodedPath}?ref=${encodeURIComponent(item.branch)}`;

    const res = await fetchGitHubWithPoliteness(contentsUrl, {
      accept: 'application/vnd.github.raw+json',
      timeoutMs: 10000,
      maxBytes: MAX_REPO_FILE_BYTES,
      etagCache: options?.etagCache,
      metrics: options?.metrics,
      fetchFn: options?.fetchFn,
    });
    if (!res.ok) {
      if (options?.metrics) options.metrics.errorCount++;
      return null;
    }

    const content = res.text;
    if (!content.trim()) return null;

    let name = item.filePath.split('/').slice(-2, -1)[0] || item.repo.split('/')[1];
    let description = '';
    let license: string | undefined;
    let startupTokens = 0;
    let activationTokens = 0;

    if (item.kind === 'plugin' && item.filePath.endsWith('.json')) {
      const parsed = JSON.parse(content) as {
        name?: string;
        description?: string;
        version?: string;
        license?: string;
      };
      name = parsed.name || name;
      description = parsed.description || `Agent plugin bundle from ${item.repo}.`;
      license = parsed.license || item.repoLicense;
      startupTokens = countTokens(`${name}: ${description}`);
      activationTokens = countTokens(content);
    } else {
      const fm = parseFrontmatter(content);
      if (fm.name) name = fm.name;
      description =
        fm.description ||
        content
          .replace(/^\uFEFF/, '')
          .replace(/^---[\s\S]*?---/, '')
          .replace(/[#>*`]/g, '')
          .trim()
          .split(/\r?\n/)
          .find((l) => l.trim().length > 20)
          ?.slice(0, 220) ||
        `Agent ${item.kind} from ${item.repo}.`;
      license = fm.license || item.repoLicense;

      startupTokens = countTokens(`${name}: ${description}`);
      activationTokens = countTokens(fm.bodyText);
    }

    const security = auditSecurity({
      kind: item.kind,
      transport: item.kind === 'plugin' ? 'bundle' : 'markdown',
      textCorpus: content,
      sourceUrl: item.sourceUrl,
      hasScripts: item.hasScripts,
      license,
      provider: item.provider,
      registryId: item.registryId,
    });

    const scores = computeScores({
      kind: item.kind,
      startupTokens,
      activationTokens,
      tools: [],
      securityScore: security.securityScore,
      findings: security.findings,
      hasDescription: description.length > 15,
      hasSourceUrl: true,
    });

    const tags = new Set<string>([item.kind, item.provider.toLowerCase()]);
    if (item.hasScripts) tags.add('has-scripts');
    if (item.refFilesCount > 0) tags.add('multi-file');
    if (startupTokens <= 80 && activationTokens <= 2500) tags.add('lean');
    if (activationTokens > 5500) tags.add('large-prompt');

    const installCommand =
      item.kind === 'skill'
        ? `npx skills add ${item.repo}`
        : `git clone https://github.com/${item.repo}.git`;

    const rec: ExtensionRecord = {
      slug: item.slug,
      name,
      kind: item.kind,
      provider: item.provider,
      description: description.slice(0, MAX_DESCRIPTION_CHARS),
      sourceUrl: item.sourceUrl,
      registryId: item.registryId,
      version: item.branch,
      transport: item.kind === 'plugin' ? 'bundle' : 'markdown',
      measurementMethod: 'static-skill-md',
      estimated: false,
      installCommand,
      license,
      stars: item.stars,
      startupTokens,
      activationTokens,
      totalTokens: startupTokens + activationTokens,
      toolCount: 0,
      avgTokensPerTool: 0,
      tools: [],
      collisionTools: [],
      efficiencyScore: scores.efficiencyScore,
      securityScore: security.securityScore,
      ergonomicsScore: scores.ergonomicsScore,
      overallScore: scores.overallScore,
      grade: scores.grade,
      verdict: scores.verdict,
      findings: security.findings,
      tags: Array.from(tags),
      compatibleClients: ['Claude Code', 'Cursor', 'Antigravity', 'Codex', 'GitHub Copilot'],
      auditedAt: new Date().toISOString(),
    };

    return applyContestedOverlay(rec, options?.contestedConfig || loadContestedConfig());
  } catch {
    if (options?.metrics) options.metrics.errorCount++;
    return null;
  }
}

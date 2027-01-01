import { computeScores, GENERIC_COLLISION_TOOL_NAMES } from '../scorer.js';
import { auditSecurity } from '../security.js';
import { countJsonTokens, countTokens } from '../tokenizer.js';
import type { ExtensionRecord, MeasurementMethod, ToolSummary } from '../types.js';
import type { DiscoveredMcp, DiscoveredRepoFile } from './discover.js';

interface RawMcpTool {
  name?: string;
  description?: string;
  inputSchema?: unknown;
}

/**
 * Safely probes a remote HTTP/Streamable-HTTP MCP server via JSON-RPC `initialize` -> `tools/list`.
 * Never executes any code locally. Returns null if auth-gated or unreachable.
 */
async function probeRemoteMcpTools(remoteUrl: string): Promise<RawMcpTool[] | null> {
  try {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'User-Agent': 'ainfo-dev-auditor/1.0 (+https://ainfo.dev)',
    };

    const initRes = await fetch(remoteUrl, {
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
      signal: AbortSignal.timeout(4500),
    });

    if (!initRes.ok) return null;

    const sessionId = initRes.headers.get('mcp-session-id');
    const listHeaders = { ...baseHeaders };
    if (sessionId) listHeaders['mcp-session-id'] = sessionId;

    const listRes = await fetch(remoteUrl, {
      method: 'POST',
      headers: listHeaders,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (!listRes.ok) return null;
    const rawText = await listRes.text();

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
  } catch {
    return null;
  }
}

export async function extractAndScoreMcp(item: DiscoveredMcp): Promise<ExtensionRecord> {
  let tools: ToolSummary[] = [];
  let startupTokens = 0;
  let measurementMethod: MeasurementMethod = 'registry-metadata';
  let textCorpus = `${item.name}\n${item.description}\n${item.installCommand}`;

  // 1. If remote HTTP MCP, attempt live safe `tools/list` probe
  if (item.transport === 'remote-http' && item.remoteUrl) {
    const liveTools = await probeRemoteMcpTools(item.remoteUrl);
    if (liveTools && liveTools.length > 0) {
      measurementMethod = 'live-mcp-probe';
      tools = liveTools.map((t) => {
        const name = (t.name || 'unnamed_tool').trim();
        const desc = (t.description || '').trim();
        const tokens = countJsonTokens(t);
        return {
          name,
          description: desc.slice(0, 180),
          tokens,
          isCollisionProne: GENERIC_COLLISION_TOOL_NAMES.has(name.toLowerCase()),
        };
      });
      startupTokens = countJsonTokens(liveTools);
      textCorpus += '\n' + liveTools.map((t) => `${t.name || ''} ${t.description || ''}`).join('\n');
    }
  }

  // 2. Fallback when auth-gated or STDIO-only: tokenize registry metadata + conservative schema envelope
  if (measurementMethod === 'registry-metadata') {
    const metaTokens = countJsonTokens(item.rawServerJson);
    // Estimate typical MCP schema overhead proportional to registry metadata richness when unprobed
    startupTokens = Math.max(450, Math.round(metaTokens * 2.4));
  }

  const security = auditSecurity({
    kind: 'mcp',
    transport: item.transport,
    textCorpus,
    sourceUrl: item.sourceUrl,
    remoteUrl: item.remoteUrl,
    provider: item.provider,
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
  });

  const avgTokensPerTool =
    tools.length > 0 ? Math.round(startupTokens / tools.length) : startupTokens;

  const tags = new Set<string>(['mcp', item.transport]);
  if (item.packageRegistry) tags.add(item.packageRegistry);
  if (measurementMethod === 'live-mcp-probe') tags.add('live-verified');
  if (startupTokens <= 1500) tags.add('lean');
  if (startupTokens >= 8000) tags.add('heavy-context');

  return {
    slug: item.slug,
    name: item.name,
    kind: 'mcp',
    provider: item.provider,
    description: item.description || `Model Context Protocol server (${item.registryId}).`,
    sourceUrl: item.sourceUrl,
    registryId: item.registryId,
    version: item.version,
    transport: item.transport,
    measurementMethod,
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
}

function parseFrontmatter(markdown: string): {
  name?: string;
  description?: string;
  license?: string;
  frontmatterText: string;
  bodyText: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatterText: '', bodyText: markdown };
  }

  const fm = match[1];
  const bodyText = match[2] || '';
  const nameMatch = fm.match(/^name:\s*["']?([^\n"']+)["']?/m);
  const licenseMatch = fm.match(/^license:\s*["']?([^\n"']+)["']?/m);

  // Extract single-line or folded multi-line description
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

export async function extractAndScoreRepoFile(item: DiscoveredRepoFile): Promise<ExtensionRecord | null> {
  try {
    const res = await fetch(item.rawUrl, {
      headers: { 'User-Agent': 'ainfo-dev-crawler/1.0 (+https://ainfo.dev)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const content = await res.text();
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
      license = parsed.license;
      startupTokens = countTokens(`${name}: ${description}`);
      activationTokens = countTokens(content);
    } else {
      const fm = parseFrontmatter(content);
      if (fm.name) name = fm.name;
      description =
        fm.description ||
        content
          .replace(/^---[\s\S]*?---/, '')
          .replace(/[#>*`]/g, '')
          .trim()
          .split(/\r?\n/)
          .find((l) => l.trim().length > 20)
          ?.slice(0, 220) ||
        `Agent ${item.kind} from ${item.repo}.`;
      license = fm.license;

      // Progressive disclosure: only name + description are always-on at startup; full SKILL.md loads on activation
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

    return {
      slug: item.slug,
      name,
      kind: item.kind,
      provider: item.provider,
      description: description.slice(0, 320),
      sourceUrl: item.sourceUrl,
      registryId: item.registryId,
      version: item.branch,
      transport: item.kind === 'plugin' ? 'bundle' : 'markdown',
      measurementMethod: 'static-skill-md',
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
  } catch {
    return null;
  }
}

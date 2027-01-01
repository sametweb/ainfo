import {
  GITHUB_REPO_URL,
  MAX_DESCRIPTION_CHARS,
  MAX_TOOL_DESCRIPTION_CHARS,
} from './constants.js';
import { computeScores, GENERIC_COLLISION_TOOL_NAMES } from './scorer.js';
import { auditSecurity } from './security.js';
import { countJsonTokens } from './tokenizer.js';
import type { ExtensionRecord, ToolSummary } from './types.js';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'ainfo_search',
    description:
      'Search audited MCPs, Skills, Plugins & Agents by query, kind, max startup tokens, and min security score.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword search (name, provider, tag, tool).' },
        kind: { type: 'string', enum: ['mcp', 'skill', 'plugin', 'agent'] },
        max_tokens: { type: 'number', description: 'Maximum always-on startup token tax.' },
        min_security: { type: 'number', description: 'Minimum security score (0-100).' },
        sort: { type: 'string', enum: ['score', 'lean', 'bloated', 'security'] },
        limit: { type: 'number', description: 'Max results (default 10, max 25).' },
      },
    },
  },
  {
    name: 'ainfo_get',
    description:
      'Get full token tax breakdown, security findings, and probed tool list for an extension slug.',
    inputSchema: {
      type: 'object',
      required: ['slug'],
      properties: {
        slug: { type: 'string', description: 'Extension slug (e.g. mcp-ainfo-dev, skill-cloudflare-wrangler).' },
      },
    },
  },
  {
    name: 'ainfo_check_stack',
    description:
      'Compute combined startup token tax, cost per 1,000 turns, and tool-name collisions for a list of extension slugs.',
    inputSchema: {
      type: 'object',
      required: ['slugs'],
      properties: {
        slugs: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of extension slugs to evaluate together.',
        },
      },
    },
  },
];

let cachedStartupTokens: number | null = null;

export function getMcpStartupTokens(): number {
  if (cachedStartupTokens === null) {
    cachedStartupTokens = countJsonTokens(MCP_TOOLS);
  }
  return cachedStartupTokens;
}

/**
 * Self-audit record for ainfo.dev's own remote MCP server (`https://ainfo.dev/mcp`).
 * Uses the exact same scoring pipeline as third-party servers with no artificial score floor.
 */
export function buildSelfAinfoMcpRecord(): ExtensionRecord {
  const tools: ToolSummary[] = MCP_TOOLS.map((t) => ({
    name: t.name,
    description: t.description.slice(0, MAX_TOOL_DESCRIPTION_CHARS),
    tokens: countJsonTokens(t),
    isCollisionProne: GENERIC_COLLISION_TOOL_NAMES.has(t.name.toLowerCase()),
  }));

  const startupTokens = getMcpStartupTokens();
  const security = auditSecurity({
    kind: 'mcp',
    transport: 'remote-http',
    textCorpus: JSON.stringify(MCP_TOOLS),
    sourceUrl: GITHUB_REPO_URL,
    remoteUrl: 'https://ainfo.dev/mcp',
    license: 'MIT',
    provider: 'ainfo.dev',
    registryId: 'dev.ainfo/registry-mcp',
  });

  const scores = computeScores({
    kind: 'mcp',
    startupTokens,
    activationTokens: 0,
    tools,
    securityScore: security.securityScore,
    findings: security.findings,
    hasDescription: true,
    hasSourceUrl: true,
  });

  const description =
    'Compact remote MCP for searching indexed MCPs, Skills, Plugins & Agents by token footprint and static heuristic score.'.slice(
      0,
      MAX_DESCRIPTION_CHARS,
    );

  return {
    slug: 'mcp-ainfo-dev',
    name: 'ainfo.dev Registry MCP',
    kind: 'mcp',
    provider: 'ainfo.dev',
    description,
    sourceUrl: GITHUB_REPO_URL,
    registryId: 'dev.ainfo/registry-mcp',
    version: '1.0.0',
    transport: 'remote-http',
    measurementMethod: 'self-measured',
    estimated: false,
    installCommand: 'https://ainfo.dev/mcp',
    remoteUrl: 'https://ainfo.dev/mcp',
    license: 'MIT',
    startupTokens,
    activationTokens: 0,
    totalTokens: startupTokens,
    toolCount: tools.length,
    avgTokensPerTool: Math.round(startupTokens / tools.length),
    tools,
    collisionTools: scores.collisionTools,
    efficiencyScore: scores.efficiencyScore,
    securityScore: security.securityScore,
    ergonomicsScore: scores.ergonomicsScore,
    overallScore: scores.overallScore,
    grade: scores.grade,
    verdict: scores.verdict,
    findings: security.findings,
    tags: ['mcp', 'remote-http', 'self-measured', 'lean', 'auditor'],
    compatibleClients: ['Claude Code', 'Cursor', 'Antigravity', 'Windsurf', 'Codex'],
    auditedAt: new Date().toISOString(),
  };
}

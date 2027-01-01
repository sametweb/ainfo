import type { ExtensionKind } from '../types.js';
import type { CatalogStore } from './catalog-store.js';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = [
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

export function handleMcpRequest(body: JsonRpcRequest, store: CatalogStore): Record<string, unknown> {
  const id = body.id ?? null;
  const method = body.method || '';

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: {
          name: 'ainfo.dev',
          version: '1.0.0',
        },
      },
    };
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    };
  }

  if (method === 'tools/call') {
    const params = body.params || {};
    const toolName = String(params.name || '');
    const args = (params.arguments || {}) as Record<string, unknown>;

    if (toolName === 'ainfo_search') {
      const res = store.search({
        q: typeof args.query === 'string' ? args.query : undefined,
        kind:
          args.kind === 'mcp' || args.kind === 'skill' || args.kind === 'plugin' || args.kind === 'agent'
            ? (args.kind as ExtensionKind)
            : undefined,
        maxTokens: typeof args.max_tokens === 'number' ? args.max_tokens : undefined,
        minSecurity: typeof args.min_security === 'number' ? args.min_security : undefined,
        sort:
          args.sort === 'lean' || args.sort === 'bloated' || args.sort === 'security'
            ? args.sort
            : 'score',
        limit: Math.min(25, Math.max(1, typeof args.limit === 'number' ? args.limit : 10)),
      });

      const compact = res.items.map((i) => ({
        slug: i.slug,
        name: i.name,
        kind: i.kind,
        provider: i.provider,
        grade: i.grade,
        overallScore: i.overallScore,
        startupTokens: i.startupTokens,
        activationTokens: i.activationTokens,
        securityScore: i.securityScore,
        toolCount: i.toolCount,
        transport: i.transport,
        measurementMethod: i.measurementMethod,
        installCommand: i.installCommand,
        url: `https://ainfo.dev/item/${i.slug}`,
      }));

      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ total: res.total, results: compact }, null, 2),
            },
          ],
        },
      };
    }

    if (toolName === 'ainfo_get') {
      const slug = String(args.slug || '').trim();
      const rec = store.getBySlug(slug);
      if (!rec) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Extension not found for slug "${slug}". Use ainfo_search first.` }],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(rec, null, 2) }],
        },
      };
    }

    if (toolName === 'ainfo_check_stack') {
      const slugs = Array.isArray(args.slugs) ? args.slugs.map((x) => String(x)) : [];
      const report = store.checkStack(slugs);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  stackGrade: report.stackGrade,
                  totalStartupTokens: report.totalStartupTokens,
                  totalActivationTokens: report.totalActivationTokens,
                  totalTools: report.totalTools,
                  estCostPer1kTurnsSonnetUsd: report.estCostPer1kTurnsSonnetUsd,
                  estCostPer1kTurnsOpusUsd: report.estCostPer1kTurnsOpusUsd,
                  collisions: report.collisions,
                  recommendations: report.recommendations,
                  notFound: report.notFound,
                },
                null,
                2,
              ),
            },
          ],
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Unknown tool: ${toolName}` },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

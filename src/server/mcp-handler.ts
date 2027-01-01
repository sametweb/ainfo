import { HEURISTIC_DISCLAIMER } from '../constants.js';
import { MCP_TOOLS } from '../mcp-tools.js';
import type { ExtensionKind } from '../types.js';
import type { CatalogStore } from './catalog-store.js';

export interface McpResponse {
  status: number;
  body: Record<string, unknown> | null;
}

const RUNTIME_META = {
  disclaimer: HEURISTIC_DISCLAIMER,
  untrustedDataWarning: true,
};

export function handleMcpRequest(body: unknown, store: CatalogStore): McpResponse {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      status: 400,
      body: {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      },
    };
  }

  const req = body as Record<string, unknown>;
  const hasId = Object.prototype.hasOwnProperty.call(req, 'id') && req.id !== undefined;
  const id =
    typeof req.id === 'string' || typeof req.id === 'number' || req.id === null ? req.id : null;

  if (typeof req.method !== 'string' || req.method.trim().length === 0) {
    return {
      status: 400,
      body: {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request' },
      },
    };
  }

  const method = req.method;

  if (method.startsWith('notifications/') && !hasId) {
    return { status: 202, body: null };
  }

  if (method === 'initialize') {
    return {
      status: 200,
      body: {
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
      },
    };
  }

  if (method === 'notifications/initialized' || method.startsWith('notifications/') || method === 'ping') {
    return {
      status: 200,
      body: { jsonrpc: '2.0', id, result: {} },
    };
  }

  if (method === 'tools/list') {
    return {
      status: 200,
      body: {
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      },
    };
  }

  if (method === 'tools/call') {
    const params =
      req.params && typeof req.params === 'object' && !Array.isArray(req.params)
        ? (req.params as Record<string, unknown>)
        : {};
    const toolName = typeof params.name === 'string' ? params.name : '';
    const args =
      params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};

    if (toolName === 'ainfo_search') {
      const rawLimit = Number(args.limit);
      const limit = Number.isFinite(rawLimit) ? Math.min(25, Math.max(1, Math.trunc(rawLimit))) : 10;

      const res = store.search({
        q: typeof args.query === 'string' ? args.query : undefined,
        kind:
          args.kind === 'mcp' || args.kind === 'skill' || args.kind === 'plugin' || args.kind === 'agent'
            ? (args.kind as ExtensionKind)
            : undefined,
        maxTokens:
          typeof args.max_tokens === 'number' && Number.isFinite(args.max_tokens)
            ? args.max_tokens
            : undefined,
        minSecurity:
          typeof args.min_security === 'number' && Number.isFinite(args.min_security)
            ? args.min_security
            : undefined,
        sort:
          args.sort === 'lean' || args.sort === 'bloated' || args.sort === 'security'
            ? args.sort
            : 'score',
        limit,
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
        estimated: i.estimated,
        ...(i.reviewStatus ? { reviewStatus: i.reviewStatus } : {}),
        installCommand: i.installCommand,
        url: `https://ainfo.dev/item/${i.slug}`,
      }));

      return {
        status: 200,
        body: {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ total: res.total, results: compact, _meta: RUNTIME_META }, null, 2),
              },
            ],
          },
        },
      };
    }

    if (toolName === 'ainfo_get') {
      const slug = typeof args.slug === 'string' ? args.slug.trim() : '';
      if (!slug) {
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [{ type: 'text', text: 'Missing required argument "slug".' }],
            },
          },
        };
      }
      if (store.isSlugOptedOut(slug)) {
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [{ type: 'text', text: `Extension "${slug}" was removed at maintainer request.` }],
            },
          },
        };
      }

      const rec = store.getBySlug(slug);
      if (!rec) {
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [{ type: 'text', text: `Extension not found for slug "${slug}". Use ainfo_search first.` }],
            },
          },
        };
      }

      return {
        status: 200,
        body: {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ ...rec, _meta: RUNTIME_META }, null, 2) }],
          },
        },
      };
    }

    if (toolName === 'ainfo_check_stack') {
      const slugs = Array.isArray(args.slugs) ? args.slugs.filter((x): x is string => typeof x === 'string') : [];
      const report = store.checkStack(slugs);
      return {
        status: 200,
        body: {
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
                    estimatedCount: report.estimatedCount,
                    hasEstimated: report.hasEstimated,
                    estCostPer1kTurnsSonnetUsd: report.estCostPer1kTurnsSonnetUsd,
                    estCostPer1kTurnsOpusUsd: report.estCostPer1kTurnsOpusUsd,
                    collisions: report.collisions,
                    recommendations: report.recommendations,
                    notFound: report.notFound,
                    _meta: RUNTIME_META,
                  },
                  null,
                  2,
                ),
              },
            ],
          },
        },
      };
    }

    return {
      status: 200,
      body: {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      },
    };
  }

  return {
    status: 200,
    body: {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    },
  };
}

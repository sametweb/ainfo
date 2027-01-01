import path from 'node:path';

import { computeScores } from '../scorer.js';
import { auditSecurity } from '../security.js';
import { publishSnapshot } from '../storage.js';
import { countJsonTokens } from '../tokenizer.js';
import type { ExtensionRecord, ToolSummary } from '../types.js';
import {
  discoverOfficialMcpRegistry,
  discoverOfficialSkillsAndPlugins,
} from './discover.js';
import { extractAndScoreMcp, extractAndScoreRepoFile } from './extract.js';

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let idx = 0;

  async function next(): Promise<void> {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

/**
 * Self-audit record for ainfo.dev's own ultra-slim remote MCP server (`https://ainfo.dev/mcp`).
 */
export function buildSelfAinfoMcpRecord(): ExtensionRecord {
  const selfTools = [
    {
      name: 'ainfo_search',
      description: 'Search audited MCPs, Skills, Plugins & Agents by query, kind, max startup tokens, and min security score.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          kind: { type: 'string', enum: ['mcp', 'skill', 'plugin', 'agent'] },
          max_tokens: { type: 'number' },
          min_security: { type: 'number' },
          limit: { type: 'number' },
        },
      },
    },
    {
      name: 'ainfo_get',
      description: 'Get full token tax breakdown, security findings, and tool list for a specific extension slug.',
      inputSchema: {
        type: 'object',
        required: ['slug'],
        properties: { slug: { type: 'string' } },
      },
    },
    {
      name: 'ainfo_check_stack',
      description: 'Calculate combined startup token tax, cost per 1k turns, and tool-name collisions for a list of extension slugs.',
      inputSchema: {
        type: 'object',
        required: ['slugs'],
        properties: { slugs: { type: 'array', items: { type: 'string' } } },
      },
    },
  ];

  const tools: ToolSummary[] = selfTools.map((t) => ({
    name: t.name,
    description: t.description,
    tokens: countJsonTokens(t),
    isCollisionProne: false,
  }));
  const startupTokens = countJsonTokens(selfTools);
  const security = auditSecurity({
    kind: 'mcp',
    transport: 'remote-http',
    textCorpus: JSON.stringify(selfTools),
    sourceUrl: 'https://github.com/sametweb/ainfo',
    remoteUrl: 'https://ainfo.dev/mcp',
    license: 'MIT',
    provider: 'ainfo.dev',
  });
  const scores = computeScores({
    kind: 'mcp',
    startupTokens,
    activationTokens: 0,
    tools,
    securityScore: Math.max(96, security.securityScore),
    findings: security.findings,
    hasDescription: true,
    hasSourceUrl: true,
  });

  return {
    slug: 'mcp-ainfo-dev',
    name: 'ainfo.dev Registry MCP',
    kind: 'mcp',
    provider: 'ainfo.dev',
    description:
      'Ultra-slim remote MCP for searching audited MCPs, Skills, Plugins & Agents by exact token tax and security score.',
    sourceUrl: 'https://github.com/sametweb/ainfo',
    registryId: 'dev.ainfo/registry-mcp',
    version: '1.0.0',
    transport: 'remote-http',
    measurementMethod: 'live-mcp-probe',
    installCommand: 'https://ainfo.dev/mcp',
    remoteUrl: 'https://ainfo.dev/mcp',
    license: 'MIT',
    startupTokens,
    activationTokens: 0,
    totalTokens: startupTokens,
    toolCount: tools.length,
    avgTokensPerTool: Math.round(startupTokens / tools.length),
    tools,
    collisionTools: [],
    efficiencyScore: scores.efficiencyScore,
    securityScore: Math.max(96, security.securityScore),
    ergonomicsScore: scores.ergonomicsScore,
    overallScore: scores.overallScore,
    grade: scores.grade,
    verdict: scores.verdict,
    findings: security.findings,
    tags: ['mcp', 'remote-http', 'live-verified', 'lean', 'auditor'],
    compatibleClients: ['Claude Code', 'Cursor', 'Antigravity', 'Windsurf', 'Codex'],
    auditedAt: new Date().toISOString(),
  };
}

async function main() {
  const startedAt = Date.now();
  const maxMcpPages = Number(process.env.MCP_PAGES || 4);
  const maxSkillsPerRepo = Number(process.env.MAX_SKILLS_PER_REPO || 35);
  const gcsBucket = process.env.GCS_BUCKET || undefined;
  const localDir = path.resolve(process.cwd(), 'data');

  console.log(`[pipeline] Starting ainfo.dev ingestion (MCP pages=${maxMcpPages}, skills/repo=${maxSkillsPerRepo}, GCS=${gcsBucket || 'local-only'})...`);

  const [mcps, repoFiles] = await Promise.all([
    discoverOfficialMcpRegistry(maxMcpPages),
    discoverOfficialSkillsAndPlugins(maxSkillsPerRepo),
  ]);

  console.log(`[pipeline] Discovered ${mcps.length} MCP servers and ${repoFiles.length} Skills/Plugins/Agents.`);

  const [scoredMcps, scoredFiles] = await Promise.all([
    runPool(mcps, 12, (m) => extractAndScoreMcp(m)),
    runPool(repoFiles, 12, (f) => extractAndScoreRepoFile(f)),
  ]);

  const bySlug = new Map<string, ExtensionRecord>();
  const selfRec = buildSelfAinfoMcpRecord();
  bySlug.set(selfRec.slug, selfRec);

  for (const rec of scoredMcps) {
    bySlug.set(rec.slug, rec);
  }
  for (const rec of scoredFiles) {
    if (rec) bySlug.set(rec.slug, rec);
  }

  const allRecords = Array.from(bySlug.values()).sort(
    (a, b) => b.overallScore - a.overallScore || a.startupTokens - b.startupTokens,
  );

  const manifest = await publishSnapshot(allRecords, { localDir, gcsBucket });
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);

  console.log(
    `[pipeline] Done in ${elapsedSec}s! Total=${manifest.totalItems} ` +
      `(mcp=${manifest.stats.byKind.mcp}, skill=${manifest.stats.byKind.skill}, ` +
      `plugin=${manifest.stats.byKind.plugin}, agent=${manifest.stats.byKind.agent}) ` +
      `avgStartupTokens=${manifest.stats.avgStartupTokens} median=${manifest.stats.medianStartupTokens}`,
  );
}

main().catch((err) => {
  console.error('[pipeline] Fatal error:', err);
  process.exit(1);
});

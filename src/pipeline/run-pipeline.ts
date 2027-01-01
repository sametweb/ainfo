import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildSelfAinfoMcpRecord } from '../mcp-tools.js';
import {
  applyContestedOverlay,
  isOptedOutCandidate,
  loadContestedConfig,
  loadOptOutConfig,
} from '../overrides.js';
import { publishSnapshot } from '../storage.js';
import type { ExtensionRecord } from '../types.js';
import {
  discoverCommunitySkillsAndPlugins,
  discoverOfficialMcpRegistry,
  discoverOfficialSkillsAndPlugins,
  type DiscoverMetrics,
} from './discover.js';
import {
  extractAndScoreMcp,
  extractAndScoreRepoFile,
  type ExtractMetrics,
} from './extract.js';

export { buildSelfAinfoMcpRecord } from '../mcp-tools.js';

function getPipelineConcurrency(): number {
  const raw = process.env.GITHUB_CONCURRENCY;
  if (raw === undefined || raw.trim() === '') return 3;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return 3;
  return Math.min(4, Math.max(1, parsed));
}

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

async function main() {
  const startedAt = Date.now();
  const maxMcpPages = Number(process.env.MCP_PAGES || 250);
  const maxSkillsPerRepo = Number(process.env.MAX_SKILLS_PER_REPO || 120);
  const communityReposLimit = Number(process.env.COMMUNITY_REPOS_LIMIT ?? 40);
  const communitySkillsPerRepo = Number(process.env.COMMUNITY_SKILLS_PER_REPO || 25);
  const rawMcpConcurrency = Number(process.env.MCP_CONCURRENCY || 10);
  const mcpConcurrency = Number.isFinite(rawMcpConcurrency)
    ? Math.max(2, Math.min(16, Math.trunc(rawMcpConcurrency)))
    : 10;
  const gcsBucket = process.env.GCS_BUCKET || undefined;
  const localDir = path.resolve(process.cwd(), 'data');

  const optOutConfig = loadOptOutConfig();
  const contestedConfig = loadContestedConfig();
  const etagCache = new Map<string, { etag: string; body: string }>();

  const discoverMetrics: DiscoverMetrics = {
    blockedByRobots: 0,
    optOutSkipped: 0,
    errorCount: 0,
  };
  const extractMetrics: ExtractMetrics = {
    blockedByRobots: 0,
    ssrfBlockedCount: 0,
    errorCount: 0,
  };

  const githubConcurrency = getPipelineConcurrency();

  console.log(
    `[pipeline] Starting ainfo.dev ingestion (MCP pages=${maxMcpPages}, official skills/repo=${maxSkillsPerRepo}, communityRepos=${communityReposLimit}, mcpConcurrency=${mcpConcurrency}, githubConcurrency=${githubConcurrency}, GCS=${gcsBucket || 'local-only'})...`,
  );

  const [rawMcps, rawOfficialFiles, rawCommunityFiles] = await Promise.all([
    discoverOfficialMcpRegistry(maxMcpPages, { optOutConfig, metrics: discoverMetrics }),
    discoverOfficialSkillsAndPlugins(maxSkillsPerRepo, {
      optOutConfig,
      metrics: discoverMetrics,
      etagCache,
    }),
    discoverCommunitySkillsAndPlugins(communityReposLimit, communitySkillsPerRepo, {
      optOutConfig,
      metrics: discoverMetrics,
      etagCache,
    }),
  ]);

  const rawRepoFiles = [...rawOfficialFiles, ...rawCommunityFiles];

  const mcps = rawMcps.filter((m) => {
    if (isOptedOutCandidate(m, optOutConfig)) {
      discoverMetrics.optOutSkipped++;
      return false;
    }
    return true;
  });

  const repoFiles = rawRepoFiles.filter((f) => {
    if (isOptedOutCandidate(f, optOutConfig)) {
      discoverMetrics.optOutSkipped++;
      return false;
    }
    return true;
  });

  console.log(
    `[pipeline] Discovered ${mcps.length} MCP servers and ${repoFiles.length} Skills/Plugins/Agents (optOutSkipped=${discoverMetrics.optOutSkipped}).`,
  );

  const [scoredMcps, scoredFiles] = await Promise.all([
    runPool(mcps, mcpConcurrency, (m) =>
      extractAndScoreMcp(m, { contestedConfig, metrics: extractMetrics }),
    ),
    runPool(repoFiles, githubConcurrency, (f) =>
      extractAndScoreRepoFile(f, { etagCache, contestedConfig, metrics: extractMetrics }),
    ),
  ]);

  const bySlug = new Map<string, ExtensionRecord>();
  const selfRec = applyContestedOverlay(buildSelfAinfoMcpRecord(), contestedConfig);
  if (!isOptedOutCandidate(selfRec, optOutConfig)) {
    bySlug.set(selfRec.slug, selfRec);
  } else {
    discoverMetrics.optOutSkipped++;
  }

  for (const rec of scoredMcps) {
    if (isOptedOutCandidate(rec, optOutConfig)) {
      discoverMetrics.optOutSkipped++;
      continue;
    }
    bySlug.set(rec.slug, applyContestedOverlay(rec, contestedConfig));
  }
  for (const rec of scoredFiles) {
    if (!rec) continue;
    if (isOptedOutCandidate(rec, optOutConfig)) {
      discoverMetrics.optOutSkipped++;
      continue;
    }
    bySlug.set(rec.slug, applyContestedOverlay(rec, contestedConfig));
  }

  const allRecords = Array.from(bySlug.values()).sort(
    (a, b) => b.overallScore - a.overallScore || a.startupTokens - b.startupTokens,
  );

  const totalBlockedByRobots = discoverMetrics.blockedByRobots + extractMetrics.blockedByRobots;
  const totalErrors = discoverMetrics.errorCount + extractMetrics.errorCount;
  const githubRateLimitRemaining =
    extractMetrics.githubRateLimitRemaining ?? discoverMetrics.githubRateLimitRemaining ?? null;

  try {
    const manifest = await publishSnapshot(allRecords, { localDir, gcsBucket });
    console.log(
      JSON.stringify({
        event: 'ainfo.pipeline_run',
        status: 'published',
        totalItems: manifest.totalItems,
        blockedByRobots: totalBlockedByRobots,
        optOutSkipped: discoverMetrics.optOutSkipped,
        ssrfBlockedCount: extractMetrics.ssrfBlockedCount,
        githubRateLimitRemaining,
        errorCount: totalErrors,
        durationMs: Date.now() - startedAt,
      }),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith('Shrink guard aborted publish:')) {
      console.log(
        JSON.stringify({
          event: 'ainfo.pipeline_run',
          status: 'aborted_shrink_guard',
          totalItems: allRecords.length,
          blockedByRobots: totalBlockedByRobots,
          optOutSkipped: discoverMetrics.optOutSkipped,
          ssrfBlockedCount: extractMetrics.ssrfBlockedCount,
          githubRateLimitRemaining,
          errorCount: totalErrors + 1,
          durationMs: Date.now() - startedAt,
        }),
      );
      process.exit(1);
    }
    throw err;
  }
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[pipeline] Fatal error:', err);
    process.exit(1);
  });
}

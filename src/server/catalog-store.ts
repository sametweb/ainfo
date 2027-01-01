import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Storage } from '@google-cloud/storage';

import { extractGitHubRepo, normalizePackageId } from '../audit-sanitizer.js';
import { buildSelfAinfoMcpRecord } from '../mcp-tools.js';
import {
  applyContestedOverlay,
  isOptedOutCandidate,
  isOptedOutSlug,
  loadContestedConfig,
  loadOptOutConfig,
} from '../overrides.js';
import {
  RELATED_LIMIT_AUDIT_ROW,
  RELATED_LIMIT_ITEM_PAGE,
  extractNormalizedRemoteUrl,
  extractNormalizedRepo,
  extractPackageIdsFromRecord,
  extractRelatedKeywords,
  getProviderMatchReason,
  hasUncontestedHighOrCritical,
  shouldShowRelatedLeaner,
} from '../recommendations.js';
import { gradeRank, sanitizeLegacyVerdict, scoreToGrade } from '../scorer.js';
import { sanitizeLegacyFindings } from '../security.js';
import { estimateCostPer1kTurns } from '../tokenizer.js';
import type {
  AuditMatchConfidence,
  AuditMatchedRecord,
  AuditMatchResponse,
  AuditUnmatchedEntry,
  CatalogManifest,
  ContestedConfig,
  DataSource,
  ExtensionKind,
  ExtensionRecord,
  Grade,
  MeasurementMethod,
  OptOutConfig,
  RelatedEntry,
  SanitizedAuditEntry,
  StackCheckResult,
  TransportType,
} from '../types.js';
import { logEvent } from './logger.js';

export interface SearchParams {
  q?: string;
  kind?: ExtensionKind;
  maxTokens?: number;
  minSecurity?: number;
  method?: string;
  sort?: 'notable' | 'score' | 'bloated' | 'lean' | 'security';
  limit?: number;
  offset?: number;
}

export interface GcsFetcherResult {
  manifest: CatalogManifest;
  downloadSqlite: (destPath: string) => Promise<void>;
}

export type GcsFetcher = (bucket: string) => Promise<GcsFetcherResult>;

export interface CatalogStoreOptions {
  gcsBucket?: string;
  localLatestDir?: string;
  gcsFetcher?: GcsFetcher;
  refreshIntervalMs?: number;
}

export interface IndexedCatalogEntry {
  slug: string;
  name: string;
  kind: ExtensionKind;
  provider: string;
  transport: TransportType;
  sourceUrl: string;
  registryId: string;
  remoteUrl?: string;
  measurementMethod: MeasurementMethod;
  estimated: boolean;
  startupTokens: number;
  overallScore: number;
  grade: Grade;
  isUnderReview: boolean;
  hasUncontestedHighOrCritical: boolean;
  searchText: string;
}

const VALID_SQLITE_OBJECT_RE = /^releases\/[A-Za-z0-9._-]+\/catalog\.sqlite$/;

const FUZZY_STOPWORDS = new Set([
  'mcp',
  'server',
  'servers',
  'local',
  'remote',
  'stdio',
  'http',
  'https',
  'entry',
  'plugin',
  'skill',
  'agent',
  'tool',
  'tools',
  'api',
  'cli',
  'app',
  'dev',
  'com',
  'org',
  'io',
  'net',
  'id',
  'co',
  'github',
  'official',
]);

function pushIndex(map: Map<string, string[]>, key: string | null | undefined, slug: string): void {
  if (!key) return;
  const k = key.trim().toLowerCase();
  if (!k) return;
  let arr = map.get(k);
  if (!arr) {
    arr = [];
    map.set(k, arr);
  }
  if (!arr.includes(slug)) {
    arr.push(slug);
  }
}

function tokenizeMeaningful(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.toLowerCase().split(/[^\p{L}\p{N}]+/gu)) {
    const t = part.replace(/"/g, '').trim();
    if (t.length < 2 || /^\d+$/.test(t) || FUZZY_STOPWORDS.has(t)) continue;
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
      if (out.length >= 4) break;
    }
  }
  return out;
}

export function isValidSqliteObjectPath(sqliteObject: unknown): sqliteObject is string {
  if (typeof sqliteObject !== 'string') return false;
  if (sqliteObject.includes('..')) return false;
  return VALID_SQLITE_OBJECT_RE.test(sqliteObject);
}

export class CatalogStore {
  private db: DatabaseSync | null = null;
  private manifest: CatalogManifest | null = null;
  private currentVersion = '';
  private dataSource: DataSource = 'unavailable';
  private degraded = true;
  private lastSyncAt: string | null = null;
  private activeTempPath: string | null = null;
  private optedOutSlugsInDb: string[] = [];
  private optedOutSlugSet = new Set<string>();
  private slugIndex = new Map<string, string>();
  private registryIdIndex = new Map<string, string[]>();
  private remoteUrlIndex = new Map<string, string[]>();
  private repoIndex = new Map<string, string[]>();
  private packageIdIndex = new Map<string, string[]>();
  private indexedEntries: IndexedCatalogEntry[] = [];
  private indexedBySlug = new Map<string, IndexedCatalogEntry>();
  private overridesLoaded = false;
  private optOutCfg: OptOutConfig = { slugs: [], registryIds: [], domains: [], repos: [], entries: [] };
  private contestedCfg: ContestedConfig = { entries: [] };

  private readonly gcsBucket?: string;
  private readonly localLatestDir: string;
  private readonly gcsFetcher?: GcsFetcher;
  private readonly refreshIntervalMs: number;
  private refreshTimer: NodeJS.Timeout | null = null;

  constructor(options?: CatalogStoreOptions) {
    this.gcsBucket = options?.gcsBucket !== undefined ? options.gcsBucket || undefined : process.env.GCS_BUCKET || undefined;
    this.localLatestDir = options?.localLatestDir || path.resolve(process.cwd(), 'data', 'latest');
    this.gcsFetcher = options?.gcsFetcher;
    this.refreshIntervalMs = options?.refreshIntervalMs ?? 5 * 60 * 1000;
  }

  async init(): Promise<void> {
    await this.loadLatest();
    if (this.gcsBucket && this.refreshIntervalMs > 0) {
      this.refreshTimer = setInterval(() => {
        void this.loadLatest().catch(() => {
          // Keep existing snapshot on unexpected refresh error
        });
      }, this.refreshIntervalMs);
      this.refreshTimer.unref();
    }
  }

  private reloadOverrides(): void {
    if (!this.overridesLoaded) {
      // Cold-start load fails closed if override JSON is malformed
      this.optOutCfg = loadOptOutConfig();
      this.contestedCfg = loadContestedConfig();
      this.overridesLoaded = true;
      return;
    }

    try {
      this.optOutCfg = loadOptOutConfig();
    } catch (err) {
      logEvent('ainfo.override_reload_error', {
        target: 'opt-out',
        status: 'kept_previous',
        message: err instanceof Error ? err.message : 'Failed to reload opt-out config',
      });
    }

    try {
      this.contestedCfg = loadContestedConfig();
    } catch (err) {
      logEvent('ainfo.override_reload_error', {
        target: 'contested',
        status: 'kept_previous',
        message: err instanceof Error ? err.message : 'Failed to reload contested config',
      });
    }
  }

  private defaultGcsFetcher = async (bucketName: string): Promise<GcsFetcherResult> => {
    const storage = new Storage();
    const bucket = storage.bucket(bucketName);
    const [rawManifest] = await bucket.file('latest.json').download();
    const manifest = JSON.parse(rawManifest.toString('utf8')) as CatalogManifest;
    return {
      manifest,
      downloadSqlite: async (destPath: string) => {
        await bucket.file(manifest.sqliteObject).download({ destination: destPath });
      },
    };
  };

  private openAndVerifySqlite(filePath: string): DatabaseSync {
    const db = new DatabaseSync(filePath, { readOnly: true });
    try {
      const tableRow = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'extensions' LIMIT 1")
        .get() as { name?: string } | undefined;
      if (!tableRow?.name) {
        throw new Error('Missing extensions table in SQLite snapshot');
      }
      const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM extensions').get() as { cnt?: number } | undefined;
      if (Number(countRow?.cnt || 0) < 1) {
        throw new Error('SQLite snapshot contains zero rows');
      }
      return db;
    } catch (err) {
      try {
        db.close();
      } catch {
        // ignore
      }
      throw err;
    }
  }

  private swapDatabase(
    filePath: string,
    manifest: CatalogManifest,
    source: DataSource,
    degraded: boolean,
    ownTempFile: boolean,
  ): void {
    const nextDb = this.openAndVerifySqlite(filePath);
    const slugRows = nextDb.prepare('SELECT slug, payload_json FROM extensions').all() as Array<{
      slug: string;
      payload_json: string;
    }>;

    const optedOut: string[] = [];
    const nextOptedOutSet = new Set<string>();
    const nextSlugIndex = new Map<string, string>();
    const nextRegistryIdIndex = new Map<string, string[]>();
    const nextRemoteUrlIndex = new Map<string, string[]>();
    const nextRepoIndex = new Map<string, string[]>();
    const nextPackageIdIndex = new Map<string, string[]>();
    const nextIndexedEntries: IndexedCatalogEntry[] = [];
    const nextIndexedBySlug = new Map<string, IndexedCatalogEntry>();

    for (const r of slugRows) {
      if (isOptedOutSlug(r.slug, this.optOutCfg)) {
        optedOut.push(r.slug);
        nextOptedOutSet.add(r.slug);
        continue;
      }

      let parsed: ExtensionRecord;
      try {
        parsed = JSON.parse(r.payload_json) as ExtensionRecord;
      } catch {
        continue;
      }

      if (
        isOptedOutCandidate(
          {
            slug: parsed.slug,
            registryId: parsed.registryId,
            sourceUrl: parsed.sourceUrl,
            remoteUrl: parsed.remoteUrl,
          },
          this.optOutCfg,
        )
      ) {
        optedOut.push(r.slug);
        nextOptedOutSet.add(r.slug);
        continue;
      }

      const rec = this.hydrateRecord(parsed);
      const indexed: IndexedCatalogEntry = {
        slug: rec.slug,
        name: rec.name,
        kind: rec.kind,
        provider: rec.provider,
        transport: rec.transport,
        sourceUrl: rec.sourceUrl,
        registryId: rec.registryId,
        remoteUrl: rec.remoteUrl,
        measurementMethod: rec.measurementMethod,
        estimated: rec.estimated,
        startupTokens: rec.startupTokens,
        overallScore: rec.overallScore,
        grade: rec.grade,
        isUnderReview: rec.reviewStatus?.status === 'under-review',
        hasUncontestedHighOrCritical: hasUncontestedHighOrCritical(rec),
        searchText: `${rec.name} ${rec.provider} ${(rec.tags || []).join(' ')} ${rec.description}`.toLowerCase(),
      };

      nextSlugIndex.set(rec.slug.trim().toLowerCase(), rec.slug);
      pushIndex(nextRegistryIdIndex, rec.registryId, rec.slug);

      const normRemote = extractNormalizedRemoteUrl(rec.remoteUrl);
      if (normRemote) {
        pushIndex(nextRemoteUrlIndex, normRemote, rec.slug);
      }

      const normRepo = extractNormalizedRepo(rec.sourceUrl);
      if (normRepo && normRepo !== 'modelcontextprotocol/registry') {
        pushIndex(nextRepoIndex, normRepo, rec.slug);
      }

      for (const pkgId of extractPackageIdsFromRecord(rec)) {
        pushIndex(nextPackageIdIndex, pkgId, rec.slug);
      }

      nextIndexedEntries.push(indexed);
      nextIndexedBySlug.set(rec.slug, indexed);
    }

    const prevDb = this.db;
    const prevTempPath = this.activeTempPath;

    this.db = nextDb;
    this.manifest = manifest;
    this.currentVersion = manifest.version;
    this.dataSource = source;
    this.degraded = degraded;
    this.lastSyncAt = new Date().toISOString();
    this.optedOutSlugsInDb = optedOut;
    this.optedOutSlugSet = nextOptedOutSet;
    this.slugIndex = nextSlugIndex;
    this.registryIdIndex = nextRegistryIdIndex;
    this.remoteUrlIndex = nextRemoteUrlIndex;
    this.repoIndex = nextRepoIndex;
    this.packageIdIndex = nextPackageIdIndex;
    this.indexedEntries = nextIndexedEntries;
    this.indexedBySlug = nextIndexedBySlug;
    this.activeTempPath = ownTempFile ? filePath : null;

    if (prevDb) {
      try {
        prevDb.close();
      } catch {
        // ignore
      }
    }
    if (prevTempPath && prevTempPath !== filePath) {
      try {
        if (fs.existsSync(prevTempPath)) fs.unlinkSync(prevTempPath);
      } catch {
        // ignore
      }
    }
  }

  loadFromLocalSync(): boolean {
    this.reloadOverrides();
    const localManifestPath = path.join(this.localLatestDir, 'latest.json');
    const localSqlitePath = path.join(this.localLatestDir, 'catalog.sqlite');
    if (!fs.existsSync(localManifestPath) || !fs.existsSync(localSqlitePath)) {
      if (!this.db) {
        this.dataSource = 'unavailable';
        this.degraded = true;
      }
      return false;
    }

    try {
      const localManifest = JSON.parse(fs.readFileSync(localManifestPath, 'utf8')) as CatalogManifest;
      const isDegraded = Boolean(this.gcsBucket);
      if (localManifest.version !== this.currentVersion || !this.db) {
        this.swapDatabase(localSqlitePath, localManifest, 'local-fallback', isDegraded, false);
        logEvent('ainfo.catalog_reload', {
          source: 'local',
          snapshotVersion: localManifest.version,
          totalItems: localManifest.totalItems,
          status: isDegraded ? 'fallback' : 'ok',
        });
      }
      return true;
    } catch {
      if (!this.db) {
        this.dataSource = 'unavailable';
        this.degraded = true;
      }
      return false;
    }
  }

  async loadLatest(): Promise<void> {
    this.reloadOverrides();

    if (this.gcsBucket) {
      let stagingPath: string | null = null;
      try {
        const fetcher = this.gcsFetcher ?? this.defaultGcsFetcher;
        const { manifest: remoteManifest, downloadSqlite } = await fetcher(this.gcsBucket);

        if (!remoteManifest || typeof remoteManifest.version !== 'string' || !remoteManifest.version.trim()) {
          throw new Error('Invalid remote manifest version');
        }
        if (!isValidSqliteObjectPath(remoteManifest.sqliteObject)) {
          throw new Error('Invalid remote sqliteObject path');
        }

        if (remoteManifest.version !== this.currentVersion || !this.db || this.dataSource !== 'gcs') {
          stagingPath = path.join(
            os.tmpdir(),
            `ainfo-catalog-staging-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.sqlite`,
          );
          await downloadSqlite(stagingPath);
          this.swapDatabase(stagingPath, remoteManifest, 'gcs', false, true);
          stagingPath = null; // Ownership transferred to activeTempPath
          logEvent('ainfo.catalog_reload', {
            source: 'gcs',
            snapshotVersion: remoteManifest.version,
            totalItems: remoteManifest.totalItems,
            status: 'ok',
          });
        } else {
          this.degraded = false;
          this.lastSyncAt = new Date().toISOString();
        }
        return;
      } catch {
        if (stagingPath) {
          try {
            if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
          } catch {
            // ignore
          }
        }

        if (this.db) {
          this.degraded = true;
          logEvent('ainfo.catalog_reload', {
            source: 'gcs',
            snapshotVersion: this.currentVersion || null,
            totalItems: this.manifest?.totalItems ?? 0,
            status: 'kept_previous',
          });
          return;
        }

        logEvent('ainfo.catalog_reload', {
          source: 'gcs',
          snapshotVersion: null,
          totalItems: 0,
          status: 'fallback',
        });
      }
    }

    this.loadFromLocalSync();
  }

  isReady(): boolean {
    return this.db !== null;
  }

  getStatus(): { dataSource: DataSource; degraded: boolean; lastSyncAt: string | null } {
    return {
      dataSource: this.dataSource,
      degraded: this.degraded,
      lastSyncAt: this.lastSyncAt,
    };
  }

  getManifest(): CatalogManifest | null {
    return this.manifest;
  }

  isSlugOptedOut(slug: string): boolean {
    return isOptedOutSlug(slug, this.optOutCfg) || this.optedOutSlugSet.has(slug);
  }

  private isEntryOptedOut(cand: IndexedCatalogEntry): boolean {
    return (
      this.isSlugOptedOut(cand.slug) ||
      isOptedOutCandidate(
        {
          slug: cand.slug,
          registryId: cand.registryId,
          sourceUrl: cand.sourceUrl,
          remoteUrl: cand.remoteUrl,
        },
        this.optOutCfg,
      )
    );
  }

  private hydrateRecord(rec: ExtensionRecord): ExtensionRecord {
    if (rec.slug === 'mcp-ainfo-dev') {
      const fresh = buildSelfAinfoMcpRecord();
      const merged: ExtensionRecord = {
        ...fresh,
        auditedAt: rec.auditedAt || fresh.auditedAt,
      };
      return applyContestedOverlay(merged, this.contestedCfg);
    }

    const estimated =
      typeof rec.estimated === 'boolean' ? rec.estimated : rec.measurementMethod === 'registry-metadata';
    const findings = sanitizeLegacyFindings(rec.findings, rec);
    const base: ExtensionRecord = {
      ...rec,
      estimated,
      findings,
    };
    const verdict = sanitizeLegacyVerdict(base.verdict, base);
    return applyContestedOverlay({ ...base, verdict }, this.contestedCfg);
  }

  search(params: SearchParams): { total: number; items: ExtensionRecord[] } {
    if (!this.db) return { total: 0, items: [] };

    const where: string[] = [];
    const args: Array<string | number> = [];
    let joinFts = false;

    const rawQ = typeof params.q === 'string' ? params.q.slice(0, 200).trim() : '';
    const tokens = rawQ
      .split(/[^\p{L}\p{N}]+/gu)
      .map((t) => t.replace(/"/g, '').trim())
      .filter((t) => t.length >= 2)
      .slice(0, 6);

    if (tokens.length > 0) {
      joinFts = true;
      const ftsExpr = tokens.map((t) => `"${t}"*`).join(' AND ');
      where.push('extensions_fts MATCH ?');
      args.push(ftsExpr);
    }

    if (this.optedOutSlugsInDb.length > 0) {
      const placeholders = this.optedOutSlugsInDb.map(() => '?').join(', ');
      where.push(`e.slug NOT IN (${placeholders})`);
      args.push(...this.optedOutSlugsInDb);
    }

    if (params.kind) {
      where.push('e.kind = ?');
      args.push(params.kind);
    }
    if (typeof params.maxTokens === 'number' && Number.isFinite(params.maxTokens) && params.maxTokens >= 0) {
      where.push('e.startup_tokens <= ?');
      args.push(Math.round(params.maxTokens));
    }
    if (typeof params.minSecurity === 'number' && Number.isFinite(params.minSecurity)) {
      where.push('e.security_score >= ?');
      args.push(Math.max(0, Math.min(100, Math.round(params.minSecurity))));
    }
    if (params.method) {
      if (params.method === 'estimated') {
        where.push("e.measurement_method = 'registry-metadata'");
      } else if (params.method === 'measured') {
        where.push("e.measurement_method != 'registry-metadata'");
      } else {
        where.push('e.measurement_method = ?');
        args.push(params.method);
      }
    }

    const fromClause = joinFts
      ? 'FROM extensions e JOIN extensions_fts ON extensions_fts.slug = e.slug'
      : 'FROM extensions e';
    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    let orderBy = 'ORDER BY e.overall_score DESC, e.startup_tokens ASC';
    if (params.sort === 'notable') {
      orderBy =
        "ORDER BY CASE WHEN e.measurement_method = 'live-mcp-probe' THEN 0 WHEN e.measurement_method = 'static-skill-md' THEN 1 WHEN e.measurement_method = 'self-measured' THEN 2 ELSE 3 END ASC, e.tool_count DESC, e.stars DESC, e.startup_tokens DESC";
    } else if (params.sort === 'bloated') orderBy = 'ORDER BY e.startup_tokens DESC, e.overall_score ASC';
    else if (params.sort === 'lean') orderBy = 'ORDER BY e.startup_tokens ASC, e.overall_score DESC';
    else if (params.sort === 'security') orderBy = 'ORDER BY e.security_score DESC, e.overall_score DESC';

    const rawLimit = Number(params.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 24;
    const rawOffset = Number(params.offset);
    const offset = Number.isFinite(rawOffset) ? Math.min(5000, Math.max(0, Math.trunc(rawOffset))) : 0;

    try {
      const countRow = this.db
        .prepare(`SELECT COUNT(*) AS cnt ${fromClause} ${whereClause}`)
        .get(...args) as { cnt?: number } | undefined;
      const total = Number(countRow?.cnt || 0);

      const rows = this.db
        .prepare(`SELECT e.payload_json ${fromClause} ${whereClause} ${orderBy} LIMIT ? OFFSET ?`)
        .all(...args, limit, offset) as Array<{ payload_json: string }>;

      const items = rows
        .map((r) => this.hydrateRecord(JSON.parse(r.payload_json) as ExtensionRecord))
        .filter((item) => !this.isSlugOptedOut(item.slug));

      return { total, items };
    } catch {
      return { total: 0, items: [] };
    }
  }

  getBySlug(slug: string): ExtensionRecord | null {
    if (!this.db) return null;
    if (this.isSlugOptedOut(slug)) return null;
    const row = this.db
      .prepare('SELECT payload_json FROM extensions WHERE slug = ? LIMIT 1')
      .get(slug) as { payload_json?: string } | undefined;
    if (!row?.payload_json) return null;
    const parsed = JSON.parse(row.payload_json) as ExtensionRecord;
    if (
      isOptedOutCandidate(
        {
          slug: parsed.slug,
          registryId: parsed.registryId,
          sourceUrl: parsed.sourceUrl,
          remoteUrl: parsed.remoteUrl,
        },
        this.optOutCfg,
      )
    ) {
      return null;
    }
    return this.hydrateRecord(parsed);
  }

  listAllSlugs(limit = 1000): string[] {
    if (!this.db) return [];
    const safeLimit = Number.isFinite(limit) ? Math.min(5000, Math.max(1, Math.trunc(limit))) : 1000;
    const rows = this.db
      .prepare('SELECT slug FROM extensions ORDER BY overall_score DESC LIMIT ?')
      .all(safeLimit) as Array<{ slug: string }>;
    return rows.map((r) => r.slug).filter((slug) => !this.isSlugOptedOut(slug));
  }

  private computeStackAggregate(matched: ExtensionRecord[]): Omit<StackCheckResult, 'matched' | 'notFound'> {
    const totalStartupTokens = matched.reduce((sum, r) => sum + r.startupTokens, 0);
    const totalActivationTokens = matched.reduce((sum, r) => sum + r.activationTokens, 0);
    const totalTools = matched.reduce((sum, r) => sum + r.toolCount, 0);
    const estimatedCount = matched.filter((m) => m.estimated).length;
    const hasEstimated = estimatedCount > 0;
    const costs = estimateCostPer1kTurns(totalStartupTokens);

    const toolOwners = new Map<string, string[]>();
    for (const rec of matched) {
      const seenTools = new Set<string>();
      for (const t of rec.tools) {
        const key = t.name.toLowerCase();
        if (seenTools.has(key)) continue;
        seenTools.add(key);
        const owners = toolOwners.get(key) || [];
        owners.push(rec.slug);
        toolOwners.set(key, owners);
      }
    }
    const collisions: Array<{ toolName: string; extensions: string[] }> = [];
    for (const [toolName, extensions] of toolOwners.entries()) {
      if (extensions.length > 1) {
        collisions.push({ toolName, extensions });
      }
    }

    let stackScore = 100;
    if (totalStartupTokens > 20000) stackScore -= 55;
    else if (totalStartupTokens > 12000) stackScore -= 40;
    else if (totalStartupTokens > 6000) stackScore -= 25;
    else if (totalStartupTokens > 3000) stackScore -= 12;

    if (totalTools > 50) stackScore -= 20;
    else if (totalTools > 30) stackScore -= 10;

    stackScore -= Math.min(20, collisions.length * 8);
    const stackGrade = scoreToGrade(Math.max(10, stackScore));

    const recommendations: string[] = [];
    if (totalStartupTokens > 8000) {
      const approxPrefix = hasEstimated ? '~' : '';
      recommendations.push(
        `Your stack adds ${approxPrefix}${totalStartupTokens.toLocaleString()} tokens on every turn (~$${costs.sonnetUsd}/1k Sonnet turns, ~$${costs.opusUsd}/1k Opus turns). Consider enabling high-token MCPs per project.`,
      );
    }
    if (totalTools > 40) {
      recommendations.push(
        `${totalTools} tools loaded simultaneously — tool-routing accuracy typically degrades above ~40 tools.`,
      );
    }
    if (collisions.length > 0) {
      recommendations.push(
        `Found ${collisions.length} tool-name collision(s) (${collisions.map((c) => c.toolName).join(', ')}). Namespace or disable one conflicting extension.`,
      );
    }
    const stdioCount = matched.filter((m) => m.transport === 'stdio').length;
    if (stdioCount > 0) {
      recommendations.push(
        `${stdioCount} extension(s) execute locally via STDIO — prefer hosted HTTPS MCPs where available to limit local host exposure.`,
      );
    }
    if (hasEstimated) {
      recommendations.push(
        `${estimatedCount} of ${matched.length} selected extension(s) use registry-metadata token estimates (~2.4x heuristic).`,
      );
    }
    if (recommendations.length === 0 && matched.length > 0) {
      recommendations.push('Lean stack with low context footprint and zero detected tool-name collisions.');
    }

    return {
      totalStartupTokens,
      totalActivationTokens,
      totalTools,
      estimatedCount,
      hasEstimated,
      estCostPer1kTurnsSonnetUsd: costs.sonnetUsd,
      estCostPer1kTurnsOpusUsd: costs.opusUsd,
      collisions,
      stackGrade,
      recommendations,
    };
  }

  checkStack(slugs: unknown[]): StackCheckResult {
    const cleanSlugs = Array.from(
      new Set(
        slugs
          .filter((s): s is string => typeof s === 'string')
          .map((s) => s.trim().slice(0, 120))
          .filter(Boolean),
      ),
    ).slice(0, 40);

    const matched: ExtensionRecord[] = [];
    const notFound: string[] = [];

    for (const s of cleanSlugs) {
      const rec = this.getBySlug(s);
      if (rec) matched.push(rec);
      else notFound.push(s);
    }

    return {
      matched,
      notFound,
      ...this.computeStackAggregate(matched),
    };
  }

  private toRelatedEntry(
    cand: IndexedCatalogEntry,
    matchReason: RelatedEntry['matchReason'],
    itemStartupTokens: number,
  ): RelatedEntry {
    return {
      slug: cand.slug,
      name: cand.name,
      kind: cand.kind,
      provider: cand.provider,
      transport: cand.transport,
      startupTokens: cand.startupTokens,
      overallScore: cand.overallScore,
      grade: cand.grade,
      estimated: cand.estimated,
      measurementMethod: cand.measurementMethod,
      matchReason,
      tokenDelta: itemStartupTokens - cand.startupTokens,
    };
  }

  findRelatedLeaner(item: ExtensionRecord, limit = RELATED_LIMIT_ITEM_PAGE): RelatedEntry[] {
    if (!this.db || limit <= 0) return [];

    const itemGradeRank = gradeRank(item.grade);
    const tier1: Array<{ cand: IndexedCatalogEntry; reason: RelatedEntry['matchReason'] }> = [];
    const seenSlugs = new Set<string>();

    const isEligible = (cand: IndexedCatalogEntry): boolean => {
      if (cand.slug === item.slug) return false;
      if (this.isEntryOptedOut(cand)) return false;
      if (cand.isUnderReview) return false;
      if (cand.hasUncontestedHighOrCritical) return false;
      if (cand.startupTokens >= item.startupTokens) return false;
      return true;
    };

    for (const cand of this.indexedEntries) {
      if (!isEligible(cand)) continue;
      const reason = getProviderMatchReason(item, cand);
      if (reason !== null && gradeRank(cand.grade) >= itemGradeRank) {
        tier1.push({ cand, reason });
      }
    }

    tier1.sort((a, b) => {
      if (a.cand.estimated !== b.cand.estimated) {
        return a.cand.estimated ? 1 : -1;
      }
      if (item.kind === 'mcp') {
        const aProg = a.cand.kind !== 'mcp' ? 0 : 1;
        const bProg = b.cand.kind !== 'mcp' ? 0 : 1;
        if (aProg !== bProg) return aProg - bProg;
      }
      if (b.cand.overallScore !== a.cand.overallScore) {
        return b.cand.overallScore - a.cand.overallScore;
      }
      if (a.cand.startupTokens !== b.cand.startupTokens) {
        return a.cand.startupTokens - b.cand.startupTokens;
      }
      return a.cand.slug.localeCompare(b.cand.slug);
    });

    const results: RelatedEntry[] = [];
    for (const hit of tier1.slice(0, limit)) {
      seenSlugs.add(hit.cand.slug);
      results.push(this.toRelatedEntry(hit.cand, hit.reason, item.startupTokens));
    }

    if (results.length >= limit) {
      return results;
    }

    const keywords = extractRelatedKeywords(item);
    const safeKeywords = keywords
      .map((kw) => kw.replace(/["*]/g, '').trim())
      .filter((kw) => kw.length >= 2);
    if (safeKeywords.length === 0) {
      return results;
    }

    const ftsExpr = safeKeywords.map((kw) => `"${kw}"*`).join(' OR ');
    const where: string[] = ['extensions_fts MATCH ?', 'e.startup_tokens < ?'];
    const args: Array<string | number> = [ftsExpr, item.startupTokens];

    if (this.optedOutSlugsInDb.length > 0) {
      const placeholders = this.optedOutSlugsInDb.map(() => '?').join(', ');
      where.push(`e.slug NOT IN (${placeholders})`);
      args.push(...this.optedOutSlugsInDb);
    }

    try {
      const rows = this.db
        .prepare(
          `SELECT e.slug FROM extensions e JOIN extensions_fts ON extensions_fts.slug = e.slug WHERE ${where.join(' AND ')} ORDER BY bm25(extensions_fts) ASC LIMIT 80`,
        )
        .all(...args) as Array<{ slug: string }>;

      const tier2: Array<{ cand: IndexedCatalogEntry; hitCount: number }> = [];
      const lowerKeywords = safeKeywords.map((k) => k.toLowerCase());

      for (const row of rows) {
        if (seenSlugs.has(row.slug)) continue;
        const cand = this.indexedBySlug.get(row.slug);
        if (!cand || !isEligible(cand)) continue;
        if (gradeRank(cand.grade) <= itemGradeRank) continue;

        let hitCount = 0;
        for (const kw of lowerKeywords) {
          if (cand.searchText.includes(kw)) hitCount++;
        }
        seenSlugs.add(cand.slug);
        tier2.push({ cand, hitCount });
      }

      tier2.sort((a, b) => {
        if (lowerKeywords.length >= 2) {
          const aMulti = a.hitCount >= 2 ? 1 : 0;
          const bMulti = b.hitCount >= 2 ? 1 : 0;
          if (aMulti !== bMulti) return bMulti - aMulti;
        }
        if (b.hitCount !== a.hitCount) {
          return b.hitCount - a.hitCount;
        }
        if (a.cand.estimated !== b.cand.estimated) {
          return a.cand.estimated ? 1 : -1;
        }
        if (b.cand.overallScore !== a.cand.overallScore) {
          return b.cand.overallScore - a.cand.overallScore;
        }
        if (a.cand.startupTokens !== b.cand.startupTokens) {
          return a.cand.startupTokens - b.cand.startupTokens;
        }
        return a.cand.slug.localeCompare(b.cand.slug);
      });

      const remaining = limit - results.length;
      for (const hit of tier2.slice(0, remaining)) {
        results.push(this.toRelatedEntry(hit.cand, 'keyword', item.startupTokens));
      }
    } catch {
      // Return Tier 1 results if FTS5 query fails
    }

    return results;
  }

  private resolveCandidatesFromSlugs(slugs: string[] | undefined): IndexedCatalogEntry[] {
    if (!slugs || slugs.length === 0) return [];
    const out: IndexedCatalogEntry[] = [];
    for (const s of slugs) {
      const cand = this.indexedBySlug.get(s);
      if (!cand || this.isEntryOptedOut(cand)) continue;
      out.push(cand);
    }
    return out;
  }

  private compareCandidates(a: IndexedCatalogEntry, b: IndexedCatalogEntry, preferMcp: boolean): number {
    if (preferMcp) {
      const aMcp = a.kind === 'mcp' ? 0 : 1;
      const bMcp = b.kind === 'mcp' ? 0 : 1;
      if (aMcp !== bMcp) return aMcp - bMcp;
    }
    const aProbe = a.measurementMethod === 'live-mcp-probe' ? 0 : 1;
    const bProbe = b.measurementMethod === 'live-mcp-probe' ? 0 : 1;
    if (aProbe !== bProbe) return aProbe - bProbe;
    if (a.estimated !== b.estimated) return a.estimated ? 1 : -1;
    if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
    if (a.startupTokens !== b.startupTokens) return a.startupTokens - b.startupTokens;
    return a.slug.localeCompare(b.slug);
  }

  private tieBreakRepoCandidates(
    candidates: IndexedCatalogEntry[],
    entry: SanitizedAuditEntry,
  ): { cand: IndexedCatalogEntry; ambiguous: boolean } {
    if (candidates.length === 1) {
      return { cand: candidates[0], ambiguous: false };
    }

    const entryNameLower = (entry.name || '').trim().toLowerCase();
    const entrySlugLower = (entry.slug || '').trim().toLowerCase();
    const tokens = tokenizeMeaningful(entry.name || entry.slug || '');

    const scored = candidates
      .map((c) => {
        let score = 0;
        const cSlug = c.slug.toLowerCase();
        const cName = c.name.toLowerCase();
        if (entrySlugLower && cSlug === entrySlugLower) score += 100;
        if (entryNameLower && (cName === entryNameLower || cSlug === entryNameLower)) score += 80;
        if (entryNameLower && entryNameLower.length >= 2 && cSlug.includes(entryNameLower)) score += 40;
        for (const t of tokens) {
          if (cSlug.includes(t) || cName.includes(t)) score += 15;
        }
        return { cand: c, score };
      })
      .filter((x) => x.score > 0);

    if (scored.length > 0) {
      scored.sort((a, b) => b.score - a.score || this.compareCandidates(a.cand, b.cand, true));
      return { cand: scored[0].cand, ambiguous: false };
    }

    const sorted = [...candidates].sort((a, b) => this.compareCandidates(a, b, true));
    return { cand: sorted[0], ambiguous: true };
  }

  private findFuzzyCandidateSlug(entry: SanitizedAuditEntry): string | null {
    if (!this.db) return null;
    const rawLabel = (entry.name || entry.slug || '').trim();
    if (!rawLabel || /^server-\d+$/i.test(rawLabel) || /^e\d+$/i.test(rawLabel)) {
      return null;
    }

    const tokens = tokenizeMeaningful(rawLabel);
    if (tokens.length === 0) return null;

    const queryFts = (expr: string): Array<{ slug: string }> => {
      const where: string[] = ['extensions_fts MATCH ?'];
      const args: Array<string | number> = [expr];
      if (this.optedOutSlugsInDb.length > 0) {
        const placeholders = this.optedOutSlugsInDb.map(() => '?').join(', ');
        where.push(`e.slug NOT IN (${placeholders})`);
        args.push(...this.optedOutSlugsInDb);
      }
      return this.db!
        .prepare(
          `SELECT e.slug FROM extensions e JOIN extensions_fts ON extensions_fts.slug = e.slug WHERE ${where.join(' AND ')} ORDER BY bm25(extensions_fts) ASC, e.overall_score DESC LIMIT 12`,
        )
        .all(...args) as Array<{ slug: string }>;
    };

    try {
      const andExpr = tokens.map((t) => `"${t}"*`).join(' AND ');
      let rows = queryFts(andExpr);
      let cands = rows
        .map((r) => this.indexedBySlug.get(r.slug))
        .filter((c): c is IndexedCatalogEntry => Boolean(c && !this.isEntryOptedOut(c)));

      if (cands.length === 0 && tokens.length >= 2) {
        const orExpr = tokens.map((t) => `"${t}"*`).join(' OR ');
        rows = queryFts(orExpr);
        cands = rows
          .map((r) => this.indexedBySlug.get(r.slug))
          .filter((c): c is IndexedCatalogEntry => Boolean(c && !this.isEntryOptedOut(c)));

        cands.sort((a, b) => {
          let aHits = 0;
          let bHits = 0;
          for (const t of tokens) {
            if (a.searchText.includes(t)) aHits++;
            if (b.searchText.includes(t)) bHits++;
          }
          if (bHits !== aHits) return bHits - aHits;
          return this.compareCandidates(a, b, false);
        });
      }

      return cands[0]?.slug ?? null;
    } catch {
      return null;
    }
  }

  private entryDisplayLabel(entry: SanitizedAuditEntry): string {
    return (entry.name || entry.slug || entry.packageId || entry.urlOriginPath || entry.repo || entry.id).slice(0, 80);
  }

  matchConfigEntries(
    entries: SanitizedAuditEntry[],
    options?: { contextWindow?: 128000 | 200000 | 1000000; relatedLimit?: number },
  ): AuditMatchResponse {
    const contextWindow = options?.contextWindow ?? 200000;
    const relatedLimit = options?.relatedLimit ?? RELATED_LIMIT_AUDIT_ROW;
    const cleanEntries = Array.isArray(entries) ? entries.slice(0, 40) : [];
    const snapshotDate = this.manifest?.generatedAt?.slice(0, 10) || null;

    if (!this.db) {
      const { recommendations: _ignored, ...emptySummary } = this.computeStackAggregate([]);
      return {
        matched: [],
        fuzzy: [],
        unmatched: cleanEntries.map((e) => ({ id: e.id, label: this.entryDisplayLabel(e) })),
        contextWindow,
        snapshotDate,
        ...emptySummary,
      };
    }

    const matched: AuditMatchedRecord[] = [];
    const fuzzy: AuditMatchedRecord[] = [];
    const unmatched: AuditUnmatchedEntry[] = [];
    const seenMatchedSlugs = new Set<string>();
    const seenFuzzySlugs = new Set<string>();
    const deferredRepoFuzzy: Array<{ entry: SanitizedAuditEntry; slug: string }> = [];
    const pendingFuzzy: SanitizedAuditEntry[] = [];

    for (const entry of cleanEntries) {
      let hitSlug: string | null = null;
      let hitConfidence: AuditMatchConfidence | null = null;
      let isAmbiguousRepo = false;

      // Priority 1: exact slug or registryId
      const slugKey = entry.slug?.trim().toLowerCase();
      const nameKey = entry.name?.trim().toLowerCase();
      if (slugKey) {
        const directSlug = this.slugIndex.get(slugKey);
        if (directSlug) {
          const cand = this.indexedBySlug.get(directSlug);
          if (cand && !this.isEntryOptedOut(cand)) {
            hitSlug = cand.slug;
            hitConfidence = 'exact';
          }
        }
        if (!hitSlug) {
          const regCands = this.resolveCandidatesFromSlugs(this.registryIdIndex.get(slugKey));
          if (regCands.length > 0) {
            regCands.sort((a, b) => this.compareCandidates(a, b, false));
            hitSlug = regCands[0].slug;
            hitConfidence = 'exact';
          }
        }
      }
      if (!hitSlug && nameKey) {
        const regCands = this.resolveCandidatesFromSlugs(this.registryIdIndex.get(nameKey));
        if (regCands.length > 0) {
          regCands.sort((a, b) => this.compareCandidates(a, b, false));
          hitSlug = regCands[0].slug;
          hitConfidence = 'exact';
        }
      }

      // Priority 2: normalized remoteUrl or non-hub GitHub repo
      if (!hitSlug && entry.urlOriginPath) {
        const normUrl = extractNormalizedRemoteUrl(entry.urlOriginPath);
        if (normUrl) {
          const urlCands = this.resolveCandidatesFromSlugs(this.remoteUrlIndex.get(normUrl));
          if (urlCands.length > 0) {
            const picked = this.tieBreakRepoCandidates(urlCands, entry);
            hitSlug = picked.cand.slug;
            hitConfidence = 'url';
          }
        }
        if (!hitSlug) {
          const ghRepo = extractGitHubRepo(entry.urlOriginPath) || extractNormalizedRepo(entry.urlOriginPath);
          if (ghRepo && ghRepo !== 'modelcontextprotocol/registry') {
            const repoCands = this.resolveCandidatesFromSlugs(this.repoIndex.get(ghRepo));
            if (repoCands.length > 0) {
              const picked = this.tieBreakRepoCandidates(repoCands, entry);
              hitSlug = picked.cand.slug;
              if (picked.ambiguous) {
                hitConfidence = 'name-fuzzy';
                isAmbiguousRepo = true;
              } else {
                hitConfidence = 'url';
              }
            }
          }
        }
      }
      if (!hitSlug && entry.repo) {
        const normRepo =
          extractNormalizedRepo(`https://github.com/${entry.repo.replace(/^\/+/, '')}`) ||
          entry.repo.trim().toLowerCase();
        if (normRepo && normRepo !== 'modelcontextprotocol/registry') {
          const repoCands = this.resolveCandidatesFromSlugs(this.repoIndex.get(normRepo));
          if (repoCands.length > 0) {
            const picked = this.tieBreakRepoCandidates(repoCands, entry);
            hitSlug = picked.cand.slug;
            if (picked.ambiguous) {
              hitConfidence = 'name-fuzzy';
              isAmbiguousRepo = true;
            } else {
              hitConfidence = 'url';
            }
          }
        }
      }

      // Priority 3: normalized packageId
      if (!hitSlug && entry.packageId) {
        const normPkg = normalizePackageId(entry.packageId);
        if (normPkg) {
          const pkgCands = this.resolveCandidatesFromSlugs(this.packageIdIndex.get(normPkg.toLowerCase()));
          if (pkgCands.length > 0) {
            pkgCands.sort((a, b) => {
              if (a.estimated !== b.estimated) return a.estimated ? 1 : -1;
              if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
              return a.startupTokens - b.startupTokens;
            });
            hitSlug = pkgCands[0].slug;
            hitConfidence = 'package';
          }
        }
      }

      if (hitSlug && hitConfidence === 'name-fuzzy' && isAmbiguousRepo) {
        deferredRepoFuzzy.push({ entry, slug: hitSlug });
        continue;
      }

      if (hitSlug && hitConfidence) {
        const rec = this.getBySlug(hitSlug);
        if (rec) {
          if (!seenMatchedSlugs.has(rec.slug)) {
            seenMatchedSlugs.add(rec.slug);
            const related = shouldShowRelatedLeaner(rec) ? this.findRelatedLeaner(rec, relatedLimit) : [];
            matched.push({
              id: entry.id,
              inputLabel: this.entryDisplayLabel(entry),
              confidence: hitConfidence,
              includedByDefault: true,
              item: rec,
              related,
            });
          }
          continue;
        }
      }

      pendingFuzzy.push(entry);
    }

    for (const deferred of deferredRepoFuzzy) {
      const rec = this.getBySlug(deferred.slug);
      if (!rec) {
        unmatched.push({ id: deferred.entry.id, label: this.entryDisplayLabel(deferred.entry) });
        continue;
      }
      if (seenMatchedSlugs.has(rec.slug) || seenFuzzySlugs.has(rec.slug)) {
        continue;
      }
      seenFuzzySlugs.add(rec.slug);
      const related = shouldShowRelatedLeaner(rec) ? this.findRelatedLeaner(rec, relatedLimit) : [];
      fuzzy.push({
        id: deferred.entry.id,
        inputLabel: this.entryDisplayLabel(deferred.entry),
        confidence: 'name-fuzzy',
        includedByDefault: false,
        item: rec,
        related,
      });
    }

    // Priority 4: FTS5 name-fuzzy fallback (excluded from headline totals by default)
    for (const entry of pendingFuzzy) {
      const fuzzySlug = this.findFuzzyCandidateSlug(entry);
      const rec = fuzzySlug ? this.getBySlug(fuzzySlug) : null;
      if (!rec) {
        unmatched.push({ id: entry.id, label: this.entryDisplayLabel(entry) });
        continue;
      }
      if (seenMatchedSlugs.has(rec.slug) || seenFuzzySlugs.has(rec.slug)) {
        continue;
      }
      seenFuzzySlugs.add(rec.slug);
      const related = shouldShowRelatedLeaner(rec) ? this.findRelatedLeaner(rec, relatedLimit) : [];
      fuzzy.push({
        id: entry.id,
        inputLabel: this.entryDisplayLabel(entry),
        confidence: 'name-fuzzy',
        includedByDefault: false,
        item: rec,
        related,
      });
    }

    const { recommendations: _ignored, ...summary } = this.computeStackAggregate(matched.map((m) => m.item));

    return {
      matched,
      fuzzy,
      unmatched,
      contextWindow,
      snapshotDate,
      ...summary,
    };
  }

  close(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // ignore
      }
      this.db = null;
    }
    if (this.activeTempPath) {
      try {
        if (fs.existsSync(this.activeTempPath)) fs.unlinkSync(this.activeTempPath);
      } catch {
        // ignore
      }
      this.activeTempPath = null;
    }
    this.optedOutSlugsInDb = [];
    this.optedOutSlugSet.clear();
    this.slugIndex.clear();
    this.registryIdIndex.clear();
    this.remoteUrlIndex.clear();
    this.repoIndex.clear();
    this.packageIdIndex.clear();
    this.indexedEntries = [];
    this.indexedBySlug.clear();
  }
}

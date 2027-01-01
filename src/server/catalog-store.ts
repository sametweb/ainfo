import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Storage } from '@google-cloud/storage';

import { buildSelfAinfoMcpRecord } from '../mcp-tools.js';
import {
  applyContestedOverlay,
  isOptedOutCandidate,
  isOptedOutSlug,
  loadContestedConfig,
  loadOptOutConfig,
} from '../overrides.js';
import { sanitizeLegacyVerdict, scoreToGrade } from '../scorer.js';
import { sanitizeLegacyFindings } from '../security.js';
import { estimateCostPer1kTurns } from '../tokenizer.js';
import type {
  CatalogManifest,
  ContestedConfig,
  DataSource,
  ExtensionKind,
  ExtensionRecord,
  OptOutConfig,
  StackCheckResult,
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

const VALID_SQLITE_OBJECT_RE = /^releases\/[A-Za-z0-9._-]+\/catalog\.sqlite$/;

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
    const optedOut = slugRows
      .filter((r) => {
        if (isOptedOutSlug(r.slug, this.optOutCfg)) return true;
        try {
          const parsed = JSON.parse(r.payload_json) as ExtensionRecord;
          return isOptedOutCandidate(
            {
              slug: parsed.slug,
              registryId: parsed.registryId,
              sourceUrl: parsed.sourceUrl,
              remoteUrl: parsed.remoteUrl,
            },
            this.optOutCfg,
          );
        } catch {
          return false;
        }
      })
      .map((r) => r.slug);

    const prevDb = this.db;
    const prevTempPath = this.activeTempPath;

    this.db = nextDb;
    this.manifest = manifest;
    this.currentVersion = manifest.version;
    this.dataSource = source;
    this.degraded = degraded;
    this.lastSyncAt = new Date().toISOString();
    this.optedOutSlugsInDb = optedOut;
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
    return isOptedOutSlug(slug, this.optOutCfg) || this.optedOutSlugsInDb.includes(slug);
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

    const totalStartupTokens = matched.reduce((sum, r) => sum + r.startupTokens, 0);
    const totalActivationTokens = matched.reduce((sum, r) => sum + r.activationTokens, 0);
    const totalTools = matched.reduce((sum, r) => sum + r.toolCount, 0);
    const estimatedCount = matched.filter((m) => m.estimated).length;
    const hasEstimated = estimatedCount > 0;
    const costs = estimateCostPer1kTurns(totalStartupTokens);

    const toolOwners = new Map<string, string[]>();
    for (const rec of matched) {
      for (const t of rec.tools) {
        const key = t.name.toLowerCase();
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
      matched,
      notFound,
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
  }
}

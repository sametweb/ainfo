import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Storage } from '@google-cloud/storage';

import { scoreToGrade } from '../scorer.js';
import { estimateCostPer1kTurns } from '../tokenizer.js';
import type {
  CatalogManifest,
  ExtensionKind,
  ExtensionRecord,
  StackCheckResult,
} from '../types.js';

export interface SearchParams {
  q?: string;
  kind?: ExtensionKind;
  maxTokens?: number;
  minSecurity?: number;
  method?: string;
  sort?: 'score' | 'bloated' | 'lean' | 'security';
  limit?: number;
  offset?: number;
}

export class CatalogStore {
  private db: DatabaseSync | null = null;
  private manifest: CatalogManifest | null = null;
  private currentVersion = '';
  private readonly gcsBucket?: string;
  private readonly localLatestDir: string;
  private readonly tmpSqlitePath: string;
  private refreshTimer: NodeJS.Timeout | null = null;

  constructor(options?: { gcsBucket?: string; localLatestDir?: string }) {
    this.gcsBucket = options?.gcsBucket || process.env.GCS_BUCKET || undefined;
    this.localLatestDir = options?.localLatestDir || path.resolve(process.cwd(), 'data', 'latest');
    this.tmpSqlitePath = path.join(os.tmpdir(), 'ainfo-catalog-active.sqlite');
  }

  async init(): Promise<void> {
    await this.loadLatest();
    if (this.gcsBucket) {
      // Poll GCS latest.json pointer every 5 minutes for zero-downtime hot reload
      this.refreshTimer = setInterval(() => {
        void this.loadLatest().catch((err) => {
          console.warn('[catalog] GCS refresh check failed:', err instanceof Error ? err.message : String(err));
        });
      }, 5 * 60 * 1000);
      this.refreshTimer.unref();
    }
  }

  async loadLatest(): Promise<void> {
    if (this.gcsBucket) {
      try {
        const storage = new Storage();
        const bucket = storage.bucket(this.gcsBucket);
        const [rawManifest] = await bucket.file('latest.json').download();
        const remoteManifest = JSON.parse(rawManifest.toString('utf8')) as CatalogManifest;

        if (remoteManifest.version !== this.currentVersion) {
          const stagingPath = `${this.tmpSqlitePath}.${Date.now()}`;
          await bucket.file(remoteManifest.sqliteObject).download({ destination: stagingPath });
          this.swapDatabase(stagingPath, remoteManifest);
          console.log(
            `[catalog] Loaded GCS snapshot ${remoteManifest.version} (${remoteManifest.totalItems} items) from gs://${this.gcsBucket}`,
          );
        }
        return;
      } catch (err) {
        console.warn(
          '[catalog] Could not load from GCS, falling back to local snapshot:',
          err instanceof Error ? err.message : String(err),
        );
      }
    }

    const localManifestPath = path.join(this.localLatestDir, 'latest.json');
    const localSqlitePath = path.join(this.localLatestDir, 'catalog.sqlite');
    if (fs.existsSync(localManifestPath) && fs.existsSync(localSqlitePath)) {
      const localManifest = JSON.parse(fs.readFileSync(localManifestPath, 'utf8')) as CatalogManifest;
      if (localManifest.version !== this.currentVersion) {
        this.swapDatabase(localSqlitePath, localManifest, false);
        console.log(
          `[catalog] Loaded local snapshot ${localManifest.version} (${localManifest.totalItems} items)`,
        );
      }
    }
  }

  private swapDatabase(filePath: string, manifest: CatalogManifest, ownTempFile = true): void {
    const nextDb = new DatabaseSync(filePath, { readOnly: true });
    const prevDb = this.db;
    this.db = nextDb;
    this.manifest = manifest;
    this.currentVersion = manifest.version;
    if (prevDb) {
      try {
        prevDb.close();
      } catch {
        // ignore
      }
    }
    if (ownTempFile && filePath !== this.tmpSqlitePath) {
      try {
        fs.renameSync(filePath, this.tmpSqlitePath);
      } catch {
        // ignore if already open on linux/mac
      }
    }
  }

  getManifest(): CatalogManifest | null {
    return this.manifest;
  }

  search(params: SearchParams): { total: number; items: ExtensionRecord[] } {
    if (!this.db) return { total: 0, items: [] };

    const where: string[] = [];
    const args: Array<string | number> = [];
    let joinFts = false;

    const cleanQ = (params.q || '')
      .trim()
      .replace(/["'*^(){}[\]:]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2)
      .slice(0, 6);

    if (cleanQ.length > 0) {
      joinFts = true;
      const ftsExpr = cleanQ.map((t) => `${t}*`).join(' AND ');
      where.push('extensions_fts MATCH ?');
      args.push(ftsExpr);
    }

    if (params.kind) {
      where.push('e.kind = ?');
      args.push(params.kind);
    }
    if (typeof params.maxTokens === 'number' && Number.isFinite(params.maxTokens)) {
      where.push('e.startup_tokens <= ?');
      args.push(Math.max(0, Math.round(params.maxTokens)));
    }
    if (typeof params.minSecurity === 'number' && Number.isFinite(params.minSecurity)) {
      where.push('e.security_score >= ?');
      args.push(Math.max(0, Math.min(100, Math.round(params.minSecurity))));
    }
    if (params.method) {
      where.push('e.measurement_method = ?');
      args.push(params.method);
    }

    const fromClause = joinFts
      ? 'FROM extensions e JOIN extensions_fts ON extensions_fts.slug = e.slug'
      : 'FROM extensions e';
    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    let orderBy = 'ORDER BY e.overall_score DESC, e.startup_tokens ASC';
    if (params.sort === 'bloated') orderBy = 'ORDER BY e.startup_tokens DESC, e.overall_score ASC';
    else if (params.sort === 'lean') orderBy = 'ORDER BY e.startup_tokens ASC, e.overall_score DESC';
    else if (params.sort === 'security') orderBy = 'ORDER BY e.security_score DESC, e.overall_score DESC';

    const limit = Math.min(100, Math.max(1, params.limit || 24));
    const offset = Math.max(0, params.offset || 0);

    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt ${fromClause} ${whereClause}`)
      .get(...args) as { cnt?: number } | undefined;
    const total = Number(countRow?.cnt || 0);

    const rows = this.db
      .prepare(`SELECT e.payload_json ${fromClause} ${whereClause} ${orderBy} LIMIT ? OFFSET ?`)
      .all(...args, limit, offset) as Array<{ payload_json: string }>;

    return {
      total,
      items: rows.map((r) => JSON.parse(r.payload_json) as ExtensionRecord),
    };
  }

  getBySlug(slug: string): ExtensionRecord | null {
    if (!this.db) return null;
    const row = this.db
      .prepare('SELECT payload_json FROM extensions WHERE slug = ? LIMIT 1')
      .get(slug) as { payload_json?: string } | undefined;
    return row?.payload_json ? (JSON.parse(row.payload_json) as ExtensionRecord) : null;
  }

  listAllSlugs(limit = 1000): string[] {
    if (!this.db) return [];
    const rows = this.db
      .prepare('SELECT slug FROM extensions ORDER BY overall_score DESC LIMIT ?')
      .all(limit) as Array<{ slug: string }>;
    return rows.map((r) => r.slug);
  }

  checkStack(slugs: string[]): StackCheckResult {
    const cleanSlugs = Array.from(new Set(slugs.map((s) => s.trim()).filter(Boolean))).slice(0, 40);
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
    const costs = estimateCostPer1kTurns(totalStartupTokens);

    // Detect duplicate tool names across selected MCPs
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
      recommendations.push(
        `Your stack injects ${totalStartupTokens.toLocaleString()} tokens on every turn (~$${costs.sonnetUsd}/1k Sonnet turns, ~$${costs.opusUsd}/1k Opus turns). Disable heavy MCPs globally and enable per-project.`,
      );
    }
    if (totalTools > 40) {
      recommendations.push(
        `${totalTools} tools loaded simultaneously — LLMs degrade in tool-routing accuracy above ~40 tools.`,
      );
    }
    if (collisions.length > 0) {
      recommendations.push(
        `Found ${collisions.length} tool-name collision(s) (${collisions.map((c) => c.toolName).join(', ')}). Namespace or disable one conflicting server.`,
      );
    }
    const stdioCount = matched.filter((m) => m.transport === 'stdio').length;
    if (stdioCount > 0) {
      recommendations.push(
        `${stdioCount} extension(s) execute locally via STDIO — prefer hosted HTTPS MCPs where available to reduce host exposure.`,
      );
    }
    if (recommendations.length === 0 && matched.length > 0) {
      recommendations.push('Lean, low-friction stack with minimal context tax and zero detected tool collisions.');
    }

    return {
      matched,
      notFound,
      totalStartupTokens,
      totalActivationTokens,
      totalTools,
      estCostPer1kTurnsSonnetUsd: costs.sonnetUsd,
      estCostPer1kTurnsOpusUsd: costs.opusUsd,
      collisions,
      stackGrade,
      recommendations,
    };
  }
}

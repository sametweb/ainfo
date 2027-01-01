import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { Storage } from '@google-cloud/storage';

import type { CatalogManifest, CatalogStats, ExtensionKind, ExtensionRecord, Grade } from './types.js';

export function computeCatalogStats(items: ExtensionRecord[]): CatalogStats {
  const byKind: Record<ExtensionKind, number> = { mcp: 0, skill: 0, plugin: 0, agent: 0 };
  const gradeDistribution: Record<Grade, number> = { 'A+': 0, A: 0, B: 0, C: 0, D: 0, F: 0 };

  for (const item of items) {
    byKind[item.kind] = (byKind[item.kind] || 0) + 1;
    gradeDistribution[item.grade] = (gradeDistribution[item.grade] || 0) + 1;
  }

  const startups = items.map((i) => i.startupTokens).sort((a, b) => a - b);
  const avgStartupTokens =
    startups.length > 0 ? Math.round(startups.reduce((a, b) => a + b, 0) / startups.length) : 0;
  const medianStartupTokens =
    startups.length > 0 ? startups[Math.floor(startups.length / 2)] : 0;

  const topBloated = [...items]
    .sort((a, b) => b.startupTokens - a.startupTokens)
    .slice(0, 12)
    .map((i) => ({
      slug: i.slug,
      name: i.name,
      kind: i.kind,
      startupTokens: i.startupTokens,
      grade: i.grade,
    }));

  const topLean = [...items]
    .filter((i) => i.overallScore >= 85)
    .sort((a, b) => b.overallScore - a.overallScore || a.startupTokens - b.startupTokens)
    .slice(0, 12)
    .map((i) => ({
      slug: i.slug,
      name: i.name,
      kind: i.kind,
      startupTokens: i.startupTokens,
      overallScore: i.overallScore,
      grade: i.grade,
    }));

  return {
    total: items.length,
    byKind,
    avgStartupTokens,
    medianStartupTokens,
    gradeDistribution,
    topBloated,
    topLean,
  };
}

export function buildSqliteSnapshot(items: ExtensionRecord[], sqlitePath: string): void {
  if (fs.existsSync(sqlitePath)) {
    fs.unlinkSync(sqlitePath);
  }
  fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });

  const db = new DatabaseSync(sqlitePath);
  db.exec(`
    PRAGMA journal_mode = OFF;
    PRAGMA synchronous = OFF;
    PRAGMA page_size = 4096;

    CREATE TABLE extensions (
      slug TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      provider TEXT NOT NULL,
      description TEXT NOT NULL,
      transport TEXT NOT NULL,
      measurement_method TEXT NOT NULL,
      startup_tokens INTEGER NOT NULL,
      activation_tokens INTEGER NOT NULL,
      total_tokens INTEGER NOT NULL,
      tool_count INTEGER NOT NULL,
      efficiency_score INTEGER NOT NULL,
      security_score INTEGER NOT NULL,
      ergonomics_score INTEGER NOT NULL,
      overall_score INTEGER NOT NULL,
      grade TEXT NOT NULL,
      stars INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL
    );

    CREATE INDEX idx_ext_kind ON extensions(kind);
    CREATE INDEX idx_ext_tokens ON extensions(startup_tokens);
    CREATE INDEX idx_ext_score ON extensions(overall_score DESC);
    CREATE INDEX idx_ext_grade ON extensions(grade);

    CREATE VIRTUAL TABLE extensions_fts USING fts5(
      slug UNINDEXED,
      name,
      provider,
      description,
      tags,
      tools_text,
      tokenize = 'unicode61'
    );
  `);

  const insertMain = db.prepare(`
    INSERT INTO extensions (
      slug, name, kind, provider, description, transport, measurement_method,
      startup_tokens, activation_tokens, total_tokens, tool_count,
      efficiency_score, security_score, ergonomics_score, overall_score,
      grade, stars, payload_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertFts = db.prepare(`
    INSERT INTO extensions_fts (slug, name, provider, description, tags, tools_text)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN TRANSACTION');
  for (const item of items) {
    insertMain.run(
      item.slug,
      item.name,
      item.kind,
      item.provider,
      item.description,
      item.transport,
      item.measurementMethod,
      item.startupTokens,
      item.activationTokens,
      item.totalTokens,
      item.toolCount,
      item.efficiencyScore,
      item.securityScore,
      item.ergonomicsScore,
      item.overallScore,
      item.grade,
      item.stars || 0,
      JSON.stringify(item),
    );

    insertFts.run(
      item.slug,
      item.name,
      item.provider,
      item.description,
      item.tags.join(' '),
      item.tools.map((t) => t.name).join(' '),
    );
  }
  db.exec('COMMIT');
  db.exec('VACUUM;');
  db.close();
}

function readPreviousTotal(latestManifestPath: string): number {
  let rawText: string;
  try {
    rawText = fs.readFileSync(latestManifestPath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return 0;
    throw err;
  }
  const raw = JSON.parse(rawText) as Partial<CatalogManifest>;
  return typeof raw.totalItems === 'number' && Number.isFinite(raw.totalItems) ? raw.totalItems : 0;
}

function isNotFoundError(err: unknown): boolean {
  const e = err as { code?: unknown; status?: unknown } | null;
  return e?.code === 404 || e?.status === 404 || e?.code === 'ENOENT';
}

function writeAtomicFile(destPath: string, data: Buffer | string): void {
  const tmpPath = `${destPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, destPath);
}

function copyAtomicFile(srcPath: string, destPath: string): void {
  const tmpPath = `${destPath}.tmp.${process.pid}.${Date.now()}`;
  fs.copyFileSync(srcPath, tmpPath);
  fs.renameSync(tmpPath, destPath);
}

export async function publishSnapshot(
  items: ExtensionRecord[],
  options: {
    localDir: string;
    gcsBucket?: string;
    minItems?: number;
    forcePublish?: boolean;
  },
): Promise<CatalogManifest> {
  const minItems =
    options.minItems ??
    (Number.isFinite(Number(process.env.MIN_SNAPSHOT_ITEMS)) && process.env.MIN_SNAPSHOT_ITEMS
      ? Number(process.env.MIN_SNAPSHOT_ITEMS)
      : 50);
  const forcePublish = options.forcePublish === true || process.env.FORCE_PUBLISH === 'true';

  const latestDir = path.join(options.localDir, 'latest');
  const latestManifestPath = path.join(latestDir, 'latest.json');

  if (!forcePublish && items.length < minItems) {
    throw new Error(
      `Shrink guard aborted publish: candidate snapshot has ${items.length} items, below minimum threshold ${minItems}.`,
    );
  }

  let prevTotal = readPreviousTotal(latestManifestPath);
  let storageClient: Storage | null = null;
  if (options.gcsBucket) {
    storageClient = new Storage();
    try {
      const [rawGcsManifest] = await storageClient.bucket(options.gcsBucket).file('latest.json').download();
      const gcsManifest = JSON.parse(rawGcsManifest.toString('utf8')) as Partial<CatalogManifest>;
      if (typeof gcsManifest.totalItems === 'number' && Number.isFinite(gcsManifest.totalItems)) {
        prevTotal = Math.max(prevTotal, gcsManifest.totalItems);
      }
    } catch (err) {
      if (!isNotFoundError(err)) {
        throw err;
      }
    }
  }

  if (!forcePublish && prevTotal > 0 && items.length < prevTotal * 0.5) {
    throw new Error(
      `Shrink guard aborted publish: candidate snapshot has ${items.length} items, more than 50% drop from previous ${prevTotal} items.`,
    );
  }

  const version = new Date().toISOString().replace(/[:.]/g, '-');
  const releaseDir = path.join(options.localDir, 'releases', version);
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.mkdirSync(latestDir, { recursive: true });

  const sqliteFile = path.join(releaseDir, 'catalog.sqlite');
  const jsonGzFile = path.join(releaseDir, 'catalog.json.gz');

  buildSqliteSnapshot(items, sqliteFile);
  const gzBuffer = zlib.gzipSync(Buffer.from(JSON.stringify(items), 'utf8'), { level: 9 });
  fs.writeFileSync(jsonGzFile, gzBuffer);

  const manifest: CatalogManifest = {
    version,
    generatedAt: new Date().toISOString(),
    sqliteObject: `releases/${version}/catalog.sqlite`,
    jsonObject: `releases/${version}/catalog.json.gz`,
    totalItems: items.length,
    stats: computeCatalogStats(items),
  };

  // Update local latest snapshot atomically via temp file + rename
  copyAtomicFile(sqliteFile, path.join(latestDir, 'catalog.sqlite'));
  copyAtomicFile(jsonGzFile, path.join(latestDir, 'catalog.json.gz'));
  writeAtomicFile(latestManifestPath, JSON.stringify(manifest, null, 2));

  // Publish immutable versioned snapshot to Google Cloud Storage if configured
  if (options.gcsBucket && storageClient) {
    const bucket = storageClient.bucket(options.gcsBucket);

    await Promise.all([
      bucket.upload(sqliteFile, {
        destination: manifest.sqliteObject,
        metadata: {
          contentType: 'application/x-sqlite3',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
      bucket.upload(jsonGzFile, {
        destination: manifest.jsonObject,
        metadata: {
          contentType: 'application/json',
          contentEncoding: 'gzip',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
    ]);

    // Atomic pointer swap
    await bucket.file('latest.json').save(JSON.stringify(manifest, null, 2), {
      contentType: 'application/json',
      metadata: { cacheControl: 'public, max-age=60' },
    });

    console.log(`[GCS] Published ${items.length} items to gs://${options.gcsBucket}/${manifest.sqliteObject}`);
  }

  return manifest;
}

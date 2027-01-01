import fs from 'node:fs';
import path from 'node:path';

import type {
  ContestedConfig,
  ContestedEntry,
  ExtensionRecord,
  OptOutConfig,
} from './types.js';

export function loadOptOutConfig(filePath?: string): OptOutConfig {
  const resolved = filePath || path.resolve(process.cwd(), 'config', 'opt-out.json');
  let rawText: string;
  try {
    rawText = fs.readFileSync(resolved, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return { slugs: [], registryIds: [], domains: [], repos: [], entries: [] };
    }
    console.error(
      '[overrides] Failed to read opt-out config:',
      err instanceof Error ? err.message : String(err),
    );
    throw err;
  }

  try {
    const raw = JSON.parse(rawText) as Partial<OptOutConfig>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Opt-out config must be a JSON object');
    }
    return {
      slugs: Array.isArray(raw.slugs) ? raw.slugs.map((s) => String(s)) : [],
      registryIds: Array.isArray(raw.registryIds) ? raw.registryIds.map((s) => String(s)) : [],
      domains: Array.isArray(raw.domains) ? raw.domains.map((s) => String(s)) : [],
      repos: Array.isArray(raw.repos) ? raw.repos.map((s) => String(s)) : [],
      entries: Array.isArray(raw.entries) ? raw.entries : [],
    };
  } catch (err) {
    console.error(
      '[overrides] Invalid opt-out config JSON:',
      err instanceof Error ? err.message : String(err),
    );
    throw err;
  }
}

export function loadContestedConfig(filePath?: string): ContestedConfig {
  const resolved = filePath || path.resolve(process.cwd(), 'config', 'contested.json');
  let rawText: string;
  try {
    rawText = fs.readFileSync(resolved, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return { entries: [] };
    }
    console.error(
      '[overrides] Failed to read contested config:',
      err instanceof Error ? err.message : String(err),
    );
    throw err;
  }

  try {
    const raw = JSON.parse(rawText) as Partial<ContestedConfig>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Contested config must be a JSON object');
    }
    return {
      entries: Array.isArray(raw.entries) ? raw.entries : [],
    };
  } catch (err) {
    console.error(
      '[overrides] Invalid contested config JSON:',
      err instanceof Error ? err.message : String(err),
    );
    throw err;
  }
}

export function isOptedOutSlug(slug: string, cfg?: OptOutConfig): boolean {
  const config = cfg || loadOptOutConfig();
  const target = slug.trim().toLowerCase();
  if (!target) return false;

  if (config.slugs.some((s) => s.trim().toLowerCase() === target)) {
    return true;
  }
  return Boolean(
    config.entries?.some(
      (e) => e.type === 'slug' && e.match.trim().toLowerCase() === target,
    ),
  );
}

function extractHostname(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname.trim().toLowerCase() || null;
  } catch {
    return null;
  }
}

function extractGitHubRepo(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase() !== 'github.com') return null;
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0].toLowerCase();
    const repo = parts[1].replace(/\.git$/i, '').toLowerCase();
    return owner && repo ? `${owner}/${repo}` : null;
  } catch {
    return null;
  }
}

function matchesDomain(hostname: string, domain: string): boolean {
  const d = domain.trim().toLowerCase().replace(/^\.+/, '');
  if (!d) return false;
  return hostname === d || hostname.endsWith(`.${d}`);
}

export function isOptedOutCandidate(
  candidate: {
    slug?: string;
    registryId?: string;
    repo?: string;
    sourceUrl?: string;
    remoteUrl?: string;
  },
  cfg?: OptOutConfig,
): boolean {
  const config = cfg || loadOptOutConfig();

  if (candidate.slug && isOptedOutSlug(candidate.slug, config)) {
    return true;
  }

  const registryId = candidate.registryId?.trim().toLowerCase();
  if (registryId) {
    if (config.registryIds.some((r) => r.trim().toLowerCase() === registryId)) {
      return true;
    }
    if (
      config.entries?.some(
        (e) => e.type === 'registryId' && e.match.trim().toLowerCase() === registryId,
      )
    ) {
      return true;
    }
  }

  const repo = (candidate.repo || extractGitHubRepo(candidate.sourceUrl) || '').trim().toLowerCase();
  if (repo) {
    if (config.repos.some((r) => r.trim().toLowerCase() === repo)) {
      return true;
    }
    if (
      config.entries?.some(
        (e) => e.type === 'repo' && e.match.trim().toLowerCase() === repo,
      )
    ) {
      return true;
    }
  }

  const hostnames = [extractHostname(candidate.remoteUrl), extractHostname(candidate.sourceUrl)].filter(
    (h): h is string => Boolean(h),
  );

  if (hostnames.length > 0) {
    const domainList = [
      ...config.domains,
      ...(config.entries?.filter((e) => e.type === 'domain').map((e) => e.match) || []),
    ];
    for (const host of hostnames) {
      if (domainList.some((d) => matchesDomain(host, d))) {
        return true;
      }
    }
  }

  return false;
}

export function getContestedEntry(slug: string, cfg?: ContestedConfig): ContestedEntry | undefined {
  const config = cfg || loadContestedConfig();
  const target = slug.trim().toLowerCase();
  if (!target) return undefined;
  return config.entries.find((e) => e.slug.trim().toLowerCase() === target);
}

export function applyContestedOverlay(rec: ExtensionRecord, cfg?: ContestedConfig): ExtensionRecord {
  const entry = getContestedEntry(rec.slug, cfg);
  if (!entry) return rec;

  const contestedCodes = new Set(entry.findingCodes.map((c) => c.trim().toUpperCase()));
  const hasUncontestedCritical = rec.findings.some(
    (f) => f.severity === 'critical' && !contestedCodes.has(f.code.toUpperCase()),
  );

  const verdict =
    !hasUncontestedCritical && /critical-tier static pattern|critical security/i.test(rec.verdict)
      ? `Finding under maintainer review (since ${entry.since}) — inspect upstream source for details.`
      : rec.verdict;

  return {
    ...rec,
    verdict,
    reviewStatus: {
      status: 'under-review',
      since: entry.since,
      findingCodes: [...entry.findingCodes],
      ...(entry.ticketRef ? { ticketRef: entry.ticketRef } : {}),
    },
  };
}

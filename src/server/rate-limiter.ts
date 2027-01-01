import crypto from 'node:crypto';
import net from 'node:net';

import { RATE_LIMITS } from '../constants.js';

export type RouteGroup = 'search' | 'check-stack' | 'mcp' | 'badge' | 'waitlist';

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSeconds: number;
  retryAfterSeconds: number;
}

export interface RequestLike {
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string | undefined };
}

export interface RateLimiterOptions {
  limits?: Partial<Record<RouteGroup, RateLimitRule>>;
  secretRotationMs?: number;
  maxKeys?: number;
  nowMs?: () => number;
}

interface BucketEntry {
  timestamps: number[];
  windowMs: number;
}

const DEFAULT_SECRET_ROTATION_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_KEYS = 10_000;
const PRUNE_INTERVAL_MS = 60_000;

export function extractClientIp(req: RequestLike, trustProxy: boolean): string {
  if (trustProxy) {
    const rawXff = req.headers?.['x-forwarded-for'];
    const joined = Array.isArray(rawXff) ? rawXff.join(',') : rawXff;
    if (typeof joined === 'string' && joined.trim().length > 0) {
      const parts = joined.split(',');
      // Cloud Run appends the real client IP on the right; scanning right-to-left prevents spoofed prepended headers.
      for (let i = parts.length - 1; i >= 0; i--) {
        const candidate = parts[i].trim();
        if (candidate && net.isIP(candidate) !== 0) {
          return candidate;
        }
      }
    }
  }

  const remote = req.socket?.remoteAddress?.trim();
  if (remote) return remote;
  return 'unknown';
}

export function getHeaderMap(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.resetEpochSeconds),
  };
  if (!result.allowed) {
    headers['Retry-After'] = String(result.retryAfterSeconds);
  }
  return headers;
}

export class RateLimiter {
  private readonly rules: Record<RouteGroup, RateLimitRule>;
  private readonly secretRotationMs: number;
  private readonly maxKeys: number;
  private readonly nowMs: () => number;
  private readonly buckets = new Map<string, BucketEntry>();

  private secret: Buffer;
  private secretCreatedAt: number;
  private lastPruneAt: number;
  private checksSincePrune = 0;

  constructor(options?: RateLimiterOptions) {
    this.nowMs = options?.nowMs ?? (() => Date.now());
    this.secretRotationMs = Math.max(1_000, options?.secretRotationMs ?? DEFAULT_SECRET_ROTATION_MS);
    this.maxKeys = Math.max(1, options?.maxKeys ?? DEFAULT_MAX_KEYS);
    this.rules = {
      search: { limit: RATE_LIMITS.searchPerMin, windowMs: 60_000, ...options?.limits?.search },
      'check-stack': { limit: RATE_LIMITS.checkStackPerMin, windowMs: 60_000, ...options?.limits?.['check-stack'] },
      mcp: { limit: RATE_LIMITS.mcpPerMin, windowMs: 60_000, ...options?.limits?.mcp },
      badge: { limit: RATE_LIMITS.badgePerMin, windowMs: 60_000, ...options?.limits?.badge },
      waitlist: { limit: RATE_LIMITS.waitlistPerHour, windowMs: 3_600_000, ...options?.limits?.waitlist },
    };
    this.secret = crypto.randomBytes(32);
    const now = this.nowMs();
    this.secretCreatedAt = now;
    this.lastPruneAt = now;
  }

  private maybeRotateSecret(now: number): void {
    if (now - this.secretCreatedAt >= this.secretRotationMs) {
      this.secret = crypto.randomBytes(32);
      this.secretCreatedAt = now;
      this.buckets.clear();
      this.lastPruneAt = now;
      this.checksSincePrune = 0;
    }
  }

  private maybePruneExpired(now: number): void {
    this.checksSincePrune++;
    if (this.checksSincePrune < 256 && now - this.lastPruneAt < PRUNE_INTERVAL_MS) {
      return;
    }
    this.checksSincePrune = 0;
    this.lastPruneAt = now;
    for (const [key, entry] of this.buckets.entries()) {
      const latest = entry.timestamps[entry.timestamps.length - 1];
      if (latest === undefined || now - latest >= entry.windowMs) {
        this.buckets.delete(key);
      }
    }
  }

  private computeBucketKey(routeGroup: RouteGroup, clientIp: string): string {
    const digest = crypto.createHmac('sha256', this.secret).update(clientIp).digest('hex');
    return `${routeGroup}:${digest}`;
  }

  check(routeGroup: RouteGroup, clientIp: string): RateLimitResult {
    const now = this.nowMs();
    this.maybeRotateSecret(now);
    this.maybePruneExpired(now);

    const rule = this.rules[routeGroup];
    const key = this.computeBucketKey(routeGroup, clientIp);
    const cutoff = now - rule.windowMs;

    const existing = this.buckets.get(key);
    const timestamps = existing ? existing.timestamps.filter((ts) => ts > cutoff) : [];

    if (existing) {
      // Refresh LRU insertion order
      this.buckets.delete(key);
    } else if (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }

    if (timestamps.length >= rule.limit) {
      const resetAtMs = (timestamps[0] ?? now) + rule.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
      this.buckets.set(key, { timestamps, windowMs: rule.windowMs });
      return {
        allowed: false,
        limit: rule.limit,
        remaining: 0,
        resetEpochSeconds: Math.ceil(resetAtMs / 1000),
        retryAfterSeconds,
      };
    }

    timestamps.push(now);
    this.buckets.set(key, { timestamps, windowMs: rule.windowMs });

    const resetAtMs = (timestamps[0] ?? now) + rule.windowMs;
    return {
      allowed: true,
      limit: rule.limit,
      remaining: Math.max(0, rule.limit - timestamps.length),
      resetEpochSeconds: Math.ceil(resetAtMs / 1000),
      retryAfterSeconds: 0,
    };
  }

  checkRequest(routeGroup: RouteGroup, req: RequestLike, trustProxy: boolean): RateLimitResult {
    return this.check(routeGroup, extractClientIp(req, trustProxy));
  }

  getHeaderMap(result: RateLimitResult): Record<string, string> {
    return getHeaderMap(result);
  }

  getBucketCount(): number {
    return this.buckets.size;
  }
}

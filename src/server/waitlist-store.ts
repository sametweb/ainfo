import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';

export const CONSENT_VERSION = '2027-01-01';
export const CONSENT_TEXT =
  'I agree to receive occasional email updates about the ainfo.dev Pro / CI GitHub Action launch. You can unsubscribe anytime.';
export const ALLOWED_USE_CASES = new Set(['ci-pr-checks', 'team-policy', 'badge-alerts', 'other']);

const DOI_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CONFIRMED_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const UNSUB_SUPPRESSION_MS = 30 * 24 * 60 * 60 * 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NEUTRAL_SUCCESS_MSG = 'Check your inbox to confirm your email. We will not add you until you confirm.';

export interface EmailSender {
  sendDoiConfirmation(params: { to: string; confirmUrl: string; unsubscribeUrl: string }): Promise<void>;
}

export interface WaitlistStoreOptions {
  enabled?: boolean;
  gcsBucket?: string;
  localDir?: string;
  emailSender?: EmailSender | null;
  postalAddress?: string;
  publicBaseUrl?: string;
  nowMs?: () => number;
}

export interface WaitlistSubmitInput {
  email?: unknown;
  useCase?: unknown;
  consent?: unknown;
  website?: unknown;
  clientIp?: string;
}

export interface WaitlistSubmitResult {
  status: 200 | 400 | 503;
  message?: string;
  error?: string;
  telemetryStatus?: 'pending_doi' | 'duplicate_suppressed';
}

export type ConfirmTokenOutcome = 'confirmed' | 'expired' | 'invalid';
export type UnsubscribeTokenOutcome = 'unsubscribed' | 'invalid';

interface WaitlistRecord {
  emailNormalized: string;
  emailHash: string;
  status: 'pending_doi' | 'confirmed' | 'unsubscribed';
  doiTokenHash: string;
  unsubscribeTokenHash: string;
  useCase?: string;
  consentVersion: string;
  consentTextSnapshot: string;
  submittedAt: string;
  expiresAt: string;
  confirmedAt?: string;
  unsubscribedAt?: string;
  suppressionExpiresAt?: string;
  saltedIpHashAtConsent: string;
}

interface TokenIndexRecord {
  emailHash: string;
  createdAt: string;
  expiresAt: string;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown };
  return e.code === 'ENOENT' || e.code === 404 || e.code === '404';
}

function isPreconditionFailedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; status?: unknown };
  return e.code === 412 || e.code === '412' || e.status === 412 || e.code === 'EEXIST';
}

export class WaitlistStore {
  private readonly enabledFlag: boolean;
  private readonly gcsBucket?: string;
  private readonly localDir: string;
  private readonly emailSender: EmailSender | null;
  private readonly postalAddress: string;
  private readonly publicBaseUrl: string;
  private readonly nowMs: () => number;
  private readonly ephemeralSalt: Buffer;
  private storageClient: Storage | null = null;

  constructor(options?: WaitlistStoreOptions) {
    this.enabledFlag =
      options?.enabled !== undefined ? Boolean(options.enabled) : process.env.WAITLIST_ENABLED === 'true';
    this.gcsBucket =
      options?.gcsBucket !== undefined
        ? options.gcsBucket || undefined
        : process.env.WAITLIST_GCS_BUCKET || undefined;
    this.localDir = options?.localDir || path.resolve(process.cwd(), 'data', 'waitlist');
    this.emailSender = options?.emailSender ?? null;
    this.postalAddress =
      options?.postalAddress !== undefined ? options.postalAddress : process.env.POSTAL_ADDRESS || '';
    this.publicBaseUrl = (options?.publicBaseUrl || process.env.PUBLIC_BASE_URL || 'https://ainfo.dev').replace(
      /\/+$/,
      '',
    );
    this.nowMs = options?.nowMs ?? (() => Date.now());
    this.ephemeralSalt = crypto.randomBytes(32);
  }

  isEnabled(): boolean {
    return (
      this.enabledFlag === true &&
      Boolean(this.emailSender) &&
      Boolean(this.postalAddress && this.postalAddress.trim().length > 0)
    );
  }

  private getBucket() {
    if (!this.storageClient) {
      this.storageClient = new Storage();
    }
    return this.storageClient.bucket(this.gcsBucket!);
  }

  private async readJson<T>(relPath: string): Promise<T | null> {
    if (this.gcsBucket) {
      try {
        const [buf] = await this.getBucket().file(relPath).download();
        return JSON.parse(buf.toString('utf8')) as T;
      } catch (err) {
        if (isNotFoundError(err)) return null;
        throw err;
      }
    }

    const fullPath = path.join(this.localDir, relPath);
    try {
      const raw = await fs.readFile(fullPath, 'utf8');
      return JSON.parse(raw) as T;
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  private async writeJson(
    relPath: string,
    data: unknown,
    options?: { ifGenerationMatch?: number },
  ): Promise<void> {
    const body = JSON.stringify(data, null, 2);
    if (this.gcsBucket) {
      await this.getBucket().file(relPath).save(body, {
        contentType: 'application/json; charset=utf-8',
        resumable: false,
        ...(options?.ifGenerationMatch !== undefined
          ? { preconditionOpts: { ifGenerationMatch: options.ifGenerationMatch } }
          : {}),
      });
      return;
    }

    const fullPath = path.join(this.localDir, relPath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, body, {
      encoding: 'utf8',
      flag: options?.ifGenerationMatch === 0 ? 'wx' : 'w',
    });
  }

  private async deleteObject(relPath: string): Promise<void> {
    if (this.gcsBucket) {
      try {
        await this.getBucket().file(relPath).delete({ ignoreNotFound: true });
      } catch (err) {
        if (!isNotFoundError(err)) throw err;
      }
      return;
    }

    const fullPath = path.join(this.localDir, relPath);
    try {
      await fs.unlink(fullPath);
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }

  private async listRecordPaths(): Promise<string[]> {
    if (this.gcsBucket) {
      const [files] = await this.getBucket().getFiles({ prefix: 'records/' });
      return files.map((f) => f.name).filter((name) => name.endsWith('.json'));
    }

    const recordsDir = path.join(this.localDir, 'records');
    try {
      const entries = await fs.readdir(recordsDir);
      return entries.filter((name) => name.endsWith('.json')).map((name) => `records/${name}`);
    } catch (err) {
      if (isNotFoundError(err)) return [];
      throw err;
    }
  }

  private recordPath(emailHash: string): string {
    return `records/${emailHash}.json`;
  }

  private doiTokenPath(tokenHash: string): string {
    return `tokens/doi/${tokenHash}.json`;
  }

  private unsubTokenPath(tokenHash: string): string {
    return `tokens/unsub/${tokenHash}.json`;
  }

  async submit(input: WaitlistSubmitInput): Promise<WaitlistSubmitResult> {
    if (!this.isEnabled()) {
      return { status: 503, error: 'Waitlist is not open yet.' };
    }

    // Honeypot check: silent 200 without storing or sending email
    if (typeof input.website === 'string' && input.website.trim().length > 0) {
      return {
        status: 200,
        message: NEUTRAL_SUCCESS_MSG,
        telemetryStatus: 'duplicate_suppressed',
      };
    }

    if (input.consent !== true) {
      return { status: 400, error: 'Explicit opt-in consent is required.' };
    }

    if (typeof input.email !== 'string') {
      return { status: 400, error: 'Please enter a valid email address.' };
    }

    const emailNormalized = input.email.trim().toLowerCase();
    if (emailNormalized.length === 0 || emailNormalized.length > 254 || !EMAIL_REGEX.test(emailNormalized)) {
      return { status: 400, error: 'Please enter a valid email address.' };
    }

    let cleanUseCase: string | undefined;
    if (input.useCase !== undefined && input.useCase !== null && input.useCase !== '') {
      if (typeof input.useCase !== 'string' || !ALLOWED_USE_CASES.has(input.useCase)) {
        return { status: 400, error: 'Invalid use case selection.' };
      }
      cleanUseCase = input.useCase;
    }

    const now = this.nowMs();
    const emailHash = sha256Hex(emailNormalized);
    const recPath = this.recordPath(emailHash);

    let existing: WaitlistRecord | null = null;
    try {
      existing = await this.readJson<WaitlistRecord>(recPath);
    } catch {
      return { status: 503, error: 'Unable to process waitlist signup right now. Please try again later.' };
    }

    if (existing) {
      if (existing.status === 'confirmed') {
        return {
          status: 200,
          message: NEUTRAL_SUCCESS_MSG,
          telemetryStatus: 'duplicate_suppressed',
        };
      }
      if (existing.status === 'pending_doi' && Date.parse(existing.expiresAt) > now) {
        return {
          status: 200,
          message: NEUTRAL_SUCCESS_MSG,
          telemetryStatus: 'duplicate_suppressed',
        };
      }
    }

    const rawDoiToken = crypto.randomBytes(24).toString('base64url');
    const rawUnsubToken = crypto.randomBytes(24).toString('base64url');
    const doiTokenHash = sha256Hex(rawDoiToken);
    const unsubscribeTokenHash = sha256Hex(rawUnsubToken);

    const submittedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + DOI_TTL_MS).toISOString();
    const saltedIpHashAtConsent = crypto
      .createHmac('sha256', this.ephemeralSalt)
      .update(input.clientIp || 'unknown')
      .digest('hex');

    const record: WaitlistRecord = {
      emailNormalized,
      emailHash,
      status: 'pending_doi',
      doiTokenHash,
      unsubscribeTokenHash,
      ...(cleanUseCase ? { useCase: cleanUseCase } : {}),
      consentVersion: CONSENT_VERSION,
      consentTextSnapshot: CONSENT_TEXT,
      submittedAt,
      expiresAt,
      saltedIpHashAtConsent,
    };

    const tokenIdx: TokenIndexRecord = {
      emailHash,
      createdAt: submittedAt,
      expiresAt,
    };

    try {
      await this.writeJson(recPath, record, existing ? undefined : { ifGenerationMatch: 0 });
    } catch (err) {
      if (!existing && isPreconditionFailedError(err)) {
        return {
          status: 200,
          message: NEUTRAL_SUCCESS_MSG,
          telemetryStatus: 'duplicate_suppressed',
        };
      }
      return { status: 503, error: 'Unable to process waitlist signup right now. Please try again later.' };
    }

    try {
      await Promise.all([
        this.writeJson(this.doiTokenPath(doiTokenHash), tokenIdx),
        this.writeJson(this.unsubTokenPath(unsubscribeTokenHash), tokenIdx),
      ]);
    } catch {
      await Promise.allSettled([
        existing ? this.writeJson(recPath, existing) : this.deleteObject(recPath),
        this.deleteObject(this.doiTokenPath(doiTokenHash)),
        this.deleteObject(this.unsubTokenPath(unsubscribeTokenHash)),
      ]);
      return { status: 503, error: 'Unable to process waitlist signup right now. Please try again later.' };
    }

    const confirmUrl = `${this.publicBaseUrl}/waitlist/confirm?token=${encodeURIComponent(rawDoiToken)}`;
    const unsubscribeUrl = `${this.publicBaseUrl}/waitlist/unsubscribe?token=${encodeURIComponent(rawUnsubToken)}`;

    try {
      await this.emailSender!.sendDoiConfirmation({
        to: emailNormalized,
        confirmUrl,
        unsubscribeUrl,
      });
    } catch {
      // Restore prior record (e.g., unsubscribed suppression) or delete newly created record + tokens
      await Promise.allSettled([
        existing ? this.writeJson(recPath, existing) : this.deleteObject(recPath),
        this.deleteObject(this.doiTokenPath(doiTokenHash)),
        this.deleteObject(this.unsubTokenPath(unsubscribeTokenHash)),
      ]);
      return { status: 503, error: 'Unable to process waitlist signup right now. Please try again later.' };
    }

    return {
      status: 200,
      message: NEUTRAL_SUCCESS_MSG,
      telemetryStatus: 'pending_doi',
    };
  }

  async confirmToken(rawToken: string): Promise<ConfirmTokenOutcome> {
    if (typeof rawToken !== 'string' || rawToken.trim().length === 0 || rawToken.length > 256) {
      return 'invalid';
    }

    const tokenHash = sha256Hex(rawToken.trim());
    const idx = await this.readJson<TokenIndexRecord>(this.doiTokenPath(tokenHash));
    if (!idx?.emailHash) {
      return 'invalid';
    }

    const recPath = this.recordPath(idx.emailHash);
    const record = await this.readJson<WaitlistRecord>(recPath);
    if (!record || record.doiTokenHash !== tokenHash) {
      return 'invalid';
    }

    if (record.status === 'confirmed') {
      return 'confirmed';
    }
    if (record.status === 'unsubscribed') {
      return 'invalid';
    }

    const now = this.nowMs();
    const submittedMs = Date.parse(record.submittedAt);
    const expiresMs = Date.parse(record.expiresAt);
    if (
      !Number.isFinite(submittedMs) ||
      !Number.isFinite(expiresMs) ||
      now - submittedMs > DOI_TTL_MS ||
      now > expiresMs
    ) {
      await Promise.allSettled([
        this.deleteObject(recPath),
        this.deleteObject(this.doiTokenPath(record.doiTokenHash)),
        this.deleteObject(this.unsubTokenPath(record.unsubscribeTokenHash)),
      ]);
      return 'expired';
    }

    const updated: WaitlistRecord = {
      ...record,
      status: 'confirmed',
      confirmedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + CONFIRMED_RETENTION_MS).toISOString(),
    };
    await this.writeJson(recPath, updated);
    return 'confirmed';
  }

  async unsubscribeToken(rawToken: string): Promise<UnsubscribeTokenOutcome> {
    if (typeof rawToken !== 'string' || rawToken.trim().length === 0 || rawToken.length > 256) {
      return 'invalid';
    }

    const tokenHash = sha256Hex(rawToken.trim());
    const idx = await this.readJson<TokenIndexRecord>(this.unsubTokenPath(tokenHash));
    if (!idx?.emailHash) {
      return 'invalid';
    }

    const recPath = this.recordPath(idx.emailHash);
    const record = await this.readJson<WaitlistRecord>(recPath);
    if (!record || record.unsubscribeTokenHash !== tokenHash) {
      return 'invalid';
    }

    if (record.status === 'unsubscribed') {
      return 'unsubscribed';
    }

    const now = this.nowMs();
    const updated: WaitlistRecord = {
      ...record,
      status: 'unsubscribed',
      unsubscribedAt: new Date(now).toISOString(),
      suppressionExpiresAt: new Date(now + UNSUB_SUPPRESSION_MS).toISOString(),
    };
    await this.writeJson(recPath, updated);
    return 'unsubscribed';
  }

  async pruneExpired(): Promise<{ deleted: number }> {
    const now = this.nowMs();
    const paths = await this.listRecordPaths();
    let deleted = 0;

    for (const recPath of paths) {
      const record = await this.readJson<WaitlistRecord>(recPath);
      if (!record) continue;

      const submittedMs = Date.parse(record.submittedAt);
      const expiresMs = Date.parse(record.expiresAt);
      const suppressionMs = record.suppressionExpiresAt ? Date.parse(record.suppressionExpiresAt) : NaN;

      const isPendingExpired =
        record.status === 'pending_doi' &&
        (!Number.isFinite(submittedMs) ||
          !Number.isFinite(expiresMs) ||
          now - submittedMs > DOI_TTL_MS ||
          now > expiresMs);

      const isConfirmedExpired =
        record.status === 'confirmed' && (!Number.isFinite(expiresMs) || now > expiresMs);

      const isUnsubscribedExpired =
        record.status === 'unsubscribed' && Number.isFinite(suppressionMs) && now > suppressionMs;

      if (isPendingExpired || isConfirmedExpired || isUnsubscribedExpired) {
        await Promise.allSettled([
          this.deleteObject(recPath),
          this.deleteObject(this.doiTokenPath(record.doiTokenHash)),
          this.deleteObject(this.unsubTokenPath(record.unsubscribeTokenHash)),
        ]);
        deleted++;
      }
    }

    return { deleted };
  }
}

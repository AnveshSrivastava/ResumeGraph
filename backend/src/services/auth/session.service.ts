import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, inArray, lte, or } from 'drizzle-orm';
import { db } from '../../config/db';
import { env } from '../../config/env';
import { sessions, users } from '../../db/schema';
import { uuidParamSchema } from '../../schemas/resume.schema';
import { AppError } from '../../middlewares/errorHandler';

export type DbOrTx = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;

export interface IssuedSession {
  sessionToken: string;
  idHash: string;
  userId: string;
  csrfToken: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface ValidatedSessionContext {
  user: {
    id: string;
    email: string;
    fullName: string;
  };
  session: {
    idHash: string;
    csrfToken: string;
    expiresAt: Date;
    createdAt: Date;
  };
  slid: boolean;
}

export interface SessionLifetimeConfig {
  idleTtlMs: number;
  absoluteTtlMs: number;
  pruneIntervalMs?: number;
  pruneBatchLimit?: number;
}

const DEFAULT_LIFETIME_CONFIG: SessionLifetimeConfig = {
  idleTtlMs: env.SESSION_IDLE_TTL_HOURS * 60 * 60 * 1000,
  absoluteTtlMs: env.SESSION_ABSOLUTE_TTL_DAYS * 24 * 60 * 60 * 1000,
  pruneIntervalMs: 5 * 60 * 1000,
  pruneBatchLimit: 100,
};

export class SessionService {
  private readonly idleTtlMs: number;
  private readonly absoluteTtlMs: number;
  private readonly pruneIntervalMs: number;
  private readonly pruneBatchLimit: number;
  private lastPruneAtMs = 0;

  constructor(
    private readonly database = db,
    config: SessionLifetimeConfig = DEFAULT_LIFETIME_CONFIG
  ) {
    if (config.idleTtlMs <= 0 || config.absoluteTtlMs <= 0 || config.idleTtlMs > config.absoluteTtlMs) {
      throw new Error('Invalid session lifetime configuration');
    }
    this.idleTtlMs = config.idleTtlMs;
    this.absoluteTtlMs = config.absoluteTtlMs;
    this.pruneIntervalMs = Math.max(0, config.pruneIntervalMs ?? 5 * 60 * 1000);
    this.pruneBatchLimit = Math.max(1, Math.min(1000, config.pruneBatchLimit ?? 100));
  }

  generateOpaqueToken(): string {
    return randomBytes(32).toString('base64url');
  }

  generateCsrfToken(): string {
    return randomBytes(32).toString('base64url');
  }

  hashSessionToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  /**
   * Constant-time verification of session-bound CSRF tokens.
   */
  verifyCsrfToken(expectedToken: string, suppliedToken: string | undefined): boolean {
    if (!expectedToken || !suppliedToken) {
      return false;
    }
    const expectedBuf = Buffer.from(expectedToken, 'utf8');
    const suppliedBuf = Buffer.from(suppliedToken, 'utf8');
    if (expectedBuf.length !== suppliedBuf.length) {
      return false;
    }
    return timingSafeEqual(expectedBuf, suppliedBuf);
  }

  /**
   * Persists a new hashed session row (never stores the raw opaque token).
   */
  async createSession(
    userId: string,
    executor: DbOrTx = this.database,
    now: Date = new Date()
  ): Promise<IssuedSession> {
    const parsedUserId = uuidParamSchema.safeParse(userId);
    if (!parsedUserId.success) {
      throw new AppError('Invalid userId UUID format', 400, undefined, 'VALIDATION_ERROR');
    }

    const sessionToken = this.generateOpaqueToken();
    const idHash = this.hashSessionToken(sessionToken);
    const csrfToken = this.generateCsrfToken();
    const absoluteCapMs = now.getTime() + this.absoluteTtlMs;
    const expiresAt = new Date(Math.min(now.getTime() + this.idleTtlMs, absoluteCapMs));

    await executor.insert(sessions).values({
      idHash,
      userId: parsedUserId.data,
      csrfToken,
      expiresAt,
      createdAt: now,
    });

    return {
      sessionToken,
      idHash,
      userId: parsedUserId.data,
      csrfToken,
      expiresAt,
      createdAt: now,
    };
  }

  /**
   * Atomically revokes any prior session presented by the caller and issues a fresh session.
   * Performs throttled, bounded expired-session cleanup without touching active sessions.
   */
  async rotateSession(
    userId: string,
    previousRawToken?: string,
    now: Date = new Date()
  ): Promise<IssuedSession> {
    const issued = await this.database.transaction(async (tx) => {
      if (previousRawToken && previousRawToken.length > 0) {
        const previousHash = this.hashSessionToken(previousRawToken);
        await tx.delete(sessions).where(eq(sessions.idHash, previousHash));
      }
      return this.createSession(userId, tx, now);
    });

    await this.maybePruneExpiredSessions(now);
    return issued;
  }

  /**
   * Opportunistically prunes expired sessions at most once per configured cooldown window.
   * Never runs on per-request `validateSession` checks.
   */
  async maybePruneExpiredSessions(now: Date = new Date()): Promise<number> {
    const nowMs = now.getTime();
    if (nowMs - this.lastPruneAtMs < this.pruneIntervalMs) {
      return 0;
    }
    this.lastPruneAtMs = nowMs;
    try {
      return await this.pruneExpiredSessions(now, this.pruneBatchLimit);
    } catch {
      return 0;
    }
  }

  /**
   * Validates an opaque session token against SHA-256 storage, enforces idle and absolute bounds,
   * and applies conditional sliding expiration that can never resurrect or over-extend expired rows.
   */
  async validateSession(
    rawToken: string | undefined,
    now: Date = new Date()
  ): Promise<ValidatedSessionContext | null> {
    if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16 || rawToken.length > 256) {
      return null;
    }

    const idHash = this.hashSessionToken(rawToken);
    const minCreatedAt = new Date(now.getTime() - this.absoluteTtlMs);

    const [row] = await this.database
      .select({
        idHash: sessions.idHash,
        csrfToken: sessions.csrfToken,
        expiresAt: sessions.expiresAt,
        createdAt: sessions.createdAt,
        userId: users.id,
        email: users.email,
        fullName: users.fullName,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.idHash, idHash))
      .limit(1);

    if (!row) {
      return null;
    }

    const absoluteExpiresAtMs = row.createdAt.getTime() + this.absoluteTtlMs;
    const isIdleExpired = row.expiresAt.getTime() <= now.getTime();
    const isAbsoluteExpired = now.getTime() >= absoluteExpiresAtMs;

    if (isIdleExpired || isAbsoluteExpired) {
      // Remove only expired row; conditional predicate ensures active replacements cannot be touched
      await this.database
        .delete(sessions)
        .where(
          and(
            eq(sessions.idHash, idHash),
            or(lte(sessions.expiresAt, now), lte(sessions.createdAt, minCreatedAt))
          )
        );
      return null;
    }

    let effectiveExpiresAt = row.expiresAt;
    let slid = false;
    const remainingMs = row.expiresAt.getTime() - now.getTime();
    const candidateExpiresAtMs = Math.min(now.getTime() + this.idleTtlMs, absoluteExpiresAtMs);

    if (remainingMs < this.idleTtlMs / 2 && candidateExpiresAtMs > row.expiresAt.getTime()) {
      const nextExpiresAt = new Date(candidateExpiresAtMs);
      const [updated] = await this.database
        .update(sessions)
        .set({ expiresAt: nextExpiresAt })
        .where(
          and(
            eq(sessions.idHash, idHash),
            gt(sessions.expiresAt, now),
            gt(sessions.createdAt, minCreatedAt)
          )
        )
        .returning({ expiresAt: sessions.expiresAt });

      if (!updated) {
        // Session was concurrently revoked or crossed expiration boundary
        return null;
      }

      effectiveExpiresAt = updated.expiresAt;
      slid = true;
    }

    return {
      user: {
        id: row.userId,
        email: row.email,
        fullName: row.fullName,
      },
      session: {
        idHash: row.idHash,
        csrfToken: row.csrfToken,
        expiresAt: effectiveExpiresAt,
        createdAt: row.createdAt,
      },
      slid,
    };
  }

  /**
   * Revokes a single session by opaque token.
   */
  async revokeSession(rawToken: string | undefined): Promise<boolean> {
    if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 16 || rawToken.length > 256) {
      return false;
    }
    const idHash = this.hashSessionToken(rawToken);
    const deleted = await this.database
      .delete(sessions)
      .where(eq(sessions.idHash, idHash))
      .returning({ idHash: sessions.idHash });
    return deleted.length > 0;
  }

  /**
   * Revokes all active sessions for a user across all devices.
   */
  async revokeAllUserSessions(userId: string): Promise<number> {
    const parsedUserId = uuidParamSchema.safeParse(userId);
    if (!parsedUserId.success) {
      throw new AppError('Invalid userId UUID format', 400, undefined, 'VALIDATION_ERROR');
    }
    const deleted = await this.database
      .delete(sessions)
      .where(eq(sessions.userId, parsedUserId.data))
      .returning({ idHash: sessions.idHash });
    return deleted.length;
  }

  /**
   * Removes expired sessions in bounded batches (both idle and absolute lifetime) using indexes.
   * Conditional predicate guarantees active sessions can never be removed.
   */
  async pruneExpiredSessions(
    now: Date = new Date(),
    limit: number = this.pruneBatchLimit
  ): Promise<number> {
    const minCreatedAt = new Date(now.getTime() - this.absoluteTtlMs);
    const boundedLimit = Math.max(1, Math.min(1000, Math.floor(limit)));

    const expiredRows = await this.database
      .select({ idHash: sessions.idHash })
      .from(sessions)
      .where(or(lte(sessions.expiresAt, now), lte(sessions.createdAt, minCreatedAt)))
      .limit(boundedLimit);

    if (expiredRows.length === 0) {
      return 0;
    }

    const deleted = await this.database
      .delete(sessions)
      .where(
        and(
          inArray(
            sessions.idHash,
            expiredRows.map((row) => row.idHash)
          ),
          or(lte(sessions.expiresAt, now), lte(sessions.createdAt, minCreatedAt))
        )
      )
      .returning({ idHash: sessions.idHash });
    return deleted.length;
  }
}

export const sessionService = new SessionService();

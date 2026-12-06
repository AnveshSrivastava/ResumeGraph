import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createTestDb, cleanTestDatabase } from '../../test/dbHelper';
import { sessions, users } from '../../db/schema';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { SessionService } from './session.service';

const { pool, db } = createTestDb();

describe('Phase 2 Authentication Core & Session PostgreSQL Integration Tests', () => {
  const passwords = new PasswordService();

  beforeAll(async () => {
    await pool.query('SELECT 1');
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await cleanTestDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('verifies migration 0003 case-insensitive email unique index and preserves all 0002 composite FKs', async () => {
    const fkResult = await pool.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conname LIKE '%same_resume%'
      ORDER BY conname;
    `);
    const fkNames = fkResult.rows.map((r) => r.conname);
    expect(fkNames).toEqual(
      expect.arrayContaining([
        'branches_same_resume_head_commit_fk',
        'commit_parents_same_resume_commit_fk',
        'commit_parents_same_resume_parent_fk',
        'commits_same_resume_branch_fk',
        'resumes_same_resume_default_branch_fk',
      ])
    );

    await db.insert(users).values({
      email: 'MixedCase@Example.COM',
      fullName: 'First User',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$placeholder$placeholder',
    });

    await expect(
      db.insert(users).values({
        email: 'mixedcase@example.com',
        fullName: 'Duplicate User',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$placeholder$placeholder',
      })
    ).rejects.toThrow();
  });

  it('registers user and hashed session transactionally, and rolls back user if session creation fails', async () => {
    const sessionSvc = new SessionService(db);
    const authSvc = new AuthService(db, passwords, sessionSvc);

    const registered = await authSvc.register({
      email: '  Alice@Example.COM ',
      fullName: 'Alice Engineer',
      password: '  Super-Secret_Pass!12  ',
    });

    expect(registered.user.email).toBe('alice@example.com');
    expect(registered.sessionToken.length).toBeGreaterThanOrEqual(40);
    expect(registered.csrfToken.length).toBeGreaterThanOrEqual(40);

    // Stored session must contain ONLY SHA-256 hash, never raw token
    const expectedHash = createHash('sha256').update(registered.sessionToken, 'utf8').digest('hex');
    const [storedSession] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.idHash, expectedHash));
    expect(storedSession).toBeDefined();
    expect(storedSession.idHash).not.toBe(registered.sessionToken);
    expect(storedSession.userId).toBe(registered.user.id);

    // Simulate failure during session creation -> user insert must roll back
    const failingSessionSvc = new SessionService(db);
    vi.spyOn(failingSessionSvc, 'createSession').mockRejectedValueOnce(
      new Error('Simulated session DB failure')
    );
    const failingAuthSvc = new AuthService(db, passwords, failingSessionSvc);

    await expect(
      failingAuthSvc.register({
        email: 'bob@example.com',
        fullName: 'Bob Rollback',
        password: 'Valid-Password-1234',
      })
    ).rejects.toThrow('Simulated session DB failure');

    const bobRows = await db.select().from(users).where(eq(users.email, 'bob@example.com'));
    expect(bobRows).toHaveLength(0);
  });

  it('maps email unique constraints (users_email_lower_uidx and users_email_unique) to 409 EMAIL_ALREADY_EXISTS and propagates unrelated 23505 violations', async () => {
    const sessionSvc = new SessionService(db);
    const authSvc = new AuthService(db, passwords, sessionSvc);

    const first = await authSvc.register({
      email: 'alice@example.com',
      fullName: 'Alice One',
      password: 'Valid-Password-1234',
    });

    // 1. Real PostgreSQL duplicate normalized email (users_email_lower_uidx) -> 409 EMAIL_ALREADY_EXISTS
    await expect(
      authSvc.register({
        email: 'ALICE@example.com',
        fullName: 'Alice Two',
        password: 'Another-Valid-Password-1234',
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_ALREADY_EXISTS',
    });

    // 2. users_email_unique violation (both direct PG shape and Drizzle-wrapped shape) -> 409 EMAIL_ALREADY_EXISTS
    const wrappedSessionSvc = new SessionService(db);
    vi.spyOn(wrappedSessionSvc, 'createSession')
      .mockRejectedValueOnce(
        Object.assign(new Error('duplicate key value'), {
          code: '23505',
          constraint: 'users_email_unique',
        })
      )
      .mockRejectedValueOnce(
        Object.assign(new Error('Drizzle query failed'), {
          cause: Object.assign(new Error('duplicate key value'), {
            code: '23505',
            constraint: 'users_email_unique',
          }),
        })
      );
    const emailUniqueAuthSvc = new AuthService(db, passwords, wrappedSessionSvc);

    await expect(
      emailUniqueAuthSvc.register({
        email: 'alice-unique-direct@example.com',
        fullName: 'Alice Direct',
        password: 'Valid-Password-1234',
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_ALREADY_EXISTS',
    });

    await expect(
      emailUniqueAuthSvc.register({
        email: 'alice-unique@example.com',
        fullName: 'Alice Unique',
        password: 'Valid-Password-1234',
      })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_ALREADY_EXISTS',
    });

    // 3. Unrelated real PostgreSQL 23505 violation (sessions_pkey) MUST propagate without 409 EMAIL_ALREADY_EXISTS
    const collidingSessionSvc = new SessionService(db);
    vi.spyOn(collidingSessionSvc, 'generateOpaqueToken').mockReturnValueOnce(first.sessionToken);
    const collidingAuthSvc = new AuthService(db, passwords, collidingSessionSvc);

    let propagatedError: unknown;
    try {
      await collidingAuthSvc.register({
        email: 'dave@example.com',
        fullName: 'Dave Collision',
        password: 'Valid-Password-1234',
      });
    } catch (err) {
      propagatedError = err;
    }

    expect(propagatedError).toBeDefined();
    expect((propagatedError as { code?: string }).code).not.toBe('EMAIL_ALREADY_EXISTS');
    expect((propagatedError as { statusCode?: number }).statusCode).not.toBe(409);
    const errRec = propagatedError as {
      code?: string;
      constraint?: string;
      cause?: { code?: string; constraint?: string };
    };
    const pgCode = errRec.code ?? errRec.cause?.code;
    const pgConstraint = errRec.constraint ?? errRec.cause?.constraint;
    expect(pgCode).toBe('23505');
    expect(pgConstraint).toBe('sessions_pkey');

    // Confirm user insert rolled back completely on unrelated 23505 failure
    const daveRows = await db.select().from(users).where(eq(users.email, 'dave@example.com'));
    expect(daveRows).toHaveLength(0);
  });

  it('authenticates normalized emails without trimming passwords, equalizes misses with dummy verify, and rotates sessions on login', async () => {
    const sessionSvc = new SessionService(db);
    const authSvc = new AuthService(db, passwords, sessionSvc);

    const reg = await authSvc.register({
      email: 'carol@example.com',
      fullName: 'Carol Security',
      password: '  Space-Preserved-Secret-99  ',
    });

    // Missing trailing/leading spaces must fail
    await expect(
      authSvc.login({
        email: 'carol@example.com',
        password: 'Space-Preserved-Secret-99',
      })
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });

    // Unknown email produces identical generic error and triggers verifyDummy once
    const dummySpy = vi.spyOn(passwords, 'verifyDummy');
    await expect(
      authSvc.login({
        email: 'unknown@example.com',
        password: 'Some-Password-Attempt',
      })
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    expect(dummySpy).toHaveBeenCalledTimes(1);

    // Login with existing session token rotates out the old session
    const loggedIn = await authSvc.login(
      {
        email: 'CAROL@EXAMPLE.COM',
        password: '  Space-Preserved-Secret-99  ',
      },
      reg.sessionToken
    );

    expect(loggedIn.sessionToken).not.toBe(reg.sessionToken);
    expect(await sessionSvc.validateSession(reg.sessionToken)).toBeNull();

    // Fresh SessionService instance (simulating server restart) still validates persisted session
    const restartedSessionSvc = new SessionService(db);
    const validated = await restartedSessionSvc.validateSession(loggedIn.sessionToken);
    expect(validated?.user.id).toBe(reg.user.id);
    expect(validated?.session.csrfToken).toBe(loggedIn.csrfToken);
  });

  it('enforces conditional sliding expiration capped at absolute TTL and never resurrects expired or revoked sessions', async () => {
    // 10s idle TTL, 25s absolute TTL
    const shortSessions = new SessionService(db, {
      idleTtlMs: 10_000,
      absoluteTtlMs: 25_000,
    });
    const authSvc = new AuthService(db, passwords, shortSessions);

    const t0 = new Date('2026-01-01T00:00:00.000Z');
    const [user] = await db
      .insert(users)
      .values({
        email: 'ttl@example.com',
        fullName: 'TTL User',
        passwordHash: await passwords.hashPassword('Valid-Password-1234'),
      })
      .returning();

    const issued = await shortSessions.createSession(user.id, db, t0);
    expect(issued.expiresAt.getTime()).toBe(t0.getTime() + 10_000);

    // At t0 + 6s (< 5s remaining = < idle/2), conditional sliding extends expiresAt to t0 + 16s
    const t6 = new Date(t0.getTime() + 6_000);
    const afterSlide1 = await shortSessions.validateSession(issued.sessionToken, t6);
    expect(afterSlide1).not.toBeNull();
    expect(afterSlide1!.session.expiresAt.getTime()).toBe(t0.getTime() + 16_000);

    // At t0 + 12s (4s remaining < 5s), conditional sliding extends expiresAt to t0 + 22s
    const t12 = new Date(t0.getTime() + 12_000);
    const afterSlide2 = await shortSessions.validateSession(issued.sessionToken, t12);
    expect(afterSlide2).not.toBeNull();
    expect(afterSlide2!.session.expiresAt.getTime()).toBe(t0.getTime() + 22_000);

    // At t0 + 18s (4s remaining < 5s), idle window wants t0 + 28s, MUST be capped at absolute TTL t0 + 25s
    const t18 = new Date(t0.getTime() + 18_000);
    const afterSlide3 = await shortSessions.validateSession(issued.sessionToken, t18);
    expect(afterSlide3).not.toBeNull();
    expect(afterSlide3!.session.expiresAt.getTime()).toBe(t0.getTime() + 25_000);

    // At t0 + 25s (absolute expiry reached), session is rejected and purged
    const t25 = new Date(t0.getTime() + 25_000);
    expect(await shortSessions.validateSession(issued.sessionToken, t25)).toBeNull();
    expect(await db.select().from(sessions)).toHaveLength(0);

    // Idle expiry test without sliding extension
    const issued2 = await shortSessions.createSession(user.id, db, t0);
    const t11 = new Date(t0.getTime() + 11_000);
    expect(await shortSessions.validateSession(issued2.sessionToken, t11)).toBeNull();
    // Subsequent call earlier cannot resurrect deleted expired session
    expect(await shortSessions.validateSession(issued2.sessionToken, t0)).toBeNull();

    // Also test AuthService + logout/revokeAll across multiple device sessions
    const s1 = await authSvc.register({
      email: 'multi@example.com',
      fullName: 'Multi Device',
      password: 'Valid-Password-1234',
    });
    const s2 = await shortSessions.createSession(s1.user.id);

    expect(await shortSessions.revokeSession(s1.sessionToken)).toBe(true);
    expect(await shortSessions.validateSession(s1.sessionToken)).toBeNull();
    expect(await shortSessions.validateSession(s2.sessionToken)).not.toBeNull();

    const s3 = await shortSessions.createSession(s1.user.id);
    const revokedCount = await shortSessions.revokeAllUserSessions(s1.user.id);
    expect(revokedCount).toBe(2);
    expect(await shortSessions.validateSession(s2.sessionToken)).toBeNull();
    expect(await shortSessions.validateSession(s3.sessionToken)).toBeNull();
  });

  it('validates CSRF tokens in constant time and safely rejects concurrent use after revocation', async () => {
    const sessionSvc = new SessionService(db);
    const authSvc = new AuthService(db, passwords, sessionSvc);

    const reg = await authSvc.register({
      email: 'csrf@example.com',
      fullName: 'CSRF User',
      password: 'Valid-Password-1234',
    });

    expect(sessionSvc.verifyCsrfToken(reg.csrfToken, reg.csrfToken)).toBe(true);
    expect(sessionSvc.verifyCsrfToken(reg.csrfToken, 'wrong-token')).toBe(false);
    expect(sessionSvc.verifyCsrfToken(reg.csrfToken, undefined)).toBe(false);

    // Concurrent validation succeeds before revocation
    const concurrentValid = await Promise.all([
      sessionSvc.validateSession(reg.sessionToken),
      sessionSvc.validateSession(reg.sessionToken),
      sessionSvc.validateSession(reg.sessionToken),
    ]);
    expect(concurrentValid.every((v) => v?.user.id === reg.user.id)).toBe(true);

    // Revoke and confirm subsequent parallel checks all return null
    await sessionSvc.revokeSession(reg.sessionToken);
    const concurrentRevoked = await Promise.all([
      sessionSvc.validateSession(reg.sessionToken),
      sessionSvc.validateSession(reg.sessionToken),
    ]);
    expect(concurrentRevoked).toEqual([null, null]);
  });
});

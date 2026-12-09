import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { sessions, users, resumes } from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';

const { pool, db } = createTestDb();

function extractCookieValue(setCookieHeaders: string[] | string | undefined, name: string): string {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const prefix = `${name}=`;
  const match = list.find((c) => c.startsWith(prefix));
  if (!match) throw new Error(`Cookie "${name}" not found in Set-Cookie headers`);
  return match.split(';')[0];
}

function findRawSetCookie(setCookieHeaders: string[] | string | undefined, name: string): string {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  const match = list.find((c) => c.startsWith(`${name}=`));
  if (!match) throw new Error(`Cookie "${name}" not found in Set-Cookie headers`);
  return match;
}

describe('Phase 2 Auth HTTP, CSRF, Rate-Limit & User Isolation Integration Tests', () => {
  const testEnv = parseEnv({
    NODE_ENV: 'test',
    CORS_ORIGIN: 'http://localhost:5173,http://localhost:3000',
  });
  const passwords = new PasswordService();
  const sessionSvc = new SessionService(db);
  const authSvc = new AuthService(db, passwords, sessionSvc);
  const resumeSvc = new ResumeService(db);

  function buildTestApp(
    customEnv = testEnv,
    rateLimitOptions: { windowMs?: number; loginMax?: number; registerMax?: number } = {}
  ) {
    return createApp(customEnv, {
      authService: authSvc,
      sessionService: sessionSvc,
      resumeService: resumeSvc,
      rateLimitOptions,
    });
  }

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

  it('registers account with HttpOnly/SameSite=Lax cookie, hides passwordHash, and persists session across app restart', async () => {
    const app1 = buildTestApp();

    const regRes = await request(app1)
      .post('/api/auth/register')
      .set('Origin', 'http://localhost:5173')
      .send({
        email: '  Alice.Http@Example.COM ',
        fullName: 'Alice Http',
        password: 'Strong-Password-2026!',
      });

    expect(regRes.status).toBe(201);
    expect(regRes.body.success).toBe(true);
    expect(regRes.body.data.user.email).toBe('alice.http@example.com');
    expect(regRes.body.data.user.passwordHash).toBeUndefined();
    expect(regRes.body.data.csrfToken).toBeTypeOf('string');

    const rawSetCookie = findRawSetCookie(regRes.headers['set-cookie'], testEnv.COOKIE_NAME);
    expect(rawSetCookie).toContain('HttpOnly');
    expect(rawSetCookie).toContain('SameSite=Lax');
    expect(rawSetCookie).toContain('Path=/');
    expect(rawSetCookie).not.toContain('Secure');

    const cookiePair = extractCookieValue(regRes.headers['set-cookie'], testEnv.COOKIE_NAME);

    // Simulate server restart with a brand new Express app instance
    const app2 = buildTestApp();
    const meRes = await request(app2).get('/api/auth/me').set('Cookie', cookiePair);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.id).toBe(regRes.body.data.user.id);
    expect(meRes.body.data.csrfToken).toBe(regRes.body.data.csrfToken);

    // Production config emits Secure flag on Set-Cookie
    const prodEnv = parseEnv({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://app.resumeflow.io',
    });
    const prodApp = buildTestApp(prodEnv);
    const prodLoginRes = await request(prodApp)
      .post('/api/auth/login')
      .set('Origin', 'https://app.resumeflow.io')
      .send({
        email: 'alice.http@example.com',
        password: 'Strong-Password-2026!',
      });
    expect(prodLoginRes.status).toBe(200);
    const prodCookie = findRawSetCookie(prodLoginRes.headers['set-cookie'], prodEnv.COOKIE_NAME);
    expect(prodCookie).toContain('HttpOnly');
    expect(prodCookie).toContain('SameSite=Lax');
    expect(prodCookie).toContain('Secure');
  });

  it('rotates session on login, keeps generic failure responses, and clears cookies on invalid/expired sessions and logout/logout-all', async () => {
    const app = buildTestApp();

    const reg = await request(app).post('/api/auth/register').send({
      email: 'bob@example.com',
      fullName: 'Bob Sessions',
      password: 'Bob-Strong-Password-12',
    });
    const initialCookie = extractCookieValue(reg.headers['set-cookie'], testEnv.COOKIE_NAME);
    const initialCsrf = reg.body.data.csrfToken;

    // Wrong password & unknown email return identical generic 401
    const badPass = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'Wrong-Password-Attempt',
    });
    const badUser = await request(app).post('/api/auth/login').send({
      email: 'missing@example.com',
      password: 'Wrong-Password-Attempt',
    });
    expect(badPass.status).toBe(401);
    expect(badUser.status).toBe(401);
    expect(badPass.body).toEqual(badUser.body);

    // Login presenting existing session cookie rotates out the initial session
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Cookie', initialCookie)
      .send({
        email: 'BOB@example.com',
        password: 'Bob-Strong-Password-12',
      });
    expect(loginRes.status).toBe(200);
    const device1Cookie = extractCookieValue(loginRes.headers['set-cookie'], testEnv.COOKIE_NAME);
    const device1Csrf = loginRes.body.data.csrfToken;
    expect(device1Cookie).not.toBe(initialCookie);
    expect(device1Csrf).not.toBe(initialCsrf);

    // Rotated initial cookie is rejected with 401 and cleared
    const staleMe = await request(app).get('/api/auth/me').set('Cookie', initialCookie);
    expect(staleMe.status).toBe(401);
    expect(findRawSetCookie(staleMe.headers['set-cookie'], testEnv.COOKIE_NAME)).toContain(
      'Expires=Thu, 01 Jan 1970'
    );

    // Second device logs in independently
    const login2Res = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'Bob-Strong-Password-12',
    });
    const device2Cookie = extractCookieValue(login2Res.headers['set-cookie'], testEnv.COOKIE_NAME);
    const device2Csrf = login2Res.body.data.csrfToken;

    // Logout on device 1 clears cookie and revokes only device 1
    const logout1 = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', device1Cookie)
      .set(testEnv.CSRF_HEADER_NAME, device1Csrf);
    expect(logout1.status).toBe(200);
    expect(findRawSetCookie(logout1.headers['set-cookie'], testEnv.COOKIE_NAME)).toContain(
      'Expires=Thu, 01 Jan 1970'
    );
    expect((await request(app).get('/api/auth/me').set('Cookie', device1Cookie)).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Cookie', device2Cookie)).status).toBe(200);

    // Force-expire remaining DB session -> rejected & cleaned up
    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(sessions.userId, reg.body.data.user.id));
    expect((await request(app).get('/api/auth/me').set('Cookie', device2Cookie)).status).toBe(401);

    // Multi-device logout-all revokes all sessions
    const dA = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: 'Bob-Strong-Password-12' });
    const dB = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: 'Bob-Strong-Password-12' });
    const cookieA = extractCookieValue(dA.headers['set-cookie'], testEnv.COOKIE_NAME);
    const cookieB = extractCookieValue(dB.headers['set-cookie'], testEnv.COOKIE_NAME);

    const logoutAll = await request(app)
      .post('/api/auth/logout-all')
      .set('Cookie', cookieA)
      .set(testEnv.CSRF_HEADER_NAME, dA.body.data.csrfToken);
    expect(logoutAll.status).toBe(200);
    expect(logoutAll.body.data.revokedCount).toBe(2);
    expect((await request(app).get('/api/auth/me').set('Cookie', cookieA)).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Cookie', cookieB)).status).toBe(401);

    // Completely invalid token rejected cleanly
    expect((await request(app).get('/api/auth/me').set('Cookie', `${testEnv.COOKIE_NAME}=invalid`)).status).toBe(401);
    void device2Csrf;
  });

  it('enforces CSRF tokens even with absent Origin/Referer and rejects disallowed Origin/Referer headers', async () => {
    const app = buildTestApp();

    // Disallowed Origin on login/register is rejected with 403 independently of CORS
    const evilReg = await request(app)
      .post('/api/auth/register')
      .set('Origin', 'https://evil.example')
      .send({
        email: 'evil@example.com',
        fullName: 'Evil Origin',
        password: 'Valid-Password-1234',
      });
    expect(evilReg.status).toBe(403);
    expect(evilReg.body.error.code).toBe('ORIGIN_FORBIDDEN');

    const reg = await request(app).post('/api/auth/register').send({
      email: 'csrf-http@example.com',
      fullName: 'CSRF Tester',
      password: 'Valid-Password-1234',
    });
    const cookie = extractCookieValue(reg.headers['set-cookie'], testEnv.COOKIE_NAME);
    const csrfToken = reg.body.data.csrfToken;

    // Missing CSRF token on unsafe request (even with NO Origin/Referer) -> 403 CSRF_INVALID
    const missingCsrf = await request(app)
      .post('/api/resumes')
      .set('Cookie', cookie)
      .send({ title: 'No CSRF', data: { personalInfo: { fullName: 'CSRF Tester' } } });
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe('CSRF_INVALID');

    // Wrong CSRF token on logout -> 403 CSRF_INVALID
    const wrongCsrf = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set(testEnv.CSRF_HEADER_NAME, 'wrong-csrf-token');
    expect(wrongCsrf.status).toBe(403);
    expect(wrongCsrf.body.error.code).toBe('CSRF_INVALID');

    // Disallowed Origin even WITH valid CSRF token -> 403 ORIGIN_FORBIDDEN
    const evilOriginPost = await request(app)
      .post('/api/resumes')
      .set('Cookie', cookie)
      .set(testEnv.CSRF_HEADER_NAME, csrfToken)
      .set('Origin', 'https://attacker.site')
      .send({ title: 'Evil Origin', data: { personalInfo: { fullName: 'CSRF Tester' } } });
    expect(evilOriginPost.status).toBe(403);
    expect(evilOriginPost.body.error.code).toBe('ORIGIN_FORBIDDEN');

    // Disallowed Referer when Origin absent -> 403 ORIGIN_FORBIDDEN
    const evilRefererPost = await request(app)
      .post('/api/resumes')
      .set('Cookie', cookie)
      .set(testEnv.CSRF_HEADER_NAME, csrfToken)
      .set('Referer', 'https://attacker.site/form.html')
      .send({ title: 'Evil Referer', data: { personalInfo: { fullName: 'CSRF Tester' } } });
    expect(evilRefererPost.status).toBe(403);
    expect(evilRefererPost.body.error.code).toBe('ORIGIN_FORBIDDEN');

    // Allowed Origin + valid CSRF token -> succeeds (201)
    const okPost = await request(app)
      .post('/api/resumes')
      .set('Cookie', cookie)
      .set(testEnv.CSRF_HEADER_NAME, csrfToken)
      .set('Origin', 'http://localhost:5173')
      .send({ title: 'Valid Resume', data: { personalInfo: { fullName: 'CSRF Tester' } } });
    expect(okPost.status).toBe(201);
  });

  it('delivers session-bound CSRF token via GET /api/auth/me without exposing session identifiers and enforces it on unsafe requests', async () => {
    const app = buildTestApp();

    // Register, then log in so a fresh session cookie is issued
    await request(app).post('/api/auth/register').send({
      email: 'me-csrf@example.com',
      fullName: 'Me CSRF',
      password: 'Valid-Password-1234',
    });

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'me-csrf@example.com',
      password: 'Valid-Password-1234',
    });
    expect(loginRes.status).toBe(200);
    const cookiePair = extractCookieValue(loginRes.headers['set-cookie'], testEnv.COOKIE_NAME);
    const rawSessionToken = cookiePair.slice(`${testEnv.COOKIE_NAME}=`.length);

    // Browser reload simulation: fetch CSRF token from GET /api/auth/me using only HttpOnly session cookie
    const meRes = await request(app).get('/api/auth/me').set('Cookie', cookiePair);
    expect(meRes.status).toBe(200);
    const returnedCsrfToken = meRes.body.data.csrfToken;
    expect(returnedCsrfToken).toBe(loginRes.body.data.csrfToken);
    expect(typeof returnedCsrfToken).toBe('string');

    // Never expose raw session token, idHash, or passwordHash in JSON response, and do not wrap CSRF in an HttpOnly cookie
    const meBodySerialized = JSON.stringify(meRes.body);
    expect(meRes.body.data.sessionToken).toBeUndefined();
    expect(meRes.body.data.idHash).toBeUndefined();
    expect(meRes.body.data.session).toBeUndefined();
    expect(meRes.body.data.user.passwordHash).toBeUndefined();
    expect(meBodySerialized).not.toContain(rawSessionToken);
    expect(meRes.headers['set-cookie']).toBeUndefined();

    // Incorrect token rejected on unsafe request
    const badUnsafeRes = await request(app)
      .post('/api/resumes')
      .set('Cookie', cookiePair)
      .set(testEnv.CSRF_HEADER_NAME, `${returnedCsrfToken}-wrong`)
      .send({ title: 'Bad CSRF', data: { personalInfo: { fullName: 'Me CSRF' } } });
    expect(badUnsafeRes.status).toBe(403);
    expect(badUnsafeRes.body.error.code).toBe('CSRF_INVALID');

    // Token obtained from GET /api/auth/me is accepted on authenticated unsafe request
    const okUnsafeRes = await request(app)
      .post('/api/resumes')
      .set('Cookie', cookiePair)
      .set(testEnv.CSRF_HEADER_NAME, returnedCsrfToken)
      .send({ title: 'Resume via /auth/me CSRF', data: { personalInfo: { fullName: 'Me CSRF' } } });
    expect(okUnsafeRes.status).toBe(201);
  });

  it('rate limits login and register without allowing spoofed X-Forwarded-For headers to bypass IP buckets', async () => {
    const app = buildTestApp(testEnv, { loginMax: 3, registerMax: 2, windowMs: 60_000 });

    // Login limit = 3; attacker rotates X-Forwarded-For each attempt -> 4th attempt MUST be 429
    for (let i = 1; i <= 3; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `198.51.100.${i}`)
        .send({ email: 'nobody@example.com', password: 'Wrong-Password-123' });
      expect(res.status).toBe(401);
    }

    const blockedLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.200')
      .send({ email: 'nobody@example.com', password: 'Wrong-Password-123' });
    expect(blockedLogin.status).toBe(429);
    expect(blockedLogin.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

    // Register limit = 2; spoofed X-Forwarded-For cannot bypass IP bucket
    for (let i = 1; i <= 2; i++) {
      const res = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', `192.0.2.${i}`)
        .send({
          email: `rate${i}@example.com`,
          fullName: 'Rate User',
          password: 'Valid-Password-1234',
        });
      expect(res.status).toBe(201);
    }

    const blockedReg = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', '192.0.2.99')
      .send({
        email: 'rate3@example.com',
        fullName: 'Rate User 3',
        password: 'Valid-Password-1234',
      });
    expect(blockedReg.status).toBe(429);
    expect(blockedReg.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('enforces end-to-end user isolation across protected resume endpoints using real PostgreSQL', async () => {
    const app = buildTestApp();

    // Unauthenticated callers rejected on every /api/resumes/* endpoint (even with spoofed x-user-id)
    const fakeId = '11111111-1111-4111-8111-111111111111';
    expect((await request(app).get('/api/resumes').set('x-user-id', fakeId)).status).toBe(401);
    expect((await request(app).post('/api/resumes/upload').set('x-user-id', fakeId)).status).toBe(401);
    expect((await request(app).post('/api/resumes/structure').set('x-user-id', fakeId)).status).toBe(401);
    expect((await request(app).post('/api/resumes/ingest').set('x-user-id', fakeId)).status).toBe(401);

    // Register Alice and Bob
    const aliceReg = await request(app).post('/api/auth/register').send({
      email: 'alice-owner@example.com',
      fullName: 'Alice Owner',
      password: 'Alice-Password-2026!',
    });
    const aliceCookie = extractCookieValue(aliceReg.headers['set-cookie'], testEnv.COOKIE_NAME);
    const aliceCsrf = aliceReg.body.data.csrfToken;

    const bobReg = await request(app).post('/api/auth/register').send({
      email: 'bob-other@example.com',
      fullName: 'Bob Other',
      password: 'Bob-Password-2026!!',
    });
    const bobCookie = extractCookieValue(bobReg.headers['set-cookie'], testEnv.COOKIE_NAME);
    const bobCsrf = bobReg.body.data.csrfToken;

    // Alice creates a resume stored in PostgreSQL
    const aliceCreate = await request(app)
      .post('/api/resumes')
      .set('Cookie', aliceCookie)
      .set(testEnv.CSRF_HEADER_NAME, aliceCsrf)
      .send({
        title: 'Alice Private Resume',
        data: { personalInfo: { fullName: 'Alice Owner' } },
      });
    expect(aliceCreate.status).toBe(201);
    const aliceResumeId = aliceCreate.body.data.resume.id;

    // Bob cannot list, read, or delete Alice's resume
    const bobList = await request(app).get('/api/resumes').set('Cookie', bobCookie);
    expect(bobList.status).toBe(200);
    expect(bobList.body.data).toEqual([]);

    const bobGet = await request(app)
      .get(`/api/resumes/${aliceResumeId}`)
      .set('Cookie', bobCookie);
    expect(bobGet.status).toBe(404);

    const bobDel = await request(app)
      .delete(`/api/resumes/${aliceResumeId}`)
      .set('Cookie', bobCookie)
      .set(testEnv.CSRF_HEADER_NAME, bobCsrf);
    expect(bobDel.status).toBe(404);

    // Alice's resume is still untouched in PostgreSQL
    const [dbRow] = await db.select().from(resumes).where(eq(resumes.id, aliceResumeId));
    expect(dbRow.deletedAt).toBeNull();
    expect(dbRow.userId).toBe(aliceReg.body.data.user.id);

    // Alice reads and soft-deletes her own resume
    expect(
      (await request(app).get(`/api/resumes/${aliceResumeId}`).set('Cookie', aliceCookie)).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .delete(`/api/resumes/${aliceResumeId}`)
          .set('Cookie', aliceCookie)
          .set(testEnv.CSRF_HEADER_NAME, aliceCsrf)
      ).status
    ).toBe(200);

    expect(
      (await request(app).get(`/api/resumes/${aliceResumeId}`).set('Cookie', aliceCookie)).status
    ).toBe(404);

    // Clean check of users table
    expect(await db.select().from(users)).toHaveLength(2);
  });
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import {
  applicationCreationIdempotency,
  branches,
  jdAnalyses,
  jobApplications,
  resumes,
  sessions,
} from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { JdAnalysisService } from '../services/jdAnalysis.service';
import { ApplicationService } from '../services/application.service';
import { AnalyticsService } from '../services/analytics.service';

const { pool, db } = createTestDb();

function extractSessionCookie(setCookies: string[] | undefined, cookieName: string): string {
  const line = (setCookies ?? []).find((c) => c.startsWith(`${cookieName}=`));
  if (!line) throw new Error(`Missing ${cookieName} cookie`);
  return line.split(';')[0];
}

describe('Phase 10 Release Readiness Regressions & Database Invariants (Real PostgreSQL)', () => {
  let server: http.Server;
  let baseUrl = '';

  const testEnv = parseEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5432/resumegraph_test',
    CORS_ORIGIN: 'http://localhost:5173',
    AI_RATE_LIMIT_MAX: '200',
  });

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db, {
    idleTtlMs: testEnv.SESSION_IDLE_TTL_HOURS * 60 * 60 * 1000,
    absoluteTtlMs: testEnv.SESSION_ABSOLUTE_TTL_DAYS * 24 * 60 * 60 * 1000,
    pruneIntervalMs: 0,
    pruneBatchLimit: 100,
  });
  const authService = new AuthService(db, passwordService, sessionService);
  const resumeService = new ResumeService(db);
  const jdAnalysisService = new JdAnalysisService(db);
  const applicationService = new ApplicationService(db);
  const analyticsService = new AnalyticsService(db);

  beforeAll(async () => {
    const app = createApp(testEnv, {
      authService,
      sessionService,
      resumeService,
      jdAnalysisService,
      applicationService,
      analyticsService,
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  beforeEach(async () => {
    await cleanTestDatabase(pool);
  });

  async function registerUser(email: string, fullName: string) {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({
        email,
        fullName,
        password: 'Phase10-Strong-Password!',
      }),
    });
    const body = (await res.json()) as {
      data: { user: { id: string }; csrfToken: string };
    };
    const cookie = extractSessionCookie(res.headers.getSetCookie(), testEnv.COOKIE_NAME);
    return { userId: body.data.user.id, csrf: body.data.csrfToken, cookie };
  }

  function authHeaders(session: { cookie: string; csrf: string }, extra: Record<string, string> = {}) {
    return {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:5173',
      Cookie: session.cookie,
      [testEnv.CSRF_HEADER_NAME]: session.csrf,
      ...extra,
    };
  }

  it('prevents old idempotency keys from recreating soft-deleted resumes or deleted applications (tombstone enforcement)', async () => {
    const alice = await registerUser('alice-idem@example.com', 'Alice Idempotency');
    const resumeIdemKey = 'phase10-resume-key-001';

    const createPayload = {
      title: 'Alice Master Resume',
      data: {
        personalInfo: { fullName: 'Alice Idempotency', headline: 'Staff Engineer' },
        summary: 'Systems engineer',
      },
    };

    const res1 = await fetch(`${baseUrl}/api/resumes`, {
      method: 'POST',
      headers: authHeaders(alice, { 'Idempotency-Key': resumeIdemKey }),
      body: JSON.stringify(createPayload),
    });
    expect(res1.status).toBe(201);
    const createdResume = (await res1.json()).data;

    // Replay returns 200 with identical resume
    const resReplay = await fetch(`${baseUrl}/api/resumes`, {
      method: 'POST',
      headers: authHeaders(alice, { 'Idempotency-Key': resumeIdemKey }),
      body: JSON.stringify(createPayload),
    });
    expect(resReplay.status).toBe(200);
    expect((await resReplay.json()).data.resume.id).toBe(createdResume.resume.id);

    // Create application with idempotency key
    const appIdemKey = 'phase10-app-key-001';
    const appPayload = {
      company: 'Acme Corp',
      jobTitle: 'Staff Engineer',
      status: 'saved',
    };
    const appRes1 = await fetch(`${baseUrl}/api/resumes/${createdResume.resume.id}/applications`, {
      method: 'POST',
      headers: authHeaders(alice, { 'Idempotency-Key': appIdemKey }),
      body: JSON.stringify(appPayload),
    });
    expect(appRes1.status).toBe(201);
    const createdAppId = (await appRes1.json()).data.id as string;

    // Delete application with optimistic version check -> tombstone remains with applicationId = null and deletedAt != null
    const delAppRes = await fetch(
      `${baseUrl}/api/resumes/${createdResume.resume.id}/applications/${createdAppId}?expectedVersion=1`,
      { method: 'DELETE', headers: authHeaders(alice) }
    );
    expect(delAppRes.status).toBe(200);

    const [tombstoneRow] = await db
      .select()
      .from(applicationCreationIdempotency)
      .where(eq(applicationCreationIdempotency.idempotencyKey, appIdemKey));
    expect(tombstoneRow).toBeDefined();
    expect(tombstoneRow.applicationId).toBeNull();
    expect(tombstoneRow.deletedAt).not.toBeNull();

    // Replay deleted app key -> 410 IDEMPOTENCY_RESOURCE_DELETED, never recreates
    const replayDeletedApp = await fetch(
      `${baseUrl}/api/resumes/${createdResume.resume.id}/applications`,
      {
        method: 'POST',
        headers: authHeaders(alice, { 'Idempotency-Key': appIdemKey }),
        body: JSON.stringify(appPayload),
      }
    );
    expect(replayDeletedApp.status).toBe(410);
    expect((await replayDeletedApp.json()).error.code).toBe('IDEMPOTENCY_RESOURCE_DELETED');

    const remainingApps = await db
      .select()
      .from(jobApplications)
      .where(eq(jobApplications.resumeId, createdResume.resume.id));
    expect(remainingApps).toHaveLength(0);

    // Soft-delete resume
    const delResumeRes = await fetch(`${baseUrl}/api/resumes/${createdResume.resume.id}`, {
      method: 'DELETE',
      headers: authHeaders(alice),
    });
    expect(delResumeRes.status).toBe(200);

    // Replay resume idempotency key after soft delete -> 409 IDEMPOTENCY_RESOURCE_DELETED, zero new resumes
    const replayDeletedResume = await fetch(`${baseUrl}/api/resumes`, {
      method: 'POST',
      headers: authHeaders(alice, { 'Idempotency-Key': resumeIdemKey }),
      body: JSON.stringify(createPayload),
    });
    expect(replayDeletedResume.status).toBe(409);
    expect((await replayDeletedResume.json()).error.code).toBe('IDEMPOTENCY_RESOURCE_DELETED');

    const allResumes = await db.select().from(resumes).where(eq(resumes.userId, alice.userId));
    expect(allResumes).toHaveLength(1);
    expect(allResumes[0].deletedAt).not.toBeNull();

    // Analytics on soft-deleted resume returns 404
    const deletedAnalyticsRes = await fetch(
      `${baseUrl}/api/resumes/${createdResume.resume.id}/analytics`,
      { headers: { Cookie: alice.cookie } }
    );
    expect(deletedAnalyticsRes.status).toBe(404);
  });

  it('preserves canonical customSections (Languages, Volunteering), awards/publications, optional-field clearing, stable UUIDs, and ON DELETE SET NULL FKs', async () => {
    const alice = await registerUser('alice-canon@example.com', 'Alice Canonical');
    const bob = await registerUser('bob-iso@example.com', 'Bob Isolation');

    const createRes = await fetch(`${baseUrl}/api/resumes`, {
      method: 'POST',
      headers: authHeaders(alice),
      body: JSON.stringify({
        title: 'Canonical Fields Resume',
        data: {
          personalInfo: {
            fullName: 'Alice Canonical',
            headline: 'Initial Headline',
            email: 'alice@example.com',
          },
          summary: 'Original summary',
          experience: [
            {
              company: 'Acme',
              position: 'Engineer',
              endDate: '2025-01',
              technologies: ['Go'],
              highlights: ['Built APIs'],
            },
          ],
          achievements: [{ title: 'Best Paper Award', issuer: 'ACM', date: '2024' }],
          publications: [{ title: 'Deterministic Consensus', publisher: 'IEEE', authors: ['Alice'] }],
          certifications: [{ name: 'CKA', issuer: 'CNCF', credentialId: 'CERT-123' }],
          customSections: [
            {
              title: 'Languages',
              entries: [{ title: 'English (Native), Japanese (JLPT N2)' }],
            },
            {
              title: 'Volunteering',
              entries: [
                {
                  title: 'Code Mentor',
                  subtitle: 'Community Lab',
                  technologies: ['Python'],
                  highlights: ['Mentored 20 students'],
                },
              ],
            },
          ],
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const graph1 = (await createRes.json()).data;
    const resumeId = graph1.resume.id as string;
    const mainBranchId = graph1.activeBranch.id as string;
    const c0Id = graph1.headCommit.id as string;
    const expId = graph1.headCommit.snapshot.experience[0].id as string;
    const langSecId = graph1.headCommit.snapshot.customSections[0].id as string;
    const volSecId = graph1.headCommit.snapshot.customSections[1].id as string;
    const achId = graph1.headCommit.snapshot.achievements[0].id as string;
    const certId = graph1.headCommit.snapshot.certifications[0].id as string;

    // Cross-user isolation check across modules
    expect(
      (await fetch(`${baseUrl}/api/resumes/${resumeId}`, { headers: { Cookie: bob.cookie } })).status
    ).toBe(404);
    expect(
      (await fetch(`${baseUrl}/api/resumes/${resumeId}/analytics`, { headers: { Cookie: bob.cookie } })).status
    ).toBe(404);

    // Clear optional fields (empty strings, matching UI update adapter) while keeping entity UUIDs intact
    const snap = graph1.headCommit.snapshot;
    const { schemaVersion: _sv, ...editableFields } = snap;
    const commitRes = await fetch(
      `${baseUrl}/api/resumes/${resumeId}/branches/${mainBranchId}/commits`,
      {
        method: 'POST',
        headers: authHeaders(alice),
        body: JSON.stringify({
          expectedHeadCommitId: c0Id,
          message: 'Clear optional headline/endDate/credentialId & preserve UUIDs',
          category: 'fix',
          data: {
            ...editableFields,
            personalInfo: { fullName: 'Alice Canonical', headline: '' },
            experience: [
              {
                id: expId,
                company: snap.experience[0].company,
                position: snap.experience[0].position,
                endDate: '',
                isCurrent: true,
                highlights: snap.experience[0].highlights,
                technologies: snap.experience[0].technologies,
              },
            ],
            certifications: [{ id: certId, name: 'CKA', credentialId: '' }],
          },
        }),
      }
    );
    expect(commitRes.status).toBe(201);
    const c1 = (await commitRes.json()).data.commit;

    // Verify optional fields cleared & UUIDs preserved in canonical PostgreSQL commit snapshot
    expect(c1.snapshot.personalInfo.headline).toBe('');
    expect(c1.snapshot.experience[0].id).toBe(expId);
    expect(c1.snapshot.experience[0].endDate).toBe('');
    expect(c1.snapshot.certifications[0].id).toBe(certId);
    expect(c1.snapshot.certifications[0].credentialId).toBe('');
    expect(c1.snapshot.customSections.map((s: { id: string }) => s.id)).toEqual([langSecId, volSecId]);
    expect(c1.snapshot.achievements[0].id).toBe(achId);
    expect(c1.snapshot.sectionOrder).toContain(`custom:${langSecId}`);
    expect(c1.snapshot.sectionOrder).toContain(`custom:${volSecId}`);

    // Create a feature branch, run JD analysis on it, submit an application, then DELETE the feature branch
    // directly in SQL to verify column-specific ON DELETE SET NULL ("branch_id") / ("submitted_branch_id")
    const brRes = await fetch(`${baseUrl}/api/resumes/${resumeId}/branches`, {
      method: 'POST',
      headers: authHeaders(alice),
      body: JSON.stringify({
        name: 'temp-track',
        displayName: 'Temporary Track',
        sourceCommitId: c1.id,
      }),
    });
    expect(brRes.status).toBe(201);
    const tempBranchId = (await brRes.json()).data.id as string;

    const jdRes = await fetch(`${baseUrl}/api/resumes/${resumeId}/jd-analyses`, {
      method: 'POST',
      headers: authHeaders(alice),
      body: JSON.stringify({
        company: 'Scale Labs',
        jobTitle: 'Backend Lead',
        jdText: 'Required skills: Go, Python, PostgreSQL distributed systems',
        targetType: 'commit',
        branchId: tempBranchId,
        commitId: c1.id,
      }),
    });
    expect(jdRes.status).toBe(201);
    const jdId = (await jdRes.json()).data.id as string;

    const subAppRes = await fetch(`${baseUrl}/api/resumes/${resumeId}/applications`, {
      method: 'POST',
      headers: authHeaders(alice),
      body: JSON.stringify({
        company: 'Scale Labs',
        jobTitle: 'Backend Lead',
        status: 'applied',
        appliedDate: '2026-12-08',
        branchId: tempBranchId,
        commitId: c1.id,
        jdAnalysisId: jdId,
      }),
    });
    expect(subAppRes.status).toBe(201);
    const subAppId = (await subAppRes.json()).data.id as string;

    // Delete feature branch -> column-level ON DELETE SET NULL keeps rows and clears only branchId
    await db.delete(branches).where(eq(branches.id, tempBranchId));

    const [jdAfter] = await db.select().from(jdAnalyses).where(eq(jdAnalyses.id, jdId));
    expect(jdAfter).toBeDefined();
    expect(jdAfter.resumeId).toBe(resumeId);
    expect(jdAfter.branchId).toBeNull();

    const [appAfter] = await db
      .select()
      .from(jobApplications)
      .where(eq(jobApplications.id, subAppId));
    expect(appAfter).toBeDefined();
    expect(appAfter.resumeId).toBe(resumeId);
    expect(appAfter.branchId).toBeNull();
    expect(appAfter.submittedBranchName).toBe('temp-track');

    // Stale-HEAD commit attempt -> 409 CONFLICT
    const { schemaVersion: _sv2, ...c1Editable } = c1.snapshot;
    const staleCommitRes = await fetch(
      `${baseUrl}/api/resumes/${resumeId}/branches/${mainBranchId}/commits`,
      {
        method: 'POST',
        headers: authHeaders(alice),
        body: JSON.stringify({
          expectedHeadCommitId: c0Id, // stale! main HEAD is c1.id
          message: 'Stale write must fail',
          category: 'feat',
          data: c1Editable,
        }),
      }
    );
    expect(staleCommitRes.status).toBe(409);

    // Real DB expired session pruning never deletes active sessions
    const activeCountBefore = (await db.select().from(sessions)).length;
    expect(activeCountBefore).toBeGreaterThanOrEqual(2);
    const pruned = await sessionService.pruneExpiredSessions(new Date());
    expect(pruned).toBe(0);
    expect((await db.select().from(sessions)).length).toBe(activeCountBefore);
  });
});

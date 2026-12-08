import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import {
  applicationCreationIdempotency,
  applicationEvents,
  branches,
  jdAnalyses,
  jobApplications,
  resumes,
} from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { JdAnalysisService } from '../services/jdAnalysis.service';
import { ApplicationService } from '../services/application.service';

const { pool, db } = createTestDb();

function extractSessionCookie(setCookies: string[] | undefined, cookieName: string): string {
  const line = (setCookies ?? []).find((c) => c.startsWith(`${cookieName}=`));
  if (!line) throw new Error(`Missing ${cookieName} cookie`);
  return line.split(';')[0];
}

describe('Phase 8 Application Pipeline Ledger Integration Tests (Real PostgreSQL)', () => {
  let server: http.Server;
  let baseUrl = '';

  const testEnv = parseEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5433/resumegraph_test',
    SESSION_HMAC_SECRET: 'phase8-integration-test-hmac-secret-value-at-least-32-chars',
    CORS_ORIGIN: 'http://localhost:5173',
    AI_RATE_LIMIT_MAX: '100',
    AUTH_RATE_LIMIT_MAX: '100',
  });

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db, testEnv.SESSION_TTL_SECONDS);
  const authService = new AuthService(db, passwordService, sessionService, testEnv);
  const resumeService = new ResumeService(db);
  const jdAnalysisService = new JdAnalysisService(db);
  const applicationService = new ApplicationService(db);

  beforeAll(async () => {
    const app = createApp(testEnv, {
      authService,
      sessionService,
      resumeService,
      jdAnalysisService,
      applicationService,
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  beforeEach(async () => {
    await cleanTestDatabase(pool);
  });

  async function registerAndLogin(email: string, fullName: string) {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        email,
        fullName,
        password: 'Strong-Password-2026!',
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      data: { user: { id: string; email: string }; csrfToken: string };
    };
    const cookie = extractSessionCookie(res.headers.getSetCookie(), testEnv.COOKIE_NAME);
    return {
      userId: body.data.user.id,
      cookie,
      csrfToken: body.data.csrfToken,
    };
  }

  async function authedReq(
    auth: { cookie: string; csrfToken: string },
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>
  ) {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Cookie: auth.cookie,
        Origin: 'http://localhost:5173',
        ...(method !== 'GET' ? { [testEnv.CSRF_HEADER_NAME]: auth.csrfToken } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(extraHeaders ?? {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  async function createResumeWithCommits(auth: { cookie: string; csrfToken: string }, title: string) {
    const createRes = await authedReq(auth, 'POST', '/api/resumes', {
      title,
      data: {
        personalInfo: {
          fullName: 'Grace Hopper',
          headline: 'Distributed Systems Compiler Architect',
          email: 'grace@example.org',
        },
        summary: 'Initial C1 summary with TypeScript, PostgreSQL, and Distributed Systems.',
        experience: [
          {
            company: 'Compiler Lab',
            position: 'Principal Engineer',
            startDate: '2020-01',
            isCurrent: true,
            highlights: ['Built distributed TypeScript query engine backed by PostgreSQL'],
            technologies: ['TypeScript', 'PostgreSQL'],
          },
        ],
        projects: [],
        education: [],
        skillCategories: [],
        certifications: [],
        achievements: [],
        publications: [],
        customSections: [],
      },
      initialCommitMessage: 'Commit C1 root',
    });
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      data: {
        resume: { id: string };
        activeBranch: { id: string; name: string };
        headCommit: { id: string; snapshot: Record<string, unknown> };
      };
    };
    const resumeId = createJson.data.resume.id;
    const mainBranchId = createJson.data.activeBranch.id;
    const c1 = createJson.data.headCommit;

    // Create commit C2 on main
    const c2Res = await authedReq(
      auth,
      'POST',
      `/api/resumes/${resumeId}/branches/${mainBranchId}/commits`,
      {
        expectedHeadCommitId: c1.id,
        message: 'Commit C2 updated summary',
        category: 'feat',
        data: {
          summary: 'Updated C2 summary with Kubernetes and Rust systems engineering.',
        },
      }
    );
    expect(c2Res.status).toBe(201);
    const c2Json = (await c2Res.json()) as {
      data: { commit: { id: string } };
    };
    const c2 = c2Json.data.commit;

    // Fork branch feature-sys from C1 and add commit C3 (sibling to C2, C3 is NOT ancestor of main)
    const brRes = await authedReq(auth, 'POST', `/api/resumes/${resumeId}/branches`, {
      name: 'feature-sys',
      displayName: 'Feature Systems',
      sourceCommitId: c1.id,
    });
    expect(brRes.status).toBe(201);
    const brJson = (await brRes.json()) as { data: { id: string; name: string } };
    const featureBranchId = brJson.data.id;

    const c3Res = await authedReq(
      auth,
      'POST',
      `/api/resumes/${resumeId}/branches/${featureBranchId}/commits`,
      {
        expectedHeadCommitId: c1.id,
        message: 'Commit C3 feature branch only',
        category: 'feat',
        data: {
          summary: 'Feature branch C3 summary',
        },
      }
    );
    expect(c3Res.status).toBe(201);
    const c3Json = (await c3Res.json()) as { data: { commit: { id: string } } };

    return {
      resumeId,
      mainBranchId,
      featureBranchId,
      c1Id: c1.id,
      c1Snapshot: c1.snapshot,
      c2Id: c2.id,
      c3Id: c3Json.data.commit.id,
    };
  }

  it('enforces DAG branch ancestry, detached commits, immutable submission provenance, and branch detachment retention', async () => {
    const auth = await registerAndLogin('grace-ancestry@example.com', 'Grace Hopper');
    const graph = await createResumeWithCommits(auth, 'Grace Master');

    // 1. Reject unrelated same-resume branch/commit pair (C3 on feature-sys cannot be submitted with mainBranchId)
    const badAncestryRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Unrelated Corp',
        jobTitle: 'Staff Engineer',
        status: 'applied',
        branchId: graph.mainBranchId,
        commitId: graph.c3Id,
      }
    );
    expect(badAncestryRes.status).toBe(409);
    const badJson = (await badAncestryRes.json()) as { error: { code: string } };
    expect(badJson.error.code).toBe('COMMIT_NOT_IN_BRANCH');

    // 2. Shared ancestor C1 is reachable from BOTH main AND feature-sys
    const sharedRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Shared Ancestry Inc',
        jobTitle: 'Backend Engineer',
        status: 'applied',
        branchId: graph.featureBranchId,
        commitId: graph.c1Id,
        appliedDate: '2026-03-10',
      }
    );
    expect(sharedRes.status).toBe(201);
    const sharedApp = (await sharedRes.json()) as {
      data: {
        id: string;
        commitId: string;
        branchId: string | null;
        submittedBranchName: string | null;
        appliedDate: string | null;
        hasSubmitted: boolean;
        version: number;
      };
    };
    expect(sharedApp.data.commitId).toBe(graph.c1Id);
    expect(sharedApp.data.submittedBranchName).toBe('feature-sys');
    expect(sharedApp.data.hasSubmitted).toBe(true);

    // 3. Explicitly detached submission (branchId: null) succeeds
    const detachedRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Detached Systems',
        jobTitle: 'Compiler Engineer',
        status: 'applied',
        branchId: null,
        commitId: graph.c3Id,
      }
    );
    expect(detachedRes.status).toBe(201);
    const detachedJson = (await detachedRes.json()) as {
      data: { branchId: string | null; submittedBranchName: string | null; commitId: string };
    };
    expect(detachedJson.data.branchId).toBeNull();
    expect(detachedJson.data.submittedBranchName).toBeNull();
    expect(detachedJson.data.commitId).toBe(graph.c3Id);

    // 4. Post-submission provenance lock rejects changing commitId or branchId via PATCH
    const lockRes = await authedReq(
      auth,
      'PATCH',
      `/api/resumes/${graph.resumeId}/applications/${sharedApp.data.id}`,
      {
        expectedVersion: sharedApp.data.version,
        commitId: graph.c2Id,
      }
    );
    expect(lockRes.status).toBe(409);
    expect(((await lockRes.json()) as { error: { code: string } }).error.code).toBe(
      'SUBMISSION_PROVENANCE_LOCKED'
    );

    // 5. Detaching/deleting feature-sys branch keeps resume_id & submittedBranchName intact on job_applications
    await db.delete(branches).where(eq(branches.id, graph.featureBranchId));
    const afterBranchDeleteRes = await authedReq(
      auth,
      'GET',
      `/api/resumes/${graph.resumeId}/applications/${sharedApp.data.id}`
    );
    expect(afterBranchDeleteRes.status).toBe(200);
    const afterBranchJson = (await afterBranchDeleteRes.json()) as {
      data: {
        branchId: string | null;
        submittedBranchName: string | null;
        isBranchDetached: boolean;
        commitId: string;
      };
    };
    expect(afterBranchJson.data.branchId).toBeNull();
    expect(afterBranchJson.data.submittedBranchName).toBe('feature-sys');
    expect(afterBranchJson.data.isBranchDetached).toBe(true);
    expect(afterBranchJson.data.commitId).toBe(graph.c1Id);
  });

  it('supports lifecycle stages, saved->withdrawn unsubmitted semantics, and append-only corrections excluding false offers', async () => {
    const auth = await registerAndLogin('grace-lifecycle@example.com', 'Grace Lifecycle');
    const graph = await createResumeWithCommits(auth, 'Lifecycle Resume');

    // A. Saved -> withdrawn must remain UNSUBMITTED
    const savedRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Closed Before Apply Co',
        jobTitle: 'Lead Dev',
        status: 'saved',
      }
    );
    expect(savedRes.status).toBe(201);
    const savedApp = (await savedRes.json()) as {
      data: { id: string; version: number; hasSubmitted: boolean; appliedDate: string | null };
    };
    expect(savedApp.data.hasSubmitted).toBe(false);
    expect(savedApp.data.appliedDate).toBeNull();

    // Unsubmitted saved -> interview must fail
    const badJump = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${savedApp.data.id}/transitions`,
      {
        expectedVersion: savedApp.data.version,
        toStatus: 'interview',
      }
    );
    expect(badJump.status).toBe(422);

    // Saved -> withdrawn keeps hasSubmitted = false and appliedDate = null
    const withdrawnRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${savedApp.data.id}/transitions`,
      {
        expectedVersion: savedApp.data.version,
        toStatus: 'withdrawn',
        note: 'Role filled before I applied',
      }
    );
    expect(withdrawnRes.status).toBe(200);
    const withdrawnJson = (await withdrawnRes.json()) as {
      data: { status: string; hasSubmitted: boolean; appliedDate: string | null };
    };
    expect(withdrawnJson.data.status).toBe('withdrawn');
    expect(withdrawnJson.data.hasSubmitted).toBe(false);
    expect(withdrawnJson.data.appliedDate).toBeNull();

    // B. Full submission + repeated stage + accidental offer + correction + rejection + reopen
    const appRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Acme Compilers',
        jobTitle: 'Staff Runtime Engineer',
        status: 'saved',
        branchId: graph.mainBranchId,
        commitId: graph.c1Id,
      }
    );
    expect(appRes.status).toBe(201);
    let current = ((await appRes.json()) as { data: { id: string; version: number; events: Array<{ id: string }> } }).data;

    // Submit saved -> applied
    const submitRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: current.version,
        toStatus: 'applied',
        appliedDate: '2026-03-05',
        note: 'Submitted C1 via careers portal',
      }
    );
    expect(submitRes.status).toBe(200);
    current = ((await submitRes.json()) as { data: typeof current }).data;

    // Repeated interview rounds
    for (const step of [
      { toStatus: 'online_assessment', note: 'Passed distributed coding screen' },
      { toStatus: 'interview', note: 'Systems round 1' },
      { toStatus: 'interview', note: 'Architecture round 2' },
    ]) {
      const tRes = await authedReq(
        auth,
        'POST',
        `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
        {
          expectedVersion: current.version,
          ...step,
        }
      );
      expect(tRes.status).toBe(200);
      current = ((await tRes.json()) as { data: typeof current }).data;
    }

    // Accidental offer event
    const offerMistakeRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: current.version,
        toStatus: 'offer',
        note: 'Clicked offer by mistake',
      }
    );
    expect(offerMistakeRes.status).toBe(200);
    const afterMistake = ((await offerMistakeRes.json()) as {
      data: { id: string; version: number; events: Array<{ id: string; sequenceNumber: number }> };
    }).data;
    const mistakeEventId = afterMistake.events[afterMistake.events.length - 1].id;
    const earlierEventId = afterMistake.events[1].id;

    // Cannot correct an older non-latest event
    const nonLatestErr = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: afterMistake.version,
        toStatus: 'interview',
        isCorrection: true,
        correctsEventId: earlierEventId,
        note: 'Should fail on non-latest event',
      }
    );
    expect(nonLatestErr.status).toBe(409);

    // Correct the accidental latest offer event -> restore to interview
    const fixRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: afterMistake.version,
        toStatus: 'interview',
        isCorrection: true,
        correctsEventId: mistakeEventId,
        note: 'Reverted accidental offer selection; awaiting final debrief',
      }
    );
    expect(fixRes.status).toBe(200);
    const fixed = ((await fixRes.json()) as { data: { version: number; status: string } }).data;
    expect(fixed.status).toBe('interview');

    // Duplicate correction of same event fails cleanly
    const dupFixRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: fixed.version,
        toStatus: 'rejected',
        isCorrection: true,
        correctsEventId: mistakeEventId,
        note: 'Attempt second correction on same event',
      }
    );
    expect(dupFixRes.status).toBe(409);

    // Then record rejected
    const rejRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: fixed.version,
        toStatus: 'rejected',
        note: 'Team went with another finalist',
      }
    );
    expect(rejRes.status).toBe(200);
    const afterRej = ((await rejRes.json()) as {
      data: {
        version: number;
        status: string;
        hasSubmitted: boolean;
        commitId: string;
        events: Array<{ sequenceNumber: number; toStatus: string; supersededByEventId: string | null }>;
        effectiveEvents: Array<{ toStatus: string }>;
        effectiveReachedStatuses: string[];
      };
    }).data;

    expect(afterRej.hasSubmitted).toBe(true);
    expect(afterRej.commitId).toBe(graph.c1Id);
    // Raw append-only events keep all 8 ordered by monotonic sequenceNumber
    expect(afterRej.events.map((e) => e.sequenceNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(afterRej.events[5].toStatus).toBe('offer');
    expect(afterRej.events[5].supersededByEventId).toBeTruthy();
    // Effective stage history MUST NOT include the mistaken 'offer'
    expect(afterRej.effectiveReachedStatuses).not.toContain('offer');
    expect(afterRej.effectiveReachedStatuses).toEqual([
      'saved',
      'applied',
      'online_assessment',
      'interview',
      'rejected',
    ]);

    // Normal reopening after rejection records a new transition (not correction)
    const reopenRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: afterRej.version,
        toStatus: 'screening',
        note: 'Recruiter reached out for new team match',
      }
    );
    expect(reopenRes.status).toBe(200);
    const reopened = ((await reopenRes.json()) as { data: { status: string; version: number } }).data;
    expect(reopened.status).toBe('screening');

    // Submitted record cannot revert to saved
    const revertSavedRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${current.id}/transitions`,
      {
        expectedVersion: reopened.version,
        toStatus: 'saved',
      }
    );
    expect(revertSavedRes.status).toBe(422);

    // Deleting an application containing stage_correction self-FK events succeeds cleanly
    const delRes = await authedReq(
      auth,
      'DELETE',
      `/api/resumes/${graph.resumeId}/applications/${current.id}?expectedVersion=${reopened.version}`
    );
    expect(delRes.status).toBe(200);
  });

  it('enforces strict JD compatibility, preserves deleted analysis attribution, and clears stale metadata on saved commit switches', async () => {
    const auth = await registerAndLogin('grace-jd@example.com', 'Grace JD');
    const graph = await createResumeWithCommits(auth, 'JD Provenance Resume');

    // Create commit C1 analysis A1, commit C2 analysis A2, and draft analysis A_draft with temp IDs differing from C1
    const a1Res = await authedReq(auth, 'POST', `/api/resumes/${graph.resumeId}/jd-analyses`, {
      targetType: 'commit',
      commitId: graph.c1Id,
      company: 'Stripe',
      jobTitle: 'Staff Engineer',
      jdText: 'Looking for TypeScript and PostgreSQL systems engineers to build ledger infrastructure.',
    });
    expect(a1Res.status).toBe(201);
    const a1Id = ((await a1Res.json()) as { data: { id: string } }).data.id;

    const a2Res = await authedReq(auth, 'POST', `/api/resumes/${graph.resumeId}/jd-analyses`, {
      targetType: 'commit',
      commitId: graph.c2Id,
      company: 'Stripe',
      jobTitle: 'Staff Engineer',
      jdText: 'Looking for Kubernetes and Rust distributed engineers with cloud infrastructure experience.',
    });
    expect(a2Res.status).toBe(201);
    const a2Id = ((await a2Res.json()) as { data: { id: string } }).data.id;

    // Draft analysis whose snapshot has temporary ID differing from commit C1
    const modifiedDraft = structuredClone(graph.c1Snapshot) as Record<string, unknown>;
    modifiedDraft.experience = [
      {
        id: 'draft-exp-temp-0',
        company: 'Compiler Lab',
        position: 'Principal Engineer',
        startDate: '2020-01',
        isCurrent: true,
        highlights: ['Built distributed TypeScript query engine backed by PostgreSQL'],
        technologies: ['TypeScript', 'PostgreSQL'],
      },
    ];
    const draftAnalysisRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/jd-analyses`,
      {
        targetType: 'draft',
        draftBaseCommitId: graph.c1Id,
        draftSnapshot: modifiedDraft,
        company: 'Stripe',
        jobTitle: 'Staff Engineer',
        jdText: 'Looking for TypeScript and PostgreSQL engineers.',
      }
    );
    expect(draftAnalysisRes.status).toBe(201);
    const draftAnalysisId = ((await draftAnalysisRes.json()) as { data: { id: string } }).data.id;

    // Compatible endpoint lists only A1 for C1
    const compatRes = await authedReq(
      auth,
      'GET',
      `/api/resumes/${graph.resumeId}/applications/compatible-analyses?commitId=${graph.c1Id}`
    );
    expect(compatRes.status).toBe(200);
    const compatList = ((await compatRes.json()) as { data: Array<{ id: string }> }).data;
    expect(compatList.map((x) => x.id)).toEqual([a1Id]);

    // Reject linking A2 (from C2) or temporary-ID draft analysis to C1
    for (const badAnalysisId of [a2Id, draftAnalysisId]) {
      const mismatchRes = await authedReq(
        auth,
        'POST',
        `/api/resumes/${graph.resumeId}/applications`,
        {
          company: 'Stripe',
          jobTitle: 'Staff Engineer',
          status: 'applied',
          branchId: graph.mainBranchId,
          commitId: graph.c1Id,
          jdAnalysisId: badAnalysisId,
        }
      );
      expect(mismatchRes.status).toBe(409);
      expect(((await mismatchRes.json()) as { error: { code: string } }).error.code).toBe(
        'JD_ANALYSIS_SNAPSHOT_MISMATCH'
      );
    }

    // Saved opportunity with C1 + A1 clears stale JD metadata if commitId changes to C2
    const savedAppRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Stripe',
        jobTitle: 'Staff Engineer',
        status: 'saved',
        branchId: graph.mainBranchId,
        commitId: graph.c1Id,
        jdAnalysisId: a1Id,
      }
    );
    expect(savedAppRes.status).toBe(201);
    const savedApp = ((await savedAppRes.json()) as {
      data: { id: string; version: number; jdAnalysisId: string | null };
    }).data;
    expect(savedApp.jdAnalysisId).toBe(a1Id);

    const switchCommitRes = await authedReq(
      auth,
      'PATCH',
      `/api/resumes/${graph.resumeId}/applications/${savedApp.id}`,
      {
        expectedVersion: savedApp.version,
        commitId: graph.c2Id,
      }
    );
    expect(switchCommitRes.status).toBe(200);
    const switchedApp = ((await switchCommitRes.json()) as {
      data: {
        version: number;
        commitId: string;
        jdAnalysisId: string | null;
        jdAlignmentScoreSnapshot: number | null;
        jdEvaluatedSnapshotHash: string | null;
      };
    }).data;
    expect(switchedApp.commitId).toBe(graph.c2Id);
    expect(switchedApp.jdAnalysisId).toBeNull();
    expect(switchedApp.jdAlignmentScoreSnapshot).toBeNull();
    expect(switchedApp.jdEvaluatedSnapshotHash).toBeNull();

    // Submit with A2 -> jdLinkedContext = 'submission', then delete A2 and verify scalar attribution survives via ON DELETE SET NULL ("jd_analysis_id")
    const submitRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications/${savedApp.id}/transitions`,
      {
        expectedVersion: switchedApp.version,
        toStatus: 'applied',
        jdAnalysisId: a2Id,
      }
    );
    expect(submitRes.status).toBe(200);
    const submittedApp = ((await submitRes.json()) as {
      data: {
        id: string;
        jdAnalysisId: string;
        jdAlignmentScoreSnapshot: number | null;
        jdEvaluatedSnapshotHash: string;
        jdLinkedContext: string;
      };
    }).data;
    expect(submittedApp.jdLinkedContext).toBe('submission');

    await db.delete(jdAnalyses).where(eq(jdAnalyses.id, a2Id));
    const afterDeleteAnalysisRes = await authedReq(
      auth,
      'GET',
      `/api/resumes/${graph.resumeId}/applications/${submittedApp.id}`
    );
    expect(afterDeleteAnalysisRes.status).toBe(200);
    const retained = ((await afterDeleteAnalysisRes.json()) as {
      data: {
        resumeId: string;
        jdAnalysisId: string | null;
        jdAlignmentScoreSnapshot: number | null;
        jdEvaluatedSnapshotHash: string | null;
        isJdAnalysisDeleted: boolean;
      };
    }).data;
    expect(retained.resumeId).toBe(graph.resumeId);
    expect(retained.jdAnalysisId).toBeNull();
    expect(retained.jdAlignmentScoreSnapshot).toBe(submittedApp.jdAlignmentScoreSnapshot);
    expect(retained.jdEvaluatedSnapshotHash).toBe(submittedApp.jdEvaluatedSnapshotHash);
    expect(retained.isJdAnalysisDeleted).toBe(true);

    // Retrospective JD link on a submitted application without prior analysis records jdLinkedContext = 'retrospective'
    const noJdRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Retro Co',
        jobTitle: 'Architect',
        status: 'applied',
        branchId: graph.mainBranchId,
        commitId: graph.c1Id,
      }
    );
    expect(noJdRes.status).toBe(201);
    const noJd = ((await noJdRes.json()) as { data: { id: string; version: number } }).data;
    const retroRes = await authedReq(
      auth,
      'PATCH',
      `/api/resumes/${graph.resumeId}/applications/${noJd.id}`,
      {
        expectedVersion: noJd.version,
        jdAnalysisId: a1Id,
      }
    );
    expect(retroRes.status).toBe(200);
    expect(((await retroRes.json()) as { data: { jdLinkedContext: string } }).data.jdLinkedContext).toBe(
      'retrospective'
    );
  });

  it('enforces durable idempotency tombstones, concurrent optimistic concurrency, ownership isolation, and clean resume deletion cascades', async () => {
    const authA = await registerAndLogin('owner-a@example.com', 'Owner A');
    const authB = await registerAndLogin('owner-b@example.com', 'Owner B');
    const graphA = await createResumeWithCommits(authA, 'Resume A');
    const graphB = await createResumeWithCommits(authB, 'Resume B');

    const payload = {
      company: 'Concurrency Labs',
      jobTitle: 'Staff Distributed Systems',
      status: 'applied',
      branchId: graphA.mainBranchId,
      commitId: graphA.c1Id,
    };

    // Concurrent idempotent creation
    const [r1, r2] = await Promise.all([
      authedReq(authA, 'POST', `/api/resumes/${graphA.resumeId}/applications`, payload, {
        'Idempotency-Key': 'app-create-key-1',
      }),
      authedReq(authA, 'POST', `/api/resumes/${graphA.resumeId}/applications`, payload, {
        'Idempotency-Key': 'app-create-key-1',
      }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    const j1 = ((await r1.json()) as { data: { id: string; version: number } }).data;
    const j2 = ((await r2.json()) as { data: { id: string; version: number } }).data;
    expect(j1.id).toBe(j2.id);

    // Same key + different payload -> 409 IDEMPOTENCY_KEY_CONFLICT
    const conflictKeyRes = await authedReq(
      authA,
      'POST',
      `/api/resumes/${graphA.resumeId}/applications`,
      { ...payload, company: 'Different Corp' },
      { 'Idempotency-Key': 'app-create-key-1' }
    );
    expect(conflictKeyRes.status).toBe(409);
    expect(((await conflictKeyRes.json()) as { error: { code: string } }).error.code).toBe(
      'IDEMPOTENCY_KEY_CONFLICT'
    );

    // Concurrent version race: PATCH vs transition at expectedVersion = 1 -> 1 succeeds, 1 gets 409 STALE_APPLICATION_VERSION
    const [raceA, raceB] = await Promise.all([
      authedReq(authA, 'PATCH', `/api/resumes/${graphA.resumeId}/applications/${j1.id}`, {
        expectedVersion: j1.version,
        notes: 'Updated notes concurrently',
      }),
      authedReq(
        authA,
        'POST',
        `/api/resumes/${graphA.resumeId}/applications/${j1.id}/transitions`,
        {
          expectedVersion: j1.version,
          toStatus: 'screening',
          note: 'Recruiter call',
        }
      ),
    ]);
    const statuses = [raceA.status, raceB.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Fetch current version and verify stale delete fails with 409
    const currentDetail = ((await (
      await authedReq(authA, 'GET', `/api/resumes/${graphA.resumeId}/applications/${j1.id}`)
    ).json()) as { data: { version: number } }).data;

    const staleDelete = await authedReq(
      authA,
      'DELETE',
      `/api/resumes/${graphA.resumeId}/applications/${j1.id}?expectedVersion=1`
    );
    expect(staleDelete.status).toBe(409);

    // Cross-user isolation and CSRF enforcement
    const crossUserRes = await authedReq(
      authB,
      'GET',
      `/api/resumes/${graphA.resumeId}/applications/${j1.id}`
    );
    expect(crossUserRes.status).toBe(404);

    const crossResumeCommitRes = await authedReq(
      authA,
      'POST',
      `/api/resumes/${graphA.resumeId}/applications`,
      {
        company: 'Cross Resume',
        jobTitle: 'Eng',
        status: 'applied',
        commitId: graphB.c1Id,
      }
    );
    expect(crossResumeCommitRes.status).toBe(404);

    const noCsrfRes = await fetch(`${baseUrl}/api/resumes/${graphA.resumeId}/applications`, {
      method: 'POST',
      headers: {
        Cookie: authA.cookie,
        Origin: 'http://localhost:5173',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    expect(noCsrfRes.status).toBe(403);

    // Delete with correct expectedVersion preserves tombstone -> old key retry returns 410 IDEMPOTENCY_RESOURCE_DELETED
    const delOk = await authedReq(
      authA,
      'DELETE',
      `/api/resumes/${graphA.resumeId}/applications/${j1.id}?expectedVersion=${currentDetail.version}`
    );
    expect(delOk.status).toBe(200);

    const retryDeletedKey = await authedReq(
      authA,
      'POST',
      `/api/resumes/${graphA.resumeId}/applications`,
      payload,
      { 'Idempotency-Key': 'app-create-key-1' }
    );
    expect(retryDeletedKey.status).toBe(410);
    expect(((await retryDeletedKey.json()) as { error: { code: string } }).error.code).toBe(
      'IDEMPOTENCY_RESOURCE_DELETED'
    );

    // New key succeeds cleanly after delete
    const recreateWithNewKey = await authedReq(
      authA,
      'POST',
      `/api/resumes/${graphA.resumeId}/applications`,
      payload,
      { 'Idempotency-Key': 'app-create-key-2' }
    );
    expect(recreateWithNewKey.status).toBe(201);

    // Add a correction event before physical resume deletion to test full cascade (including self-FK NO ACTION & tombstones)
    const app2 = ((await recreateWithNewKey.json()) as { data: { id: string; version: number } }).data;
    const t1 = ((await (
      await authedReq(authA, 'POST', `/api/resumes/${graphA.resumeId}/applications/${app2.id}/transitions`, {
        expectedVersion: app2.version,
        toStatus: 'offer',
      })
    ).json()) as { data: { version: number; events: Array<{ id: string }> } }).data;
    await authedReq(authA, 'POST', `/api/resumes/${graphA.resumeId}/applications/${app2.id}/transitions`, {
      expectedVersion: t1.version,
      toStatus: 'applied',
      isCorrection: true,
      correctsEventId: t1.events[t1.events.length - 1].id,
      note: 'Revert before resume physical delete test',
    });

    await db.delete(resumes).where(eq(resumes.id, graphA.resumeId));
    const remainingApps = await db
      .select()
      .from(jobApplications)
      .where(eq(jobApplications.resumeId, graphA.resumeId));
    const remainingEvents = await db
      .select()
      .from(applicationEvents)
      .where(eq(applicationEvents.resumeId, graphA.resumeId));
    const remainingKeys = await db
      .select()
      .from(applicationCreationIdempotency)
      .where(eq(applicationCreationIdempotency.resumeId, graphA.resumeId));
    expect(remainingApps).toHaveLength(0);
    expect(remainingEvents).toHaveLength(0);
    expect(remainingKeys).toHaveLength(0);
  });

  it('preserves nullable insufficient-requirement JD scores, avoids spurious events on metadata edits, and rolls back failed creates without orphans', async () => {
    const auth = await registerAndLogin('grace-nullable@example.com', 'Grace Nullable');
    const graph = await createResumeWithCommits(auth, 'Nullable Resume');

    // Create a short JD with insufficient extractable requirements -> alignmentScore = null
    const nullJdRes = await authedReq(auth, 'POST', `/api/resumes/${graph.resumeId}/jd-analyses`, {
      targetType: 'commit',
      commitId: graph.c1Id,
      company: 'Minimal JD Co',
      jobTitle: 'Generalist',
      jdText: 'Join our small team and ship reliable software daily.',
    });
    expect(nullJdRes.status).toBe(201);
    const nullJd = ((await nullJdRes.json()) as {
      data: { id: string; alignmentScore: number | null };
    }).data;
    expect(nullJd.alignmentScore).toBeNull();

    // Failed idempotent create referencing nonexistent jdAnalysisId rolls back completely
    const badCreate = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Rollback Co',
        jobTitle: 'Eng',
        status: 'applied',
        commitId: graph.c1Id,
        jdAnalysisId: '00000000-0000-4000-8000-999999999999',
      },
      { 'Idempotency-Key': 'rollback-key-1' }
    );
    expect(badCreate.status).toBe(404);
    expect(
      await db.select().from(jobApplications).where(eq(jobApplications.resumeId, graph.resumeId))
    ).toHaveLength(0);
    expect(
      await db.select().from(applicationEvents).where(eq(applicationEvents.resumeId, graph.resumeId))
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(applicationCreationIdempotency)
        .where(eq(applicationCreationIdempotency.resumeId, graph.resumeId))
    ).toHaveLength(0);

    // Valid submit linking nullable-score analysis preserves null (never coerces to 0)
    const appRes = await authedReq(
      auth,
      'POST',
      `/api/resumes/${graph.resumeId}/applications`,
      {
        company: 'Minimal JD Co',
        jobTitle: 'Generalist',
        status: 'applied',
        branchId: graph.mainBranchId,
        commitId: graph.c1Id,
        jdAnalysisId: nullJd.id,
      },
      { 'Idempotency-Key': 'rollback-key-1' }
    );
    expect(appRes.status).toBe(201);
    const created = ((await appRes.json()) as {
      data: { id: string; version: number; jdAlignmentScoreSnapshot: number | null; events: unknown[] };
    }).data;
    expect(created.jdAlignmentScoreSnapshot).toBeNull();
    expect(created.events).toHaveLength(1);

    // Metadata-only PATCH increments version to 2 without adding stage events
    const metaPatch = await authedReq(
      auth,
      'PATCH',
      `/api/resumes/${graph.resumeId}/applications/${created.id}`,
      {
        expectedVersion: created.version,
        salaryRange: '$175k',
        notes: 'Followed up cleanly',
      }
    );
    expect(metaPatch.status).toBe(200);
    const patched = ((await metaPatch.json()) as {
      data: { version: number; salaryRange: string | null; events: unknown[] };
    }).data;
    expect(patched.version).toBe(2);
    expect(patched.salaryRange).toBe('$175k');
    expect(patched.events).toHaveLength(1);
  });
});

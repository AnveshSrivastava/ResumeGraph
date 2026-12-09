import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { branches, jdAnalyses, resumes } from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { JdAnalysisService } from '../services/jdAnalysis.service';
import { ApplicationService } from '../services/application.service';
import { AnalyticsService, type ResumeAnalyticsReportDto } from '../services/analytics.service';

const { pool, db } = createTestDb();

function extractSessionCookie(setCookies: string[] | undefined, cookieName: string): string {
  const line = (setCookies ?? []).find((c) => c.startsWith(`${cookieName}=`));
  if (!line) throw new Error(`Missing ${cookieName} cookie`);
  return line.split(';')[0];
}

describe('Phase 9 Empirical Analytics Integration Tests (Real PostgreSQL)', () => {
  let server: http.Server;
  let baseUrl = '';

  const testEnv = parseEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5433/resumegraph_test',
    SESSION_HMAC_SECRET: 'phase9-integration-test-hmac-secret-value-at-least-32-chars',
    CORS_ORIGIN: 'http://localhost:5173',
    AI_RATE_LIMIT_MAX: '200',
    AUTH_RATE_LIMIT_MAX: '200',
  });

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db, testEnv.SESSION_TTL_SECONDS);
  const authService = new AuthService(db, passwordService, sessionService, testEnv);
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
      data: { user: { id: string }; csrfToken: string };
    };
    return {
      userId: body.data.user.id,
      cookie: extractSessionCookie(res.headers.getSetCookie(), testEnv.COOKIE_NAME),
      csrfToken: body.data.csrfToken,
    };
  }

  async function authedReq(
    auth: { cookie: string; csrfToken: string },
    method: string,
    path: string,
    body?: unknown
  ) {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Cookie: auth.cookie,
        Origin: 'http://localhost:5173',
        ...(method !== 'GET' ? { [testEnv.CSRF_HEADER_NAME]: auth.csrfToken } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  it('aggregates real PostgreSQL commits, branches, corrected applications, JD alignment attribution, and enforces ownership isolation', async () => {
    const alice = await registerAndLogin('alice-p9@example.com', 'Alice Analytics');
    const bob = await registerAndLogin('bob-p9@example.com', 'Bob Outsider');

    // Create resume C1
    const rRes = await authedReq(alice, 'POST', '/api/resumes', {
      title: 'Alice Empirical Master',
      data: {
        personalInfo: {
          fullName: 'Alice Analytics',
          headline: 'Distributed Systems Engineer',
          email: 'alice@example.org',
        },
        summary: 'Experienced in TypeScript and PostgreSQL systems.',
        experience: [
          {
            company: 'SysCo',
            position: 'Staff Engineer',
            startDate: '2021-01',
            isCurrent: true,
            highlights: ['Built distributed TypeScript query layer on PostgreSQL'],
            technologies: ['TypeScript', 'PostgreSQL'],
          },
        ],
        projects: [],
        education: [],
        skillCategories: [{ category: 'Languages', skills: [{ name: 'Go', level: 'Expert' }] }],
        certifications: [],
        achievements: [],
        publications: [],
        customSections: [],
      },
      initialCommitMessage: 'C1 Root',
    });
    expect(rRes.status).toBe(201);
    const rJson = (await rRes.json()) as {
      data: {
        resume: { id: string };
        activeBranch: { id: string };
        headCommit: { id: string; snapshot: Record<string, unknown> };
      };
    };
    const resumeId = rJson.data.resume.id;
    const mainBranchId = rJson.data.activeBranch.id;
    const c1Id = rJson.data.headCommit.id;

    // C2 (ai-opt) on main adding Rust in skillCategories & modifying summary
    const c2Res = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/branches/${mainBranchId}/commits`, {
      expectedHeadCommitId: c1Id,
      category: 'ai-opt',
      message: 'C2 AI optimization adding Rust',
      data: {
        summary: 'Experienced in TypeScript, Rust, and PostgreSQL distributed systems.',
        skillCategories: [
          {
            category: 'Languages',
            skills: [
              { name: 'Go', level: 'Expert' },
              { name: 'Rust', level: 'Proficient' },
            ],
          },
        ],
      },
    });
    expect(c2Res.status).toBe(201);
    const c2Id = ((await c2Res.json()) as { data: { commit: { id: string } } }).data.commit.id;

    // Fork feature branch from C1, rename/detach later after submitting app
    const fBrRes = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/branches`, {
      name: 'ml-track',
      displayName: 'ML Systems Track',
      sourceCommitId: c1Id,
    });
    expect(fBrRes.status).toBe(201);
    const featBranchId = ((await fBrRes.json()) as { data: { id: string } }).data.id;

    // C3 (restore on main back to C1 -> must be counted in restore commits and excluded from edit rates)
    const restoreRes = await authedReq(
      alice,
      'POST',
      `/api/resumes/${resumeId}/branches/${mainBranchId}/restore/${c1Id}`,
      { expectedHeadCommitId: c2Id, message: 'Restore C1' }
    );
    expect(restoreRes.status).toBe(201);

    // Run JD analysis on C2 (positive required: TypeScript, missing: Kubernetes)
    const jd1Res = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/jd-analyses`, {
      targetType: 'commit',
      commitId: c2Id,
      branchId: mainBranchId,
      company: 'Stripe',
      jobTitle: 'Staff Infrastructure',
      jdText: 'Required: TypeScript, PostgreSQL, Kubernetes\nPreferred: GraphQL',
    });
    expect(jd1Res.status).toBe(201);
    const jd1 = ((await jd1Res.json()) as { data: { id: string; alignmentScore: number } }).data;

    // Short insufficient-req JD analysis on C1 (alignmentScore: null)
    const jdNullRes = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/jd-analyses`, {
      targetType: 'commit',
      commitId: c1Id,
      branchId: mainBranchId,
      company: 'TinyCo',
      jobTitle: 'Dev',
      jdText: 'Build reliable APIs quickly.',
    });
    expect(jdNullRes.status).toBe(201);
    const jdNullId = ((await jdNullRes.json()) as { data: { id: string } }).data.id;

    // App 1: saved -> withdrawn (unsubmitted -> never counts in submitted funnel!)
    const unsubRes = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications`, {
      company: 'NeverApplied',
      jobTitle: 'Eng',
      status: 'saved',
      branchId: mainBranchId,
    });
    const unsub = ((await unsubRes.json()) as { data: { id: string; version: number } }).data;
    await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications/${unsub.id}/transitions`, {
      expectedVersion: unsub.version,
      toStatus: 'withdrawn',
    });

    // App 2: submitted with C2 + jd1 (at submission), 2 genuine interviews -> accidental offer -> corrected -> rejected -> reopened screening
    const app2Res = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications`, {
      company: 'Stripe',
      jobTitle: 'Staff Infrastructure',
      status: 'applied',
      branchId: mainBranchId,
      commitId: c2Id,
      jdAnalysisId: jd1.id,
      appliedDate: '2026-03-05',
    });
    let app2 = ((await app2Res.json()) as {
      data: { id: string; version: number; events: Array<{ id: string }> };
    }).data;
    for (const st of ['interview', 'interview', 'offer'] as const) {
      const tr = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications/${app2.id}/transitions`, {
        expectedVersion: app2.version,
        toStatus: st,
      });
      app2 = ((await tr.json()) as { data: typeof app2 }).data;
    }
    const mistakeOfferId = app2.events[app2.events.length - 1].id;
    app2 = ((await (
      await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications/${app2.id}/transitions`, {
        expectedVersion: app2.version,
        toStatus: 'interview',
        isCorrection: true,
        correctsEventId: mistakeOfferId,
        note: 'Accidental offer click corrected back to interview',
      })
    ).json()) as { data: typeof app2 }).data;
    app2 = ((await (
      await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications/${app2.id}/transitions`, {
        expectedVersion: app2.version,
        toStatus: 'rejected',
      })
    ).json()) as { data: typeof app2 }).data;
    await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications/${app2.id}/transitions`, {
      expectedVersion: app2.version,
      toStatus: 'screening',
      note: 'Recruiter reopened for adjacent team',
    });

    // App 3: submitted on ml-track with C1, then detach ml-track branch and attach jdNull retroactively
    const app3Res = await authedReq(alice, 'POST', `/api/resumes/${resumeId}/applications`, {
      company: 'DetachedAI',
      jobTitle: 'ML Eng',
      status: 'applied',
      branchId: featBranchId,
      commitId: c1Id,
    });
    const app3 = ((await app3Res.json()) as { data: { id: string; version: number } }).data;
    await authedReq(alice, 'PATCH', `/api/resumes/${resumeId}/applications/${app3.id}`, {
      expectedVersion: app3.version,
      jdAnalysisId: jdNullId,
    });
    // Detach ml-track branch and delete jd1 record so Phase 9 must handle BOTH cleanly
    await db.delete(branches).where(eq(branches.id, featBranchId));
    await db.delete(jdAnalyses).where(eq(jdAnalyses.id, jd1.id));

    // Fetch GET /api/resumes/:id/analytics
    const analyticsRes = await authedReq(alice, 'GET', `/api/resumes/${resumeId}/analytics`);
    expect(analyticsRes.status).toBe(200);
    const report = ((await analyticsRes.json()) as { data: ResumeAnalyticsReportDto }).data;

    // Verify independent hardcoded expectations
    expect(report.reportCompleteness.isComplete).toBe(true);
    expect(report.funnel.submittedTotalCount).toBe(2); // App 2 & App 3 ONLY (App 1 excluded)
    expect(report.funnel.sampleSizeStatus).toBe('small_sample');
    expect(report.funnel.unsubmittedSummary).toEqual({
      totalUnsubmittedCount: 1,
      savedCount: 0,
      withdrawnBeforeApplyCount: 1,
    });
    expect(report.funnel.correctedTransitionsExcludedCount).toBe(1);
    expect(report.funnel.progressionMetrics.offerReachedCount).toBe(0); // Accidental offer excluded
    expect(report.funnel.progressionMetrics.interviewReachedCount).toBe(1);
    expect(report.funnel.progressionMetrics.reopenedApplicationsCount).toBe(1);
    expect(
      report.funnel.stageProgression.find((s) => s.stage === 'interview')?.totalEffectiveOccurrencesCount
    ).toBe(2); // 2 real interviews, correction event did NOT count as round 3!

    // Branch outcomes: main (1 submitted) + detached historical bucket (1 submitted, ml-track observed)
    expect(report.branchOutcomes.totalSubmittedApplications).toBe(2);
    expect(report.branchOutcomes.buckets.find((b) => b.branchId === mainBranchId)?.submittedCount).toBe(1);
    const detachedBucket = report.branchOutcomes.buckets.find(
      (b) => b.kind === 'detached_historical_branch'
    );
    expect(detachedBucket?.submittedCount).toBe(1);
    expect(detachedBucket?.observedHistoricalBranchNames).toEqual(['ml-track']);

    // Evolution: 3 commits (1 initial, 1 ai-opt, 1 restore); analyzed editing commits = 1 (C2 only)
    expect(report.evolution.totalCommits).toBe(3);
    expect(report.evolution.countsByCategory.aiOpt).toBe(1);
    expect(report.evolution.countsByCategory.restore).toBe(1);
    expect(report.evolution.analyzedEditingCommitsCount).toBe(1);
    expect(report.evolution.sectionModificationFrequency.find((s) => s.sectionKey === 'summary')?.commitsTouchingSection).toBe(1);
    expect(report.evolution.sectionModificationFrequency.find((s) => s.sectionKey === 'skills')?.commitsTouchingSection).toBe(1);
    expect(report.evolution.sectionModificationFrequency.find((s) => s.sectionKey === 'experience')?.commitsTouchingSection).toBe(0);

    // JD attribution preserves deleted jd1 scalar score in Available at Submission, keeps retrospective nullable separate
    expect(report.skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.totalApplications).toBe(1);
    expect(report.skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.deletedAnalysisRecordCount).toBe(1);
    expect(
      report.skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.byAlgorithmVersion[0]?.averageScore
    ).toBe(jd1.alignmentScore);
    expect(report.skillCoverageAndAlignment.applicationJdAttribution.retrospectivePostSubmission.totalApplications).toBe(1);
    expect(
      report.skillCoverageAndAlignment.applicationJdAttribution.retrospectivePostSubmission.insufficientRequirementsCount
    ).toBe(1);

    // Unauthenticated & cross-user ownership isolation & soft-deleted resume checks
    const unauth = await fetch(`${baseUrl}/api/resumes/${resumeId}/analytics`);
    expect(unauth.status).toBe(401);

    const crossUser = await authedReq(bob, 'GET', `/api/resumes/${resumeId}/analytics`);
    expect(crossUser.status).toBe(404);

    await db.update(resumes).set({ deletedAt: new Date() }).where(eq(resumes.id, resumeId));
    const afterSoftDelete = await authedReq(alice, 'GET', `/api/resumes/${resumeId}/analytics`);
    expect(afterSoftDelete.status).toBe(404);
  });

  it('benchmarks ~200 commits and multi-application events cleanly under repeatable-read snapshot isolation', async () => {
    const auth = await registerAndLogin('bench-p9@example.com', 'Bench User');
    const createRes = await authedReq(auth, 'POST', '/api/resumes', {
      title: 'Benchmark 200 Commits',
      data: {
        personalInfo: { fullName: 'Bench User', email: 'b@example.org', headline: 'Eng' },
        summary: 'Initial',
        experience: [{ company: 'Lab', position: 'Dev', isCurrent: true, highlights: ['h0'], technologies: ['TypeScript'] }],
        skillCategories: [{ category: 'Core', skills: [{ name: 'PostgreSQL', level: 'Expert' }] }],
      },
    });
    const created = ((await createRes.json()) as {
      data: { resume: { id: string }; activeBranch: { id: string }; headCommit: { id: string } };
    }).data;
    const resumeId = created.resume.id;
    const branchId = created.activeBranch.id;
    let headId = created.headCommit.id;

    // Create 199 sequential commits directly via ResumeService (200 total commits)
    for (let i = 1; i <= 199; i++) {
      const res = await resumeService.createCommit(resumeId, branchId, auth.userId, {
        expectedHeadCommitId: headId,
        category: i % 5 === 0 ? 'ai-opt' : 'feat',
        message: `Edit #${i}`,
        data: {
          summary: `Updated summary iteration ${i}`,
          ...(i % 2 === 0
            ? {
                skillCategories: [
                  {
                    category: 'Core',
                    skills: [
                      { name: 'PostgreSQL', level: 'Expert' },
                      { name: `Skill-${i % 12}`, level: 'Proficient' },
                    ],
                  },
                ],
              }
            : {}),
        },
      });
      headId = res.commit.id;
    }

    // Create 20 applications with transitions
    for (let a = 1; a <= 20; a++) {
      const app = await applicationService.createApplication(auth.userId, resumeId, {
        company: `Company ${a}`,
        jobTitle: 'Engineer',
        status: 'applied',
        branchId,
        commitId: headId,
        notes: '',
      });
      if (a % 2 === 0) {
        const s1 = await applicationService.transitionApplication(auth.userId, resumeId, app.id, {
          expectedVersion: app.version,
          toStatus: 'interview',
          note: '',
          isCorrection: false,
        });
        if (a % 4 === 0) {
          await applicationService.transitionApplication(auth.userId, resumeId, app.id, {
            expectedVersion: s1.version,
            toStatus: 'offer',
            note: '',
            isCorrection: false,
          });
        }
      }
    }

    const t0 = performance.now();
    const res = await authedReq(auth, 'GET', `/api/resumes/${resumeId}/analytics`);
    const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
    expect(res.status).toBe(200);
    const report = ((await res.json()) as { data: ResumeAnalyticsReportDto }).data;

    expect(report.reportCompleteness.totalCommits).toBe(200);
    expect(report.reportCompleteness.isComplete).toBe(true);
    expect(report.funnel.submittedTotalCount).toBe(20);
    expect(report.funnel.sampleSizeStatus).toBe('observed');
    expect(report.evolution.analyzedEditingCommitsCount).toBe(199);

    console.info(
      JSON.stringify({
        benchmark: 'phase9_200_commits_20_apps',
        totalCommits: report.reportCompleteness.totalCommits,
        submittedApps: report.funnel.submittedTotalCount,
        elapsedMs,
      })
    );
  });

  it('keeps renamed branch UUIDs unified, isolates duplicate detached branch names safely, and holds consistent repeatable-read snapshots during concurrent writes', async () => {
    const auth = await registerAndLogin('rename-race@example.com', 'Rename Race');
    const rRes = await authedReq(auth, 'POST', '/api/resumes', {
      title: 'Branch Continuity Test',
      data: {
        personalInfo: { fullName: 'Rename Race', email: 'r@example.org', headline: 'Eng' },
        summary: 'Root summary',
      },
    });
    const created = ((await rRes.json()) as {
      data: { resume: { id: string }; activeBranch: { id: string }; headCommit: { id: string } };
    }).data;
    const resumeId = created.resume.id;
    const mainId = created.activeBranch.id;
    const c1Id = created.headCommit.id;

    // App A submitted on main before main is renamed
    await applicationService.createApplication(auth.userId, resumeId, {
      company: 'BeforeRename Co',
      jobTitle: 'Eng',
      status: 'applied',
      branchId: mainId,
      commitId: c1Id,
      notes: '',
    });

    // Rename main branch row and submit App B on the renamed branch UUID
    await db
      .update(branches)
      .set({ name: 'core-systems', displayName: 'Core Systems Renamed' })
      .where(eq(branches.id, mainId));

    await applicationService.createApplication(auth.userId, resumeId, {
      company: 'AfterRename Co',
      jobTitle: 'Eng',
      status: 'applied',
      branchId: mainId,
      commitId: c1Id,
      notes: '',
    });

    // Two distinct deleted branches that happened to use the name "temp-tailor"
    for (const label of ['first', 'second']) {
      const tempBr = await resumeService.createBranch(resumeId, auth.userId, {
        name: 'temp-tailor',
        displayName: `Temp Tailor (${label})`,
        sourceCommitId: c1Id,
      });
      await applicationService.createApplication(auth.userId, resumeId, {
        company: `Detached ${label}`,
        jobTitle: 'Eng',
        status: 'applied',
        branchId: tempBr.id,
        commitId: c1Id,
        notes: '',
      });
      await db.delete(branches).where(eq(branches.id, tempBr.id));
    }

    // Concurrent analytics read + new application write must never tear or mix pre/post state
    const [concurrentReport, writeOutcome] = await Promise.all([
      analyticsService.getResumeAnalytics(auth.userId, resumeId),
      applicationService.createApplication(auth.userId, resumeId, {
        company: 'Concurrent Co',
        jobTitle: 'Eng',
        status: 'applied',
        branchId: null, // intentionally branchless
        commitId: c1Id,
        notes: '',
      }),
    ]);

    expect(writeOutcome.id).toBeTruthy();
    // Inside the repeatable-read snapshot, totalSubmittedApplications equals bucket sum cleanly (4 or 5 depending on commit order, NEVER mismatched)
    const bucketSum = concurrentReport.branchOutcomes.buckets.reduce(
      (acc, b) => acc + b.submittedCount,
      0
    );
    expect(concurrentReport.branchOutcomes.totalSubmittedApplications).toBe(bucketSum);
    expect(concurrentReport.funnel.submittedTotalCount).toBe(bucketSum);

    // Final read sees all 5: 2 under renamed mainId UUID, 2 combined into single detached_historical_branch bucket, 1 under branchless_commit
    const finalReport = await analyticsService.getResumeAnalytics(auth.userId, resumeId);
    expect(finalReport.branchOutcomes.totalSubmittedApplications).toBe(5);
    const activeBucket = finalReport.branchOutcomes.buckets.find((b) => b.branchId === mainId);
    expect(activeBucket?.submittedCount).toBe(2);
    expect(activeBucket?.branchName).toBe('core-systems');
    const detachedBucket = finalReport.branchOutcomes.buckets.find(
      (b) => b.kind === 'detached_historical_branch'
    );
    expect(detachedBucket?.submittedCount).toBe(2);
    expect(detachedBucket?.observedHistoricalBranchNames).toEqual(['temp-tailor']);
    const branchlessBucket = finalReport.branchOutcomes.buckets.find(
      (b) => b.kind === 'branchless_commit'
    );
    expect(branchlessBucket?.submittedCount).toBe(1);
  });
});

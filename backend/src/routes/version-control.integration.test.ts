import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { branches, commits, commitParents } from '../db/schema';

const { pool, db } = createTestDb();

describe('Phase 4 Version Control Real PostgreSQL & Optimistic Concurrency Integration', () => {
  const testEnv = parseEnv({
    NODE_ENV: 'test',
    CORS_ORIGIN: 'http://localhost:5173',
  });

  const passwordSvc = new PasswordService();
  const sessionSvc = new SessionService(db);
  const authSvc = new AuthService(db, passwordSvc, sessionSvc);
  const resumeSvc = new ResumeService(db);

  const app = createApp(testEnv, {
    authService: authSvc,
    sessionService: sessionSvc,
    resumeService: resumeSvc,
  });

  beforeAll(async () => {
    await pool.query('SELECT 1');
  });

  beforeEach(async () => {
    await cleanTestDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function registerUser(email: string, fullName: string) {
    const reg = await request(app).post('/api/auth/register').send({
      email,
      fullName,
      password: 'CorrectHorseBatteryStaple123!',
    });
    expect(reg.status).toBe(201);
    const cookie = (reg.headers['set-cookie'] as string[])[0].split(';')[0];
    return {
      cookie,
      csrf: reg.body.data.csrfToken as string,
      userId: reg.body.data.user.id as string,
    };
  }

  it('supports commits, UUID preservation, optimistic concurrency race, branches, history, structural diff, restore, and isolation', async () => {
    const alice = await registerUser('alice.vc@example.com', 'Alice VC');
    const bob = await registerUser('bob.vc@example.com', 'Bob VC');

    // 1. Create resume (root commit C1 on main branch)
    const createRes = await request(app)
      .post('/api/resumes')
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        title: 'Alice Core Systems',
        initialCommitMessage: 'Root snapshot',
        data: {
          personalInfo: { fullName: 'Alice VC', headline: 'Systems Engineer' },
          summary: 'Original summary.',
          experience: [
            {
              company: 'AcmeDB',
              position: 'Engineer',
              highlights: ['Maintained index engine'],
              technologies: ['Rust'],
            },
          ],
          projects: [
            {
              name: 'MiniKV',
              tagline: 'Embedded store',
              technologies: ['Go'],
            },
          ],
        },
      });
    expect(createRes.status).toBe(201);

    const resumeId = createRes.body.data.resume.id as string;
    const mainBranchId = createRes.body.data.activeBranch.id as string;
    const c1 = createRes.body.data.headCommit;
    const c1Id = c1.id as string;
    const existingExpId = c1.snapshot.experience[0].id as string;

    // 2. Reject invalid unknown entity ID & forbidden merge category cleanly
    const badCategoryRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c1Id,
        message: 'Forbidden merge category',
        category: 'merge',
        data: { summary: 'Attempt merge' },
      });
    expect(badCategoryRes.status).toBe(400);

    const unknownIdRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c1Id,
        message: 'Unknown entity id',
        category: 'feat',
        data: {
          experience: [
            {
              id: '99999999-9999-4999-8999-999999999999',
              company: 'Fake',
              position: 'Fake',
            },
          ],
        },
      });
    expect(unknownIdRes.status).toBe(400);

    // 3. Concurrent commit race from expectedHeadCommitId === c1Id -> exactly 1 succeeds (201), 1 conflicts (409 STALE_HEAD)
    const [raceA, raceB] = await Promise.all([
      request(app)
        .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          expectedHeadCommitId: c1Id,
          message: 'Commit A wins race',
          category: 'feat',
          data: {
            summary: 'Updated in commit A (winner)',
            experience: [
              {
                id: existingExpId,
                company: 'AcmeDB',
                position: 'Senior Engineer',
                highlights: ['Maintained index engine', 'Reduced latency by 35%'],
              },
              {
                // Omit id -> backend assigns new UUID
                company: 'BetaCloud',
                position: 'Staff Systems Engineer',
                highlights: ['Designed multi-region scheduler'],
                technologies: ['Go'],
              },
            ],
          },
        }),
      request(app)
        .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          expectedHeadCommitId: c1Id,
          message: 'Commit B collides',
          category: 'fix',
          data: {
            summary: 'Conflicting commit B',
          },
        }),
    ]);

    const raceStatuses = [raceA.status, raceB.status].sort();
    expect(raceStatuses).toEqual([201, 409]);

    const winner = raceA.status === 201 ? raceA : raceB;
    const loser = raceA.status === 409 ? raceA : raceB;
    const c2 = winner.body.data.commit;
    const c2Id = c2.id as string;

    expect(loser.body.error.code).toBe('STALE_HEAD');
    expect(loser.body.error.details.actualHeadCommitId).toBe(c2Id);

    // Verify no orphan commits leaked into DB from the losing transaction
    const allMainCommits = await db.select().from(commits).where(eq(commits.resumeId, resumeId));
    expect(allMainCommits).toHaveLength(2);

    // Verify existing entity UUID preserved & new entity received backend UUID
    if (winner === raceA) {
      expect(c2.snapshot.experience[0].id).toBe(existingExpId);
      expect(c2.snapshot.experience[1].id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(c2.snapshot.experience[1].id).not.toBe(existingExpId);
    }

    // Verify parent edge and branch head in DB, plus C1 immutability
    const parentEdges = await db.select().from(commitParents).where(eq(commitParents.commitId, c2Id));
    expect(parentEdges).toHaveLength(1);
    expect(parentEdges[0].parentCommitId).toBe(c1Id);

    const [storedC1] = await db.select().from(commits).where(eq(commits.id, c1Id));
    expect(storedC1.snapshot.summary).toBe('Original summary.');

    // Sequential stale-head request fails cleanly
    const seqStale = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c1Id,
        message: 'Outdated parent',
        category: 'fix',
        data: { summary: 'Should fail' },
      });
    expect(seqStale.status).toBe(409);
    expect(seqStale.body.error.code).toBe('STALE_HEAD');

    // 4. Create new branch forked from historical root commit C1
    const branchRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        name: 'ai-infra',
        displayName: 'AI Infrastructure',
        sourceCommitId: c1Id,
        color: '#264634',
        description: 'Specialized GPU orchestration branch',
      });
    expect(branchRes.status).toBe(201);
    const aiBranchId = branchRes.body.data.id as string;
    expect(branchRes.body.data.headCommitId).toBe(c1Id);

    // Duplicate branch name -> 409 BRANCH_ALREADY_EXISTS
    const dupBranch = await request(app)
      .post(`/api/resumes/${resumeId}/branches`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        name: 'ai-infra',
        displayName: 'Duplicate',
        sourceCommitId: c1Id,
      });
    expect(dupBranch.status).toBe(409);
    expect(dupBranch.body.error.code).toBe('BRANCH_ALREADY_EXISTS');

    // Commit C3 onto ai-infra branch
    const c3Res = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${aiBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c1Id,
        message: 'Focus on GPU inference kernels',
        category: 'ai-opt',
        data: {
          summary: 'AI Systems Engineer focusing on Triton and CUDA serving.',
          personalInfo: { headline: 'Staff AI Systems Engineer' },
        },
      });
    expect(c3Res.status).toBe(201);
    const c3Id = c3Res.body.data.commit.id as string;

    // 5. Switch branch via GET /api/resumes/:id?branchId=aiBranchId
    const switchedRes = await request(app)
      .get(`/api/resumes/${resumeId}?branchId=${aiBranchId}`)
      .set('Cookie', alice.cookie);
    expect(switchedRes.status).toBe(200);
    expect(switchedRes.body.data.activeBranch.id).toBe(aiBranchId);
    expect(switchedRes.body.data.headCommit.id).toBe(c3Id);
    expect(switchedRes.body.data.branches).toHaveLength(2);

    // 6. Inspect history DAG and individual commit
    const histRes = await request(app)
      .get(`/api/resumes/${resumeId}/history`)
      .set('Cookie', alice.cookie);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.rootCommitId).toBe(c1Id);
    expect(histRes.body.data.commits).toHaveLength(3);

    const commitRes = await request(app)
      .get(`/api/resumes/${resumeId}/commits/${c1Id}`)
      .set('Cookie', alice.cookie);
    expect(commitRes.status).toBe(200);
    expect(commitRes.body.data.snapshot.summary).toBe('Original summary.');

    // 7. Structural diff across diverged branches (main head C2 vs ai-infra head C3)
    const diffRes = await request(app)
      .get(`/api/resumes/${resumeId}/diff?from=${c1Id}&to=${c3Id}`)
      .set('Cookie', alice.cookie);
    expect(diffRes.status).toBe(200);
    expect(diffRes.body.data.fromBranchName).toBe('main');
    expect(diffRes.body.data.toBranchName).toBe('ai-infra');
    expect(diffRes.body.data.level3Attributes.some((a: { attributeName: string }) => a.attributeName === 'Summary Text')).toBe(
      true
    );

    // 8. Restore historical C1 onto ai-infra branch as new forward restore commit C4
    const restoreRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${aiBranchId}/restore/${c1Id}`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c3Id,
        message: 'Revert ai-infra back to clean C1 baseline',
      });
    expect(restoreRes.status).toBe(201);
    const c4 = restoreRes.body.data.commit;
    expect(c4.category).toBe('restore');
    expect(c4.parentCommitIds).toEqual([c3Id]);
    expect(c4.snapshot.summary).toBe('Original summary.');

    const [updatedAiBranch] = await db
      .select()
      .from(branches)
      .where(eq(branches.id, aiBranchId));
    expect(updatedAiBranch.headCommitId).toBe(c4.id);

    // 9. Multi-user isolation: Bob gets 404 on every Alice version-control endpoint
    const bobHist = await request(app)
      .get(`/api/resumes/${resumeId}/history`)
      .set('Cookie', bob.cookie);
    expect(bobHist.status).toBe(404);

    const bobCommit = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
      .set('Cookie', bob.cookie)
      .set(testEnv.CSRF_HEADER_NAME, bob.csrf)
      .send({
        expectedHeadCommitId: c2Id,
        message: 'Hijack',
        category: 'fix',
        data: { summary: 'Owned by Bob' },
      });
    expect(bobCommit.status).toBe(404);

    const bobDiff = await request(app)
      .get(`/api/resumes/${resumeId}/diff?from=${c1Id}&to=${c2Id}`)
      .set('Cookie', bob.cookie);
    expect(bobDiff.status).toBe(404);

    // 10. Concurrent commits on TWO INDEPENDENT branches both succeed (201), restore stale head -> 409 STALE_HEAD, and same-user cross-resume refs fail (404)
    const [indepMain, indepAi] = await Promise.all([
      request(app)
        .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          expectedHeadCommitId: c2Id,
          message: 'Concurrent independent main commit',
          category: 'feat',
          data: {
            // Omit MiniKV from projects to prove deletion removes it cleanly from new snapshot
            projects: [],
          },
        }),
      request(app)
        .post(`/api/resumes/${resumeId}/branches/${aiBranchId}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          expectedHeadCommitId: c4.id,
          message: 'Concurrent independent ai-infra commit',
          category: 'refactor',
          data: { summary: 'Updated on ai-infra concurrently with main' },
        }),
    ]);
    expect(indepMain.status).toBe(201);
    expect(indepAi.status).toBe(201);
    expect(indepMain.body.data.commit.snapshot.projects).toHaveLength(0);
    // C1 snapshot still keeps MiniKV intact
    const c1AfterDelete = await request(app)
      .get(`/api/resumes/${resumeId}/commits/${c1Id}`)
      .set('Cookie', alice.cookie);
    expect(c1AfterDelete.body.data.snapshot.projects).toHaveLength(1);

    // Restore rejects stale expectedHeadCommitId with exact expected & actual HEADs
    const staleRestore = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${aiBranchId}/restore/${c1Id}`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ expectedHeadCommitId: c3Id });
    expect(staleRestore.status).toBe(409);
    expect(staleRestore.body.error.code).toBe('STALE_HEAD');
    expect(staleRestore.body.error.details.expectedHeadCommitId).toBe(c3Id);
    expect(staleRestore.body.error.details.actualHeadCommitId).toBe(indepAi.body.data.commit.id);

    // Same-user cross-resume isolation: create Resume B for Alice
    const resBCreate = await request(app)
      .post('/api/resumes')
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        title: 'Alice Resume B',
        data: { personalInfo: { fullName: 'Alice VC' } },
      });
    expect(resBCreate.status).toBe(201);
    const resumeBId = resBCreate.body.data.resume.id as string;
    const branchBId = resBCreate.body.data.activeBranch.id as string;
    const commitBId = resBCreate.body.data.headCommit.id as string;

    // Cannot fork Resume B using commit from Resume A
    expect(
      (
        await request(app)
          .post(`/api/resumes/${resumeBId}/branches`)
          .set('Cookie', alice.cookie)
          .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
          .send({ name: 'cross-ref', displayName: 'Cross', sourceCommitId: c1Id })
      ).status
    ).toBe(404);

    // Cannot diff commit from Resume A against commit from Resume B
    expect(
      (
        await request(app)
          .get(`/api/resumes/${resumeBId}/diff?from=${c1Id}&to=${commitBId}`)
          .set('Cookie', alice.cookie)
      ).status
    ).toBe(404);

    // Cannot load branch from Resume B under Resume A URL
    expect(
      (
        await request(app)
          .get(`/api/resumes/${resumeId}?branchId=${branchBId}`)
          .set('Cookie', alice.cookie)
      ).status
    ).toBe(404);
  });
});

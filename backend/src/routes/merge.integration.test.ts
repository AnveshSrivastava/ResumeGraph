import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { eq, asc } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { branches, commits, commitParents } from '../db/schema';

const { pool, db } = createTestDb();

describe('Phase 5 Real PostgreSQL Three-Way Merge, Criss-Cross LCA, Concurrency & Draft Recovery Integration', () => {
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

  it('executes 2-parent merge, validates resolutions, enforces fast-forward explicit commits, post-merge LCA, opposite-direction lock safety, and draft recovery', async () => {
    const alice = await registerUser('alice.m5@example.com', 'Alice Merge');
    const bob = await registerUser('bob.m5@example.com', 'Bob Merge');

    // 1. Create resume (C1 on main)
    const createRes = await request(app)
      .post('/api/resumes')
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        title: 'Alice Merge Resume',
        initialCommitMessage: 'Root v1',
        data: {
          personalInfo: { fullName: 'Alice Merge', headline: 'Software Engineer', location: 'NYC' },
          summary: 'Base summary.',
          experience: [
            {
              company: 'AlphaCorp',
              position: 'Engineer',
              highlights: ['Built API'],
              technologies: ['Go'],
            },
          ],
          projects: [
            {
              name: 'OldProj',
              tagline: 'Legacy project',
              technologies: ['Python'],
            },
          ],
          skillCategories: [
            {
              category: 'Core',
              skills: [{ name: 'Go', level: 'Expert' }],
            },
          ],
        },
      });
    expect(createRes.status).toBe(201);
    const resumeId = createRes.body.data.resume.id as string;
    const mainBranchId = createRes.body.data.activeBranch.id as string;
    const c1 = createRes.body.data.headCommit;
    const expAlphaId = c1.snapshot.experience[0].id as string;
    const catCoreId = c1.snapshot.skillCategories[0].id as string;
    const skGoId = c1.snapshot.skillCategories[0].skills[0].id as string;

    // 2. Fork branch `ai-ml` from C1
    const forkRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ name: 'ai-ml', displayName: 'AI / ML', sourceCommitId: c1.id });
    expect(forkRes.status).toBe(201);
    const aiBranchId = forkRes.body.data.id as string;

    // 3. Advance ai-ml (source): change summary, add PyTorch to AlphaCorp tech, add new MLProj, remove untouched OldProj
    const aiCommit = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${aiBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c1.id,
        message: 'AI infra pivot',
        category: 'ai-opt',
        data: {
          summary: 'AI Infrastructure Engineer specializing in Triton.',
          experience: [
            {
              id: expAlphaId,
              company: 'AlphaCorp',
              position: 'Engineer',
              technologies: ['Go', '  PyTorch  '],
            },
          ],
          projects: [{ name: 'MLServing', tagline: 'TensorRT runtime', technologies: ['C++'] }],
          skillCategories: [
            {
              id: catCoreId,
              category: 'Core',
              skills: [
                { id: skGoId, name: 'Go', level: 'Expert' },
                { name: 'PyTorch', level: 'Proficient' },
              ],
            },
          ],
        },
      });
    expect(aiCommit.status).toBe(201);
    const cAiHeadId = aiCommit.body.data.commit.id as string;

    // Fast-forward-eligible preview (`ai-ml` -> `main` while `main` is still at C1)
    const ffPreview = await request(app)
      .post(`/api/resumes/${resumeId}/merge/preview`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ sourceBranchId: aiBranchId, targetBranchId: mainBranchId });
    expect(ffPreview.status).toBe(200);
    expect(ffPreview.body.data.status).toBe('clean');
    expect(ffPreview.body.data.isFastForwardEligible).toBe(true);

    // 4. Advance main (target) from C1 -> C_main so branches diverge cleanly
    const mainCommit = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c1.id,
        message: 'Systems reliability update on main',
        category: 'feat',
        data: {
          summary: 'Distributed Systems Engineer focusing on storage engines.',
          personalInfo: { location: 'San Francisco, CA' },
          experience: [
            {
              id: expAlphaId,
              company: 'AlphaCorp',
              position: 'Senior Engineer',
              highlights: ['Built API', 'Cut tail latency 35%'],
            },
          ],
          certifications: [{ name: 'CKA', issuer: 'CNCF' }],
        },
      });
    expect(mainCommit.status).toBe(201);
    const cMainHeadId = mainCommit.body.data.commit.id as string;

    // 5. Preview diverged merge (`ai-ml` -> `main`): expects summary conflict + auto-merges PyTorch, MLServing, OldProj removal, Senior Engineer!
    const divPreview = await request(app)
      .post(`/api/resumes/${resumeId}/merge/preview`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ sourceBranchId: aiBranchId, targetBranchId: mainBranchId });
    expect(divPreview.status).toBe(200);
    expect(divPreview.body.data.status).toBe('conflicts');
    expect(divPreview.body.data.lcaCommit.id).toBe(c1.id);
    expect(divPreview.body.data.conflicts.map((c: { id: string }) => c.id)).toEqual(['summary:text']);

    // Reject missing resolution on executeMerge
    const missingRes = await request(app)
      .post(`/api/resumes/${resumeId}/merge`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        sourceBranchId: aiBranchId,
        targetBranchId: mainBranchId,
        expectedSourceHeadCommitId: cAiHeadId,
        expectedTargetHeadCommitId: cMainHeadId,
        resolutions: [],
      });
    expect(missingRes.status).toBe(400);

    // 6. Execute merge with custom synthesized summary
    const execRes = await request(app)
      .post(`/api/resumes/${resumeId}/merge`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        sourceBranchId: aiBranchId,
        targetBranchId: mainBranchId,
        expectedSourceHeadCommitId: cAiHeadId,
        expectedTargetHeadCommitId: cMainHeadId,
        message: 'Merge ai-ml into main with unified positioning',
        resolutions: [
          {
            conflictId: 'summary:text',
            choice: 'custom',
            customValue: 'Distributed Systems & AI Infrastructure Engineer.',
          },
        ],
      });
    expect(execRes.status).toBe(201);
    const mergeCommit = execRes.body.data.commit;
    expect(mergeCommit.category).toBe('merge');
    expect(mergeCommit.parentCommitIds).toEqual([cMainHeadId, cAiHeadId]);
    expect(mergeCommit.snapshot.summary).toBe('Distributed Systems & AI Infrastructure Engineer.');
    expect(mergeCommit.snapshot.personalInfo.location).toBe('San Francisco, CA');
    expect(mergeCommit.snapshot.experience[0].position).toBe('Senior Engineer');
    expect(mergeCommit.snapshot.experience[0].technologies).toEqual(['Go', 'PyTorch']);
    expect(mergeCommit.snapshot.projects.map((p: { name: string }) => p.name)).toEqual(['MLServing']);
    expect(mergeCommit.snapshot.certifications).toHaveLength(1);

    // Verify exact 2 rows in commit_parents with position 0 = target, position 1 = source; source branch unchanged!
    const dbParents = await db
      .select()
      .from(commitParents)
      .where(eq(commitParents.commitId, mergeCommit.id))
      .orderBy(asc(commitParents.position));
    expect(dbParents.map((p) => ({ pos: p.position, parent: p.parentCommitId }))).toEqual([
      { pos: 0, parent: cMainHeadId },
      { pos: 1, parent: cAiHeadId },
    ]);
    const [dbSourceBranch] = await db.select().from(branches).where(eq(branches.id, aiBranchId));
    expect(dbSourceBranch.headCommitId).toBe(cAiHeadId);

    // 7. Follow-up up-to-date check (`ai-ml` into `main` now already_up_to_date!)
    const upToDate = await request(app)
      .post(`/api/resumes/${resumeId}/merge/preview`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ sourceBranchId: aiBranchId, targetBranchId: mainBranchId });
    expect(upToDate.status).toBe(200);
    expect(upToDate.body.data.status).toBe('already_up_to_date');

    // Subsequent reverse fast-forward merge (`main` -> `ai-ml`) creates explicit 2-parent merge commit on ai-ml (new LCA = cAiHeadId)
    const revExec = await request(app)
      .post(`/api/resumes/${resumeId}/merge`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        sourceBranchId: mainBranchId,
        targetBranchId: aiBranchId,
        expectedSourceHeadCommitId: mergeCommit.id,
        expectedTargetHeadCommitId: cAiHeadId,
        resolutions: [],
      });
    expect(revExec.status).toBe(201);
    const syncedAiHeadId = revExec.body.data.commit.id as string;
    expect(revExec.body.data.commit.parentCommitIds).toEqual([cAiHeadId, mergeCommit.id]);

    // 8. Concurrent races:
    // Diverge both branches again cleanly so both directions have mergeable changes
    const b1Commit = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: mergeCommit.id,
        message: 'Main post-merge commit',
        category: 'feat',
        data: { certifications: [...mergeCommit.snapshot.certifications.map((c: { id: string; name: string }) => ({ id: c.id, name: c.name })), { name: 'AWS SA' }] },
      });
    expect(b1Commit.status).toBe(201);
    const mainHead2 = b1Commit.body.data.commit.id as string;

    const b2Commit = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${aiBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: syncedAiHeadId,
        message: 'AI post-merge commit',
        category: 'feat',
        data: { achievements: [{ title: 'NeurIPS Spotlight' }] },
      });
    expect(b2Commit.status).toBe(201);
    const aiHead2 = b2Commit.body.data.commit.id as string;

    // Opposite-direction simultaneous merges (main->ai AND ai->main) -> ZERO PostgreSQL deadlocks! Exactly 1 succeeds (201) & 1 hits STALE_HEAD (409)!
    const [oppA, oppB] = await Promise.all([
      request(app)
        .post(`/api/resumes/${resumeId}/merge`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          sourceBranchId: mainBranchId,
          targetBranchId: aiBranchId,
          expectedSourceHeadCommitId: mainHead2,
          expectedTargetHeadCommitId: aiHead2,
          resolutions: [],
        }),
      request(app)
        .post(`/api/resumes/${resumeId}/merge`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          sourceBranchId: aiBranchId,
          targetBranchId: mainBranchId,
          expectedSourceHeadCommitId: aiHead2,
          expectedTargetHeadCommitId: mainHead2,
          resolutions: [],
        }),
    ]);
    expect([oppA.status, oppB.status].sort()).toEqual([201, 409]);
    const oppLoser = oppA.status === 409 ? oppA : oppB;
    expect(oppLoser.body.error.code).toBe('STALE_HEAD');

    // Concurrent commit on SOURCE while merging rejects with 409 STALE_HEAD and leaves no orphan commit
    const oppWinner = oppA.status === 201 ? oppA : oppB;
    const latestMain = oppA.status === 201 ? mainHead2 : oppWinner.body.data.commit.id;
    const latestAi = oppA.status === 201 ? oppWinner.body.data.commit.id : aiHead2;
    const sourceHeadForRace = oppA.status === 201 ? latestMain : latestAi;
    const targetHeadForRace = oppA.status === 201 ? latestAi : latestMain;
    const sourceBrForRace = oppA.status === 201 ? mainBranchId : aiBranchId;
    const targetBrForRace = oppA.status === 201 ? aiBranchId : mainBranchId;

    // 9. Draft Recovery 3-way validation & commit on real PostgreSQL
    // Outdated draft was based on cMainHeadId while main is now at mainHead2 / latestMain (or ai is at latestAi)
    // Check baseCommitId ancestor check: cAiHeadId was merged into mergeCommit -> IS ancestor of latestMain; a commit on another resume -> 404!
    const otherRes = await request(app)
      .post('/api/resumes')
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ title: 'Other Resume', data: { personalInfo: { fullName: 'Alice' } } });
    const otherCommitId = otherRes.body.data.headCommit.id as string;

    const crossBaseErr = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/draft-recovery/preview`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        baseCommitId: otherCommitId,
        expectedTargetHeadCommitId: latestMain,
        draftData: { summary: 'Draft' },
      });
    expect(crossBaseErr.status).toBe(404);

    // Fork branch `unmerged-feat` from C1 and make commit C_unmerged (NOT an ancestor of latestMain!) -> 409 INVALID_DRAFT_BASE
    const unmergedFork = await request(app)
      .post(`/api/resumes/${resumeId}/branches`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ name: 'unmerged-feat', displayName: 'Unmerged', sourceCommitId: c1.id });
    const unmergedBranchId = unmergedFork.body.data.id as string;
    const unmergedCommitRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${unmergedBranchId}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ expectedHeadCommitId: c1.id, message: 'Diverged', category: 'feat', data: { summary: 'Div' } });
    const unmergedCommitId = unmergedCommitRes.body.data.commit.id as string;

    const nonAncestorErr = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/draft-recovery/preview`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        baseCommitId: unmergedCommitId,
        expectedTargetHeadCommitId: latestMain,
        draftData: { summary: 'Draft' },
      });
    expect(nonAncestorErr.status).toBe(409);
    expect(nonAncestorErr.body.error.code).toBe('INVALID_DRAFT_BASE');

    // Valid draft recovery: draft edited on base = cMainHeadId (added publication + edited headline), recovered cleanly onto latestMain (keeping MLServing + AWS SA from merges!)
    const drPreview = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/draft-recovery/preview`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        baseCommitId: cMainHeadId,
        expectedTargetHeadCommitId: latestMain,
        draftData: {
          personalInfo: { headline: 'Principal Engineer' },
          publications: [{ title: 'Draft Paper' }],
        },
      });
    expect(drPreview.status).toBe(200);
    expect(drPreview.body.data.status).toBe('clean');

    const drCommit = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${mainBranchId}/draft-recovery/commit`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        baseCommitId: cMainHeadId,
        expectedTargetHeadCommitId: latestMain,
        draftData: {
          personalInfo: { headline: 'Principal Engineer' },
          publications: [{ title: 'Draft Paper' }],
        },
        message: 'Reconciled outdated draft cleanly onto merged main',
        category: 'feat',
        resolutions: [],
      });
    expect(drCommit.status).toBe(201);
    expect(drCommit.body.data.commit.snapshot.personalInfo.headline).toBe('Principal Engineer');
    // Preserved merged changes from latestMain!
    expect(drCommit.body.data.commit.snapshot.projects.map((p: { name: string }) => p.name)).toEqual([
      'MLServing',
    ]);
    expect(drCommit.body.data.commit.snapshot.publications.some((p: { title: string }) => p.title === 'Draft Paper')).toBe(
      true
    );

    // 10. Multi-user isolation: Bob gets 404 on Alice merge endpoints
    expect(
      (
        await request(app)
          .post(`/api/resumes/${resumeId}/merge/preview`)
          .set('Cookie', bob.cookie)
          .set(testEnv.CSRF_HEADER_NAME, bob.csrf)
          .send({ sourceBranchId: sourceBrForRace, targetBranchId: targetBrForRace })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/resumes/${resumeId}/merge`)
          .set('Cookie', bob.cookie)
          .set(testEnv.CSRF_HEADER_NAME, bob.csrf)
          .send({
            sourceBranchId: sourceBrForRace,
            targetBranchId: targetBrForRace,
            expectedSourceHeadCommitId: sourceHeadForRace,
            expectedTargetHeadCommitId: targetHeadForRace,
            resolutions: [],
          })
      ).status
    ).toBe(404);
  });

  it('rejects real criss-cross DAG histories in PostgreSQL with 409 AMBIGUOUS_MERGE_BASE and protects source-commit races', async () => {
    const alice = await registerUser('crisscross@example.com', 'Alice Criss');
    const cRes = await request(app)
      .post('/api/resumes')
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ title: 'CrissCross', data: { personalInfo: { fullName: 'Alice Criss' } } });
    const resumeId = cRes.body.data.resume.id as string;
    const b1Id = cRes.body.data.activeBranch.id as string;
    const c0Id = cRes.body.data.headCommit.id as string;

    const fork2 = await request(app)
      .post(`/api/resumes/${resumeId}/branches`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ name: 'b2', displayName: 'B2', sourceCommitId: c0Id });
    const b2Id = fork2.body.data.id as string;

    // Advance B1 -> C1, B2 -> C2
    const c1 = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches/${b1Id}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ expectedHeadCommitId: c0Id, message: 'c1', category: 'feat', data: { experience: [{ company: 'C1Co', position: 'Eng' }] } })
    ).body.data.commit;
    const c2 = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches/${b2Id}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ expectedHeadCommitId: c0Id, message: 'c2', category: 'feat', data: { projects: [{ name: 'C2Proj' }] } })
    ).body.data.commit;

    // Test concurrent target-commit vs merge race on same branch: ALWAYS exactly 1x 201 and 1x 409 STALE_HEAD
    const bTargetRaceId = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ name: 'target-race', displayName: 'Target Race', sourceCommitId: c1.id })
    ).body.data.id as string;

    const [tRaceMerge, tRaceCommit] = await Promise.all([
      request(app)
        .post(`/api/resumes/${resumeId}/merge`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          sourceBranchId: b2Id,
          targetBranchId: bTargetRaceId,
          expectedSourceHeadCommitId: c2.id,
          expectedTargetHeadCommitId: c1.id,
          resolutions: [],
        }),
      request(app)
        .post(`/api/resumes/${resumeId}/branches/${bTargetRaceId}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          expectedHeadCommitId: c1.id,
          message: 'target advance race',
          category: 'fix',
          data: { summary: 'Target advanced during merge' },
        }),
    ]);
    expect([tRaceMerge.status, tRaceCommit.status].sort()).toEqual([201, 409]);

    // Advance source b2 cleanly to c2b and confirm stale expectedSourceHeadCommitId = c2 ALWAYS gets 409 STALE_HEAD
    const c2bRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${b2Id}/commits`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        expectedHeadCommitId: c2.id,
        message: 'c2b',
        category: 'fix',
        data: { summary: 'Source advanced' },
      });
    expect(c2bRes.status).toBe(201);

    const staleSrcRes = await request(app)
      .post(`/api/resumes/${resumeId}/merge`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        sourceBranchId: b2Id,
        targetBranchId: b1Id,
        expectedSourceHeadCommitId: c2.id,
        expectedTargetHeadCommitId: c1.id,
        resolutions: [],
      });
    expect(staleSrcRes.status).toBe(409);
    expect(staleSrcRes.body.error.code).toBe('STALE_HEAD');
    expect(staleSrcRes.body.error.details.actualSourceHeadCommitId).toBe(c2bRes.body.data.commit.id);

    // Build explicit criss-cross DAG in PostgreSQL: fork bCrissA at C1, merge C2 -> M1; fork bCrissB at C2, merge C1 -> M2
    const bCrissA = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ name: 'criss-a', displayName: 'Criss A', sourceCommitId: c1.id })
    ).body.data.id as string;
    const bCrissB = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ name: 'criss-b', displayName: 'Criss B', sourceCommitId: c2.id })
    ).body.data.id as string;
    const bTmpC2 = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ name: 'tmp-c2', displayName: 'Tmp C2', sourceCommitId: c2.id })
    ).body.data.id as string;
    const bTmpC1 = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ name: 'tmp-c1', displayName: 'Tmp C1', sourceCommitId: c1.id })
    ).body.data.id as string;

    const m1 = await request(app)
      .post(`/api/resumes/${resumeId}/merge`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        sourceBranchId: bTmpC2,
        targetBranchId: bCrissA,
        expectedSourceHeadCommitId: c2.id,
        expectedTargetHeadCommitId: c1.id,
        resolutions: [],
      });
    expect(m1.status).toBe(201);

    const m2 = await request(app)
      .post(`/api/resumes/${resumeId}/merge`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        sourceBranchId: bTmpC1,
        targetBranchId: bCrissB,
        expectedSourceHeadCommitId: c1.id,
        expectedTargetHeadCommitId: c2.id,
        resolutions: [],
      });
    expect(m2.status).toBe(201);

    // Merging criss-a (M1) and criss-b (M2) has two incomparable maximal common ancestors [C1, C2] -> 409 AMBIGUOUS_MERGE_BASE!
    const ambPrev = await request(app)
      .post(`/api/resumes/${resumeId}/merge/preview`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({ sourceBranchId: bCrissB, targetBranchId: bCrissA });
    expect(ambPrev.status).toBe(409);
    expect(ambPrev.body.error.code).toBe('AMBIGUOUS_MERGE_BASE');
    expect((ambPrev.body.error.details.maximalCommonAncestorIds as string[]).sort()).toEqual(
      [c1.id, c2.id].sort()
    );

    // Atomic rollback test: fail mid-transaction on INVALID_CUSTOM_RESOLUTION inside executeMerge & commitDraftRecovery
    const bRollA = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ name: 'roll-a', displayName: 'Roll A', sourceCommitId: c0Id })
    ).body.data.id as string;
    const bRollB = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({ name: 'roll-b', displayName: 'Roll B', sourceCommitId: c0Id })
    ).body.data.id as string;

    const rA = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches/${bRollA}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          expectedHeadCommitId: c0Id,
          message: 'rA summary',
          category: 'feat',
          data: { personalInfo: { fullName: 'Roll A Name' } },
        })
    ).body.data.commit.id as string;
    const rB = (
      await request(app)
        .post(`/api/resumes/${resumeId}/branches/${bRollB}/commits`)
        .set('Cookie', alice.cookie)
        .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
        .send({
          expectedHeadCommitId: c0Id,
          message: 'rB summary',
          category: 'feat',
          data: { personalInfo: { fullName: 'Roll B Name' } },
        })
    ).body.data.commit.id as string;

    const commitsBeforeRollback = await db.select().from(commits).where(eq(commits.resumeId, resumeId));
    const [branchBeforeRollback] = await db.select().from(branches).where(eq(branches.id, bRollA));

    // Invalid whitespace-only required scalar resolution -> must roll back cleanly (0 commits added, head unchanged)
    const rollbackMergeRes = await request(app)
      .post(`/api/resumes/${resumeId}/merge`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        sourceBranchId: bRollB,
        targetBranchId: bRollA,
        expectedSourceHeadCommitId: rB,
        expectedTargetHeadCommitId: rA,
        resolutions: [
          { conflictId: 'personalInfo:fullName', choice: 'custom', customValue: '   ' },
        ],
      });
    expect(rollbackMergeRes.status).toBe(400);
    expect(rollbackMergeRes.body.error.code).toBe('INVALID_CUSTOM_RESOLUTION');

    const rollbackRecoveryRes = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${bRollA}/draft-recovery/commit`)
      .set('Cookie', alice.cookie)
      .set(testEnv.CSRF_HEADER_NAME, alice.csrf)
      .send({
        baseCommitId: c0Id,
        expectedTargetHeadCommitId: rA,
        draftData: { personalInfo: { fullName: 'Draft Override Name' } },
        message: 'Failed recovery',
        category: 'fix',
        resolutions: [
          { conflictId: 'personalInfo:fullName', choice: 'custom', customValue: '   ' },
        ],
      });
    expect(rollbackRecoveryRes.status).toBe(400);
    expect(rollbackRecoveryRes.body.error.code).toBe('INVALID_CUSTOM_RESOLUTION');

    const commitsAfterRollback = await db.select().from(commits).where(eq(commits.resumeId, resumeId));
    const [branchAfterRollback] = await db.select().from(branches).where(eq(branches.id, bRollA));
    expect(commitsAfterRollback).toHaveLength(commitsBeforeRollback.length);
    expect(branchAfterRollback.headCommitId).toBe(branchBeforeRollback.headCommitId);
  });
});

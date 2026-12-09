import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { env } from '../config/env';
import { sessionService } from '../services/auth/session.service';
import { resumeService } from '../services/resume.service';
import { jdAnalysisService } from '../services/jdAnalysis.service';
import { CORE_SECTION_KEYS, ResumeWithGraph } from '../types/resume';

describe('Resume API Endpoints', () => {
  const app = createApp();
  const userId = '11111111-1111-4111-8111-111111111111';
  const resumeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const csrfToken = 'test-csrf-token-123';
  const sessionCookie = `${env.COOKIE_NAME}=test-opaque-session-token-123456`;

  const mockGraph: ResumeWithGraph = {
    resume: {
      id: resumeId,
      userId,
      title: 'Software Engineer Resume',
      defaultBranchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    branches: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        resumeId,
        name: 'main',
        displayName: 'Main',
        color: '#121212',
        description: 'Canonical main branch',
        headCommitId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        isDefault: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    activeBranch: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      resumeId,
      name: 'main',
      displayName: 'Main',
      color: '#121212',
      description: 'Canonical main branch',
      headCommitId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      isDefault: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    headCommit: {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      resumeId,
      branchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      parentCommitIds: [],
      message: 'Initial commit',
      category: 'initial',
      schemaVersion: 2,
      snapshot: {
        schemaVersion: 2,
        personalInfo: { fullName: 'Alex Rivera' },
        summary: 'Experienced developer',
        links: [],
        education: [],
        experience: [],
        projects: [],
        skillCategories: [],
        certifications: [],
        achievements: [],
        publications: [],
        customSections: [],
        sectionOrder: [...CORE_SECTION_KEYS],
        visibleSections: {},
      },
      createdAt: new Date(),
    },
  };

  function mockValidSession() {
    vi.spyOn(sessionService, 'validateSession').mockResolvedValue({
      user: { id: userId, email: 'alex@example.com', fullName: 'Alex Rivera' },
      session: {
        idHash: 'a'.repeat(64),
        csrfToken,
        expiresAt: new Date(Date.now() + 3600_000),
        createdAt: new Date(),
      },
      slid: false,
    });
  }

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unauthenticated requests and ignores spoofed x-user-id header', async () => {
    const res1 = await request(app)
      .post('/api/resumes')
      .set('x-user-id', userId)
      .send({ title: 'Test', data: { personalInfo: { fullName: 'Alex' } } });
    expect(res1.status).toBe(401);

    const res2 = await request(app).get('/api/resumes').set('x-user-id', userId);
    expect(res2.status).toBe(401);

    const res3 = await request(app).get(`/api/resumes/${resumeId}`).set('x-user-id', userId);
    expect(res3.status).toBe(401);

    const res4 = await request(app).delete(`/api/resumes/${resumeId}`).set('x-user-id', userId);
    expect(res4.status).toBe(401);
  });

  it('POST /api/resumes creates a resume graph and returns 201 Created', async () => {
    mockValidSession();
    vi.spyOn(resumeService, 'createResume').mockResolvedValueOnce(mockGraph);

    const res = await request(app)
      .post('/api/resumes')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({
        title: 'Software Engineer Resume',
        data: { personalInfo: { fullName: 'Alex Rivera' } },
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.resume.id).toBe(resumeId);
    expect(res.body.data.activeBranch.name).toBe('main');
  });

  it('POST /api/resumes returns 400 when client supplies entity id', async () => {
    mockValidSession();

    const res = await request(app)
      .post('/api/resumes')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({
        title: 'Bad Resume',
        data: {
          personalInfo: { fullName: 'Alex Rivera' },
          projects: [{ id: 'client-id', name: 'Project' }],
        },
      });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/resumes lists user resumes', async () => {
    mockValidSession();
    vi.spyOn(resumeService, 'listResumes').mockResolvedValueOnce([mockGraph.resume]);

    const res = await request(app).get('/api/resumes').set('Cookie', sessionCookie);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(resumeId);
  });

  it('GET /api/resumes/:id returns 200 when found and 404 when missing for valid UUID', async () => {
    mockValidSession();
    vi.spyOn(resumeService, 'getResumeById').mockResolvedValueOnce(mockGraph);
    const okRes = await request(app).get(`/api/resumes/${resumeId}`).set('Cookie', sessionCookie);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.headCommit.schemaVersion).toBe(2);

    vi.spyOn(resumeService, 'getResumeById').mockResolvedValueOnce(null);
    const missingRes = await request(app)
      .get('/api/resumes/22222222-2222-4222-8222-222222222222')
      .set('Cookie', sessionCookie);
    expect(missingRes.status).toBe(404);
  });

  it('GET /api/resumes/:id and DELETE /api/resumes/:id return 400 on malformed UUID', async () => {
    mockValidSession();
    const getBad = await request(app).get('/api/resumes/not-a-uuid').set('Cookie', sessionCookie);
    expect(getBad.status).toBe(400);
    expect(getBad.body.error.code).toBe('VALIDATION_ERROR');

    const delBad = await request(app)
      .delete('/api/resumes/not-a-uuid')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken);
    expect(delBad.status).toBe(400);
    expect(delBad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('DELETE /api/resumes/:id soft-deletes a resume', async () => {
    mockValidSession();
    vi.spyOn(resumeService, 'softDeleteResume').mockResolvedValueOnce(true);

    const res = await request(app)
      .delete(`/api/resumes/${resumeId}`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('enforces auth, CSRF, pre-DB UUID validation, and immutability across all Phase 4 version-control routes', async () => {
    const branchId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const commitId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    // Unauthenticated rejected
    expect((await request(app).get(`/api/resumes/${resumeId}/history`)).status).toBe(401);
    expect((await request(app).post(`/api/resumes/${resumeId}/branches`).send({})).status).toBe(401);

    mockValidSession();
    const histSpy = vi.spyOn(resumeService, 'getResumeHistory');
    const branchSpy = vi.spyOn(resumeService, 'createBranch');
    const commitSpy = vi.spyOn(resumeService, 'createCommit');
    const restoreSpy = vi.spyOn(resumeService, 'restoreCommit');
    const diffSpy = vi.spyOn(resumeService, 'diffCommits');

    // Missing CSRF on unsafe endpoints rejected (403) before reaching service
    const noCsrfCommit = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${branchId}/commits`)
      .set('Cookie', sessionCookie)
      .send({});
    expect(noCsrfCommit.status).toBe(403);
    expect(commitSpy).not.toHaveBeenCalled();

    // Malformed UUID params rejected (400 VALIDATION_ERROR) before DB/service queries
    const badHist = await request(app).get('/api/resumes/bad-uuid/history').set('Cookie', sessionCookie);
    expect(badHist.status).toBe(400);
    expect(histSpy).not.toHaveBeenCalled();

    const badCommitParam = await request(app)
      .get(`/api/resumes/${resumeId}/commits/not-a-uuid`)
      .set('Cookie', sessionCookie);
    expect(badCommitParam.status).toBe(400);

    const badDiffQuery = await request(app)
      .get(`/api/resumes/${resumeId}/diff?from=bad&to=${commitId}`)
      .set('Cookie', sessionCookie);
    expect(badDiffQuery.status).toBe(400);
    expect(diffSpy).not.toHaveBeenCalled();

    const badBranchSlug = await request(app)
      .post(`/api/resumes/${resumeId}/branches`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({
        name: 'INVALID SLUG!',
        displayName: 'Invalid',
        sourceCommitId: commitId,
      });
    expect(badBranchSlug.status).toBe(400);
    expect(branchSpy).not.toHaveBeenCalled();

    const badRestoreBody = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${branchId}/restore/${commitId}`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({});
    expect(badRestoreBody.status).toBe(400);
    expect(restoreSpy).not.toHaveBeenCalled();

    // No endpoint permits mutating existing commit snapshots
    const patchAttempt = await request(app)
      .patch(`/api/resumes/${resumeId}/commits/${commitId}`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({ message: 'Tamper' });
    expect(patchAttempt.status).toBe(404);

    const putAttempt = await request(app)
      .put(`/api/resumes/${resumeId}/commits/${commitId}`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({ snapshot: {} });
    expect(putAttempt.status).toBe(404);
  });

  it('enforces auth, CSRF, and pre-DB Zod validation across Phase 5 merge & draft-recovery routes', async () => {
    const branchId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const commitId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    expect((await request(app).post(`/api/resumes/${resumeId}/merge/preview`).send({})).status).toBe(401);
    expect((await request(app).post(`/api/resumes/${resumeId}/merge`).send({})).status).toBe(401);

    mockValidSession();
    const previewSpy = vi.spyOn(resumeService, 'previewMerge');
    const executeSpy = vi.spyOn(resumeService, 'executeMerge');
    const draftPrevSpy = vi.spyOn(resumeService, 'previewDraftRecovery');
    const draftCommitSpy = vi.spyOn(resumeService, 'commitDraftRecovery');

    // Missing CSRF rejected 403
    expect(
      (
        await request(app)
          .post(`/api/resumes/${resumeId}/merge/preview`)
          .set('Cookie', sessionCookie)
          .send({ sourceBranchId: branchId, targetBranchId: commitId })
      ).status
    ).toBe(403);
    expect(previewSpy).not.toHaveBeenCalled();

    // Same source and target branch rejected 400
    const sameBranch = await request(app)
      .post(`/api/resumes/${resumeId}/merge/preview`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({ sourceBranchId: branchId, targetBranchId: branchId });
    expect(sameBranch.status).toBe(400);
    expect(previewSpy).not.toHaveBeenCalled();

    // Bad UUID in executeMerge rejected 400 before service
    const badExec = await request(app)
      .post('/api/resumes/bad-uuid/merge')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({});
    expect(badExec.status).toBe(400);
    expect(executeSpy).not.toHaveBeenCalled();

    // Bad category in draft recovery commit (must reject 'merge')
    const badRecovery = await request(app)
      .post(`/api/resumes/${resumeId}/branches/${branchId}/draft-recovery/commit`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({
        baseCommitId: commitId,
        expectedTargetHeadCommitId: commitId,
        draftData: { summary: 'test' },
        message: 'Recovered',
        category: 'merge',
        resolutions: [],
      });
    expect(badRecovery.status).toBe(400);
    expect(draftPrevSpy).not.toHaveBeenCalled();
    expect(draftCommitSpy).not.toHaveBeenCalled();
  });

  it('enforces auth, CSRF, and pre-DB Zod bounds across Phase 6 JD alignment routes', async () => {
    const analysisId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    expect((await request(app).get(`/api/resumes/${resumeId}/jd-analyses`)).status).toBe(401);
    expect((await request(app).post(`/api/resumes/${resumeId}/jd-analyses`).send({})).status).toBe(401);

    mockValidSession();
    const createSpy = vi.spyOn(jdAnalysisService, 'createAnalysis');
    const delSpy = vi.spyOn(jdAnalysisService, 'deleteAnalysis');

    // Missing CSRF on POST/DELETE rejected 403 before controller/DB
    expect(
      (
        await request(app)
          .post(`/api/resumes/${resumeId}/jd-analyses`)
          .set('Cookie', sessionCookie)
          .send({})
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/resumes/${resumeId}/jd-analyses/${analysisId}`)
          .set('Cookie', sessionCookie)
      ).status
    ).toBe(403);

    // Oversized jdText (>30,000 chars) rejected 400 pre-DB
    const oversized = await request(app)
      .post(`/api/resumes/${resumeId}/jd-analyses`)
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({
        targetType: 'commit',
        commitId: analysisId,
        company: 'Acme',
        jobTitle: 'Backend',
        jdText: 'x'.repeat(30005),
      });
    expect(oversized.status).toBe(400);

    // Malformed UUID analysisId rejected 400 pre-DB
    const badId = await request(app)
      .get(`/api/resumes/${resumeId}/jd-analyses/not-a-uuid`)
      .set('Cookie', sessionCookie);
    expect(badId.status).toBe(400);

    expect(createSpy).not.toHaveBeenCalled();
    expect(delSpy).not.toHaveBeenCalled();
  });
});

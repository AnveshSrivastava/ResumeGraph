import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createApp } from '../app';
import { apiRouter } from './index';
import { errorHandler } from '../middlewares/errorHandler';
import { resumeService } from '../services/resume.service';
import { CORE_SECTION_KEYS, ResumeWithGraph } from '../types/resume';

function createAuthenticatedTestApp(userId: string) {
  const testApp = express();
  testApp.use(express.json());
  testApp.use((req, _res, next) => {
    req.user = { id: userId, email: 'alex@example.com', fullName: 'Alex Rivera' };
    next();
  });
  testApp.use('/api', apiRouter);
  testApp.use(errorHandler);
  return testApp;
}

describe('Resume API Endpoints', () => {
  const unauthenticatedApp = createApp();
  const userId = '11111111-1111-4111-8111-111111111111';
  const resumeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const authedApp = createAuthenticatedTestApp(userId);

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

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unauthenticated requests and ignores spoofed x-user-id header', async () => {
    const res1 = await request(unauthenticatedApp)
      .post('/api/resumes')
      .set('x-user-id', userId)
      .send({ title: 'Test', data: { personalInfo: { fullName: 'Alex' } } });
    expect(res1.status).toBe(401);

    const res2 = await request(unauthenticatedApp).get('/api/resumes').set('x-user-id', userId);
    expect(res2.status).toBe(401);

    const res3 = await request(unauthenticatedApp).get(`/api/resumes/${resumeId}`).set('x-user-id', userId);
    expect(res3.status).toBe(401);

    const res4 = await request(unauthenticatedApp).delete(`/api/resumes/${resumeId}`).set('x-user-id', userId);
    expect(res4.status).toBe(401);
  });

  it('POST /api/resumes creates a resume graph and returns 201 Created', async () => {
    vi.spyOn(resumeService, 'createResume').mockResolvedValueOnce(mockGraph);

    const res = await request(authedApp)
      .post('/api/resumes')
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
    const res = await request(authedApp)
      .post('/api/resumes')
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
    vi.spyOn(resumeService, 'listResumes').mockResolvedValueOnce([mockGraph.resume]);

    const res = await request(authedApp).get('/api/resumes');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(resumeId);
  });

  it('GET /api/resumes/:id returns 200 when found and 404 when missing for valid UUID', async () => {
    vi.spyOn(resumeService, 'getResumeById').mockResolvedValueOnce(mockGraph);
    const okRes = await request(authedApp).get(`/api/resumes/${resumeId}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.headCommit.schemaVersion).toBe(2);

    vi.spyOn(resumeService, 'getResumeById').mockResolvedValueOnce(null);
    const missingRes = await request(authedApp).get('/api/resumes/22222222-2222-4222-8222-222222222222');
    expect(missingRes.status).toBe(404);
  });

  it('GET /api/resumes/:id and DELETE /api/resumes/:id return 400 on malformed UUID', async () => {
    const getBad = await request(authedApp).get('/api/resumes/not-a-uuid');
    expect(getBad.status).toBe(400);
    expect(getBad.body.error.code).toBe('VALIDATION_ERROR');

    const delBad = await request(authedApp).delete('/api/resumes/not-a-uuid');
    expect(delBad.status).toBe(400);
    expect(delBad.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('DELETE /api/resumes/:id soft-deletes a resume', async () => {
    vi.spyOn(resumeService, 'softDeleteResume').mockResolvedValueOnce(true);

    const res = await request(authedApp).delete(`/api/resumes/${resumeId}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

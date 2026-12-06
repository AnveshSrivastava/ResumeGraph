import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { resumeService } from '../services/resume.service';
import { CORE_SECTION_KEYS, ResumeWithGraph } from '../types/resume';

describe('Resume API Endpoints', () => {
  const app = createApp();
  const userId = 'uuuuuuuu-uuuu-uuuu-uuuu-uuuuuuuuuuuu';

  const mockGraph: ResumeWithGraph = {
    resume: {
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      userId,
      title: 'Software Engineer Resume',
      defaultBranchId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    branches: [
      {
        id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        resumeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        name: 'main',
        displayName: 'Main',
        color: '#121212',
        description: 'Canonical main branch',
        headCommitId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        isDefault: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    activeBranch: {
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      resumeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      name: 'main',
      displayName: 'Main',
      color: '#121212',
      description: 'Canonical main branch',
      headCommitId: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      isDefault: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    headCommit: {
      id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      resumeId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      branchId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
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
        skills: [],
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

  it('POST /api/resumes requires x-user-id until Phase 2 auth', async () => {
    const res = await request(app).post('/api/resumes').send({
      title: 'Test',
      data: { personalInfo: { fullName: 'Alex' } },
    });
    expect(res.status).toBe(401);
  });

  it('POST /api/resumes creates a resume graph and returns 201 Created', async () => {
    vi.spyOn(resumeService, 'createResume').mockResolvedValueOnce(mockGraph);

    const res = await request(app)
      .post('/api/resumes')
      .set('x-user-id', userId)
      .send({
        title: 'Software Engineer Resume',
        data: { personalInfo: { fullName: 'Alex Rivera' } },
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.resume.id).toBe(mockGraph.resume.id);
    expect(res.body.data.activeBranch.name).toBe('main');
  });

  it('POST /api/resumes returns 400 when client supplies entity id', async () => {
    const res = await request(app)
      .post('/api/resumes')
      .set('x-user-id', userId)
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

    const res = await request(app).get('/api/resumes').set('x-user-id', userId);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(mockGraph.resume.id);
  });

  it('GET /api/resumes/:id returns 200 OK when found and 404 when missing', async () => {
    vi.spyOn(resumeService, 'getResumeById').mockResolvedValueOnce(mockGraph);
    const okRes = await request(app)
      .get(`/api/resumes/${mockGraph.resume.id}`)
      .set('x-user-id', userId);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.headCommit.schemaVersion).toBe(2);

    vi.spyOn(resumeService, 'getResumeById').mockResolvedValueOnce(null);
    const missingRes = await request(app)
      .get('/api/resumes/non-existent-id')
      .set('x-user-id', userId);
    expect(missingRes.status).toBe(404);
  });

  it('DELETE /api/resumes/:id soft-deletes a resume', async () => {
    vi.spyOn(resumeService, 'softDeleteResume').mockResolvedValueOnce(true);

    const res = await request(app)
      .delete(`/api/resumes/${mockGraph.resume.id}`)
      .set('x-user-id', userId);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });
});

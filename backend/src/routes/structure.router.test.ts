import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { env } from '../config/env';
import { sessionService } from '../services/auth/session.service';
import { resumeStructurer } from '../services/ai/resume.structurer';
import { CORE_SECTION_KEYS, ResumeData } from '../types/resume';

describe('POST /api/resumes/structure API Endpoint', () => {
  const app = createApp();
  const csrfToken = 'test-csrf-token-structure';
  const sessionCookie = `${env.COOKIE_NAME}=test-opaque-session-token-structure`;

  const mockStructuredResume: ResumeData = {
    schemaVersion: 2,
    personalInfo: {
      fullName: 'Alex Rivera',
      headline: 'Software Engineer',
      email: 'alex@example.com',
    },
    summary: 'Full stack developer.',
    links: [],
    education: [{ id: '11111111-1111-1111-1111-111111111111', institution: 'UC Berkeley', isCurrent: false, honors: [], coursework: [] }],
    experience: [{ id: '22222222-2222-2222-2222-222222222222', company: 'TechCorp', position: 'Backend Developer', isCurrent: false, highlights: ['Built APIs'], technologies: [] }],
    projects: [{ id: '33333333-3333-3333-3333-333333333333', name: 'ResumeGraph', isCurrent: false, highlights: [], technologies: ['TypeScript'], metrics: [] }],
    skillCategories: [{ id: '44444444-4444-4444-4444-444444444444', category: 'Languages', skills: [{ id: '55555555-5555-5555-5555-555555555555', name: 'TypeScript' }] }],
    certifications: [],
    achievements: [],
    publications: [],
    customSections: [],
    sectionOrder: [...CORE_SECTION_KEYS],
    visibleSections: {},
  };

  function mockValidSession() {
    vi.spyOn(sessionService, 'validateSession').mockResolvedValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'alex@example.com',
        fullName: 'Alex Rivera',
      },
      session: {
        idHash: 'd'.repeat(64),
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

  it('rejects unauthenticated structuring requests with 401 before invoking AI', async () => {
    const aiSpy = vi.spyOn(resumeStructurer, 'structureResumeText');
    const res = await request(app)
      .post('/api/resumes/structure')
      .send({ text: 'Alex Rivera\nSoftware Engineer' });

    expect(res.status).toBe(401);
    expect(aiSpy).not.toHaveBeenCalled();
  });

  it('successfully structures raw resume text and returns 200 OK with ResumeData v2', async () => {
    mockValidSession();
    vi.spyOn(resumeStructurer, 'structureResumeText').mockResolvedValueOnce(mockStructuredResume);

    const res = await request(app)
      .post('/api/resumes/structure')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({ text: 'Alex Rivera\nSoftware Engineer' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.schemaVersion).toBe(2);
    expect(res.body.data.personalInfo.fullName).toBe('Alex Rivera');
  });

  it('returns 400 Bad Request when text field is empty', async () => {
    mockValidSession();
    const res = await request(app)
      .post('/api/resumes/structure')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({ text: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 Bad Request when request body is empty ({})', async () => {
    mockValidSession();
    const res = await request(app)
      .post('/api/resumes/structure')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

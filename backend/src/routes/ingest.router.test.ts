import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { env } from '../config/env';
import { sessionService } from '../services/auth/session.service';
import { resumeIngestionService } from '../services/resume-ingestion.service';
import { createSamplePdfBuffer, createSampleDocxBuffer } from '../test/fixtures';
import { CORE_SECTION_KEYS, ResumeWithGraph } from '../types/resume';

describe('POST /api/resumes/ingest Integration Tests', () => {
  const app = createApp();
  const userId = '11111111-1111-4111-8111-111111111111';
  const csrfToken = 'test-csrf-token-ingest';
  const sessionCookie = `${env.COOKIE_NAME}=test-opaque-session-token-ingest`;

  const mockIngestedGraph: ResumeWithGraph = {
    resume: {
      id: '12345678-1234-4234-8234-123456789abc',
      userId,
      title: 'Anvesh Srivastava Resume',
      defaultBranchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    branches: [],
    activeBranch: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      resumeId: '12345678-1234-4234-8234-123456789abc',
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
      resumeId: '12345678-1234-4234-8234-123456789abc',
      branchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      parentCommitIds: [],
      message: 'Initial commit',
      category: 'initial',
      schemaVersion: 2,
      snapshot: {
        schemaVersion: 2,
        personalInfo: { fullName: 'Anvesh Srivastava' },
        summary: 'Experienced Engineer',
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
      user: { id: userId, email: 'anvesh@example.com', fullName: 'Anvesh Srivastava' },
      session: {
        idHash: 'b'.repeat(64),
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

  it('rejects unauthenticated requests before Multer even if x-user-id header is supplied', async () => {
    const txtBuffer = Buffer.from('Plain text file content');
    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('x-user-id', userId)
      .attach('resume', txtBuffer, { filename: 'resume.txt', contentType: 'text/plain' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('successfully ingests a PDF resume and returns 201 Created', async () => {
    mockValidSession();
    vi.spyOn(resumeIngestionService, 'ingestResume').mockResolvedValueOnce(mockIngestedGraph);

    const pdfBuffer = createSamplePdfBuffer('Anvesh Srivastava - Software Engineer');

    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', pdfBuffer, { filename: 'anvesh_resume.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.resume.id).toBe(mockIngestedGraph.resume.id);
    expect(res.body.data.headCommit.schemaVersion).toBe(2);
  });

  it('successfully ingests a DOCX resume and returns 201 Created', async () => {
    mockValidSession();
    vi.spyOn(resumeIngestionService, 'ingestResume').mockResolvedValueOnce(mockIngestedGraph);

    const docxBuffer = await createSampleDocxBuffer('Anvesh Srivastava - Backend Developer');

    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', docxBuffer, {
        filename: 'anvesh_resume.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });

  it('returns 400 Bad Request when no file is attached', async () => {
    mockValidSession();
    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken);
    expect(res.status).toBe(400);
  });

  it('returns 400 Bad Request for unsupported .txt file type during ingestion', async () => {
    mockValidSession();
    const txtBuffer = Buffer.from('Plain text file content');

    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', txtBuffer, {
        filename: 'resume.txt',
        contentType: 'text/plain',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/Unsupported file format/);
  });
});

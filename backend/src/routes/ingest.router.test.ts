import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { env } from '../config/env';
import { sessionService } from '../services/auth/session.service';
import { resumeIngestionService, ParsedResumeDraft } from '../services/resume-ingestion.service';
import { resumeService } from '../services/resume.service';
import { createSamplePdfBuffer, createSampleDocxBuffer } from '../test/fixtures';
import { CORE_SECTION_KEYS } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

describe('Resume Import Preview & Legacy Ingest Retirement Tests', () => {
  const app = createApp();
  const userId = '11111111-1111-4111-8111-111111111111';
  const csrfToken = 'test-csrf-token-ingest';
  const sessionCookie = `${env.COOKIE_NAME}=test-opaque-session-token-ingest`;

  const mockParsedDraft: ParsedResumeDraft = {
    fileName: 'anvesh_resume.pdf',
    mimeType: 'application/pdf',
    characterCount: 42,
    pageCount: 1,
    extractedText: 'Anvesh Srivastava\nSoftware Engineer',
    suggestedTitle: 'Anvesh Srivastava Resume',
    unmappedLines: [],
    warnings: [],
    draft: {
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
    const res1 = await request(app)
      .post('/api/resumes/ingest')
      .set('x-user-id', userId)
      .attach('resume', txtBuffer, { filename: 'resume.txt', contentType: 'text/plain' });

    expect(res1.status).toBe(401);
    expect(res1.body.error.code).toBe('UNAUTHORIZED');

    const res2 = await request(app)
      .post('/api/resumes/import/preview')
      .set('x-user-id', userId)
      .attach('resume', txtBuffer, { filename: 'resume.txt', contentType: 'text/plain' });

    expect(res2.status).toBe(401);
    expect(res2.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 410 LEGACY_ENDPOINT_RETIRED for authenticated POST /api/resumes/ingest', async () => {
    mockValidSession();
    const persistSpy = vi.spyOn(resumeService, 'createResume');
    const pdfBuffer = createSamplePdfBuffer('Anvesh Srivastava - Software Engineer');

    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', pdfBuffer, { filename: 'anvesh.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(410);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('LEGACY_ENDPOINT_RETIRED');
    expect(persistSpy).not.toHaveBeenCalled();
  });

  it('POST /api/resumes/import/preview ephemerally parses PDF without persisting', async () => {
    mockValidSession();
    vi.spyOn(resumeIngestionService, 'parseResumeUpload').mockResolvedValueOnce(mockParsedDraft);
    const createSpy = vi.spyOn(resumeService, 'createResume');
    const pdfBuffer = createSamplePdfBuffer('Anvesh Srivastava - Software Engineer');

    const res = await request(app)
      .post('/api/resumes/import/preview')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', pdfBuffer, {
        filename: 'anvesh_resume.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.suggestedTitle).toBe('Anvesh Srivastava Resume');
    expect(res.body.data.extractedText).toContain('Anvesh Srivastava');
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('POST /api/resumes/import/preview ephemerally parses DOCX without persisting', async () => {
    mockValidSession();
    vi.spyOn(resumeIngestionService, 'parseResumeUpload').mockResolvedValueOnce({
      ...mockParsedDraft,
      fileName: 'anvesh_resume.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    const docxBuffer = await createSampleDocxBuffer('Anvesh Srivastava - Backend Developer');

    const res = await request(app)
      .post('/api/resumes/import/preview')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', docxBuffer, {
        filename: 'anvesh_resume.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.fileName).toBe('anvesh_resume.docx');
  });

  it('POST /api/resumes/import/preview surfaces AI failure with preserved extractedText cleanly', async () => {
    mockValidSession();
    vi.spyOn(resumeIngestionService, 'parseResumeUpload').mockRejectedValueOnce(
      new AppError(
        'Anthropic API key is not configured.',
        503,
        {
          extractionSucceeded: true,
          fileName: 'resume.pdf',
          mimeType: 'application/pdf',
          characterCount: 35,
          extractedText: 'Extracted raw text for manual editing',
          structuringErrorCode: 'AI_PROVIDER_UNCONFIGURED',
        },
        'AI_PROVIDER_UNCONFIGURED'
      )
    );

    const pdfBuffer = createSamplePdfBuffer('Extracted raw text for manual editing');
    const res = await request(app)
      .post('/api/resumes/import/preview')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', pdfBuffer, { filename: 'resume.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('AI_PROVIDER_UNCONFIGURED');
    expect(res.body.error.details.extractionSucceeded).toBe(true);
    expect(res.body.error.details.extractedText).toBe('Extracted raw text for manual editing');
  });

  it('POST /api/resumes/import/preview returns 400 when no file is attached or format is unsupported', async () => {
    mockValidSession();
    const resEmpty = await request(app)
      .post('/api/resumes/import/preview')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken);
    expect(resEmpty.status).toBe(400);

    const resTxt = await request(app)
      .post('/api/resumes/import/preview')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', Buffer.from('Plain text'), {
        filename: 'resume.txt',
        contentType: 'text/plain',
      });

    expect(resTxt.status).toBe(400);
    expect(resTxt.body.error.code).toBe('UNSUPPORTED_FILE_FORMAT');
  });
});

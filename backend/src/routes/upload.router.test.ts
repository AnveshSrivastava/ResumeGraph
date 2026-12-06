import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { env } from '../config/env';
import { sessionService } from '../services/auth/session.service';
import {
  createSamplePdfBuffer,
  createSampleDocxBuffer,
  createMalformedPdfBuffer,
} from '../test/fixtures';
import { MAX_FILE_SIZE_BYTES } from '../middlewares/upload.middleware';

describe('POST /api/resumes/upload API Tests', () => {
  const app = createApp();
  const csrfToken = 'test-csrf-token-upload';
  const sessionCookie = `${env.COOKIE_NAME}=test-opaque-session-token-upload`;

  function mockValidSession() {
    vi.spyOn(sessionService, 'validateSession').mockResolvedValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'alex@example.com',
        fullName: 'Alex Rivera',
      },
      session: {
        idHash: 'c'.repeat(64),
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

  it('rejects unauthenticated upload requests with 401 before Multer runs', async () => {
    // Attach an unsupported .txt file under the wrong field name: if Multer ran, it would return 400
    const txtBuffer = Buffer.from('Plain text file');
    const res = await request(app)
      .post('/api/resumes/upload')
      .attach('wrong_field_name', txtBuffer, {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('successfully uploads and extracts text from a PDF file', async () => {
    mockValidSession();
    const pdfBuffer = createSamplePdfBuffer('Alex Rivera - Software Engineer\nSkills: TypeScript, PostgreSQL');

    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', pdfBuffer, {
        filename: 'resume.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
    });
    expect(res.body.data.text).toContain('Alex Rivera - Software Engineer');
    expect(res.body.data.characterCount).toBeGreaterThan(0);
  });

  it('successfully uploads and extracts text from a DOCX file', async () => {
    mockValidSession();
    const docxBuffer = await createSampleDocxBuffer('Alex Rivera - Backend Developer\nExperience: 4 years');

    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', docxBuffer, {
        filename: 'resume.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.fileName).toBe('resume.docx');
    expect(res.body.data.text).toContain('Alex Rivera - Backend Developer');
    expect(res.body.data.characterCount).toBeGreaterThan(0);
  });

  it('returns 400 Bad Request when no file is attached', async () => {
    mockValidSession();
    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken);

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/No resume file provided/);
  });

  it('returns 400 Bad Request when file is attached under wrong field name', async () => {
    mockValidSession();
    const pdfBuffer = createSamplePdfBuffer('Dummy text');

    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('wrong_field_name', pdfBuffer, 'resume.pdf');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/Unexpected field 'wrong_field_name'/);
  });

  it('returns 400 Bad Request for unsupported file format (e.g., png/image)', async () => {
    mockValidSession();
    const fakeImageBuffer = Buffer.from('FAKE_IMAGE_BYTES');

    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', fakeImageBuffer, {
        filename: 'avatar.png',
        contentType: 'image/png',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/Unsupported file format/);
  });

  it('returns 400 Bad Request for unsupported file format (e.g., text/plain)', async () => {
    mockValidSession();
    const txtBuffer = Buffer.from('Just some plain text');

    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', txtBuffer, {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/Unsupported file format/);
  });

  it('returns 400 Bad Request when file exceeds size limit (5MB)', async () => {
    mockValidSession();
    const oversizedBuffer = Buffer.alloc(MAX_FILE_SIZE_BYTES + 1024);

    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', oversizedBuffer, {
        filename: 'huge_resume.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/File size exceeds limit/);
  });

  it('returns 400 Bad Request when document content is corrupted/unreadable', async () => {
    mockValidSession();
    const malformedBuffer = createMalformedPdfBuffer();

    const res = await request(app)
      .post('/api/resumes/upload')
      .set('Cookie', sessionCookie)
      .set(env.CSRF_HEADER_NAME, csrfToken)
      .attach('resume', malformedBuffer, {
        filename: 'corrupted.pdf',
        contentType: 'application/pdf',
      });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toMatch(/Failed to parse PDF document/);
  });
});

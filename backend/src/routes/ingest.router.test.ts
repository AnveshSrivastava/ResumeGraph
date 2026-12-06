import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { resumeIngestionService } from '../services/resume-ingestion.service';
import { createSamplePdfBuffer, createSampleDocxBuffer } from '../test/fixtures';
import { CORE_SECTION_KEYS, ResumeWithGraph } from '../types/resume';

describe('POST /api/resumes/ingest Integration Tests', () => {
  const app = createApp();
  const userId = 'uuuuuuuu-uuuu-uuuu-uuuu-uuuuuuuuuuuu';

  const mockIngestedGraph: ResumeWithGraph = {
    resume: {
      id: '12345678-1234-1234-1234-123456789abc',
      userId,
      title: 'Anvesh Srivastava Resume',
      defaultBranchId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    branches: [],
    activeBranch: {
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      resumeId: '12345678-1234-1234-1234-123456789abc',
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
      resumeId: '12345678-1234-1234-1234-123456789abc',
      branchId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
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

  it('successfully ingests a PDF resume and returns 201 Created', async () => {
    vi.spyOn(resumeIngestionService, 'ingestResume').mockResolvedValueOnce(mockIngestedGraph);

    const pdfBuffer = createSamplePdfBuffer('Anvesh Srivastava - Software Engineer');

    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('x-user-id', userId)
      .attach('resume', pdfBuffer, { filename: 'anvesh_resume.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.resume.id).toBe(mockIngestedGraph.resume.id);
    expect(res.body.data.headCommit.schemaVersion).toBe(2);
  });

  it('successfully ingests a DOCX resume and returns 201 Created', async () => {
    vi.spyOn(resumeIngestionService, 'ingestResume').mockResolvedValueOnce(mockIngestedGraph);

    const docxBuffer = await createSampleDocxBuffer('Anvesh Srivastava - Backend Developer');

    const res = await request(app)
      .post('/api/resumes/ingest')
      .set('x-user-id', userId)
      .attach('resume', docxBuffer, {
        filename: 'anvesh_resume.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
  });

  it('returns 400 Bad Request when no file is attached', async () => {
    const res = await request(app).post('/api/resumes/ingest').set('x-user-id', userId);
    expect(res.status).toBe(400);
  });
});

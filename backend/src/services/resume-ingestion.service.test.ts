import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ResumeIngestionService } from './resume-ingestion.service';
import { DocumentExtractionService } from './extraction/document.service';
import { ResumeStructurer } from './ai/resume.structurer';
import { ResumeService } from './resume.service';
import { CORE_SECTION_KEYS, ResumeData, ResumeWithGraph } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

describe('ResumeIngestionService Unit Tests', () => {
  let extractionService: DocumentExtractionService;
  let structurer: ResumeStructurer;
  let resumeService: ResumeService;
  let ingestionService: ResumeIngestionService;

  const userId = '11111111-1111-4111-8111-111111111111';

  const sampleStructuredResume: ResumeData = {
    schemaVersion: 2,
    personalInfo: {
      fullName: 'Anvesh Srivastava',
      headline: 'Software Engineer',
      email: 'anvesh@example.com',
    },
    summary: 'Full stack developer',
    links: [],
    education: [{ id: '11111111-1111-1111-1111-111111111111', institution: 'IIT', isCurrent: false, honors: [], coursework: [] }],
    experience: [{ id: '22222222-2222-2222-2222-222222222222', company: 'TechCorp', position: 'Backend Developer', isCurrent: false, highlights: [], technologies: [] }],
    projects: [{ id: '33333333-3333-3333-3333-333333333333', name: 'ResumeGraph', isCurrent: false, highlights: [], technologies: ['TypeScript'], metrics: [] }],
    skillCategories: [{ id: '44444444-4444-4444-4444-444444444444', category: 'Languages', skills: [{ id: '55555555-5555-5555-5555-555555555555', name: 'TypeScript' }] }],
    certifications: [],
    achievements: [],
    publications: [],
    customSections: [],
    sectionOrder: [...CORE_SECTION_KEYS],
    visibleSections: {},
  };

  const samplePersistedGraph: ResumeWithGraph = {
    resume: {
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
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
      message: 'Initial commit from uploaded resume',
      category: 'initial',
      schemaVersion: 2,
      snapshot: sampleStructuredResume,
      createdAt: new Date(),
    },
  };

  beforeEach(() => {
    extractionService = new DocumentExtractionService();
    structurer = new ResumeStructurer();
    resumeService = new ResumeService();
    ingestionService = new ResumeIngestionService(extractionService, structurer, resumeService);
  });

  it('1. parseResumeUpload extracts and structures ephemerally without writing to DB', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      text: 'Anvesh Srivastava\nSoftware Engineer\nIIT\nTechCorp',
      characterCount: 52,
    });
    vi.spyOn(structurer, 'structureResumeText').mockResolvedValueOnce(sampleStructuredResume);
    const persistSpy = vi.spyOn(resumeService, 'persistNewResumeGraph');

    const result = await ingestionService.parseResumeUpload(Buffer.from('%PDF'), 'resume.pdf', 'application/pdf');

    expect(result.suggestedTitle).toBe('Anvesh Srivastava Resume');
    expect(result.draft.schemaVersion).toBe(2);
    expect(persistSpy).not.toHaveBeenCalled();
  });

  it('2. ingestResume extracts, structures, and persists a valid PDF resume under userId', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      text: 'Anvesh Srivastava\nSoftware Engineer\nIIT\nTechCorp',
      characterCount: 52,
    });
    vi.spyOn(structurer, 'structureResumeText').mockResolvedValueOnce(sampleStructuredResume);
    const persistSpy = vi.spyOn(resumeService, 'persistNewResumeGraph').mockResolvedValueOnce(samplePersistedGraph);

    const result = await ingestionService.ingestResume(
      userId,
      Buffer.from('%PDF-dummy'),
      'resume.pdf',
      'application/pdf'
    );

    expect(result.resume.id).toBe(samplePersistedGraph.resume.id);
    expect(persistSpy).toHaveBeenCalledWith(
      userId,
      'Anvesh Srivastava Resume',
      sampleStructuredResume,
      'Initial commit from uploaded resume'
    );
  });

  it('3. ingestResume extracts, structures, and persists a valid DOCX resume', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'resume.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      text: 'Anvesh Srivastava\nSoftware Engineer\nIIT\nTechCorp',
      characterCount: 52,
    });
    vi.spyOn(structurer, 'structureResumeText').mockResolvedValueOnce(sampleStructuredResume);
    const persistSpy = vi.spyOn(resumeService, 'persistNewResumeGraph').mockResolvedValueOnce(samplePersistedGraph);

    const result = await ingestionService.ingestResume(
      userId,
      Buffer.from('PK-dummy-docx'),
      'resume.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );

    expect(result.resume.id).toBe(samplePersistedGraph.resume.id);
    expect(persistSpy).toHaveBeenCalledTimes(1);
  });

  it('4. extraction failure aborts ingestion and performs no AI call or database write', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockRejectedValueOnce(
      new AppError('Failed to parse corrupted PDF', 400)
    );
    const structureSpy = vi.spyOn(structurer, 'structureResumeText');
    const persistSpy = vi.spyOn(resumeService, 'persistNewResumeGraph');

    await expect(
      ingestionService.ingestResume(userId, Buffer.from('corrupt'), 'bad.pdf', 'application/pdf')
    ).rejects.toThrowError('Failed to parse corrupted PDF');

    expect(structureSpy).not.toHaveBeenCalled();
    expect(persistSpy).not.toHaveBeenCalled();
  });

  it('5. empty extracted text aborts immediately with 400 and makes no AI call or DB write', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'blank.pdf',
      mimeType: 'application/pdf',
      text: '   ',
      characterCount: 3,
    });
    const structureSpy = vi.spyOn(structurer, 'structureResumeText');
    const persistSpy = vi.spyOn(resumeService, 'persistNewResumeGraph');

    await expect(
      ingestionService.parseResumeUpload(Buffer.from('blank'), 'blank.pdf', 'application/pdf')
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/insufficient content/),
    });

    expect(structureSpy).not.toHaveBeenCalled();
    expect(persistSpy).not.toHaveBeenCalled();
  });

  it('6. AI provider failure aborts ingestion and performs no database write', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      text: 'Valid resume text with sufficient length for testing',
      characterCount: 52,
    });
    vi.spyOn(structurer, 'structureResumeText').mockRejectedValueOnce(
      new AppError('AI provider rate limit exceeded', 502)
    );
    const persistSpy = vi.spyOn(resumeService, 'persistNewResumeGraph');

    await expect(
      ingestionService.ingestResume(userId, Buffer.from('valid'), 'resume.pdf', 'application/pdf')
    ).rejects.toThrowError('AI provider rate limit exceeded');

    expect(persistSpy).not.toHaveBeenCalled();
  });

  it('7. falls back to "Untitled Resume" when candidate name is absent', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      text: 'Anonymous Resume Text Content',
      characterCount: 30,
    });
    vi.spyOn(structurer, 'structureResumeText').mockResolvedValueOnce({
      ...sampleStructuredResume,
      personalInfo: { fullName: '' },
    });

    const parsed = await ingestionService.parseResumeUpload(Buffer.from('pdf'), 'resume.pdf', 'application/pdf');
    expect(parsed.suggestedTitle).toBe('Untitled Resume');
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ResumeIngestionService } from './resume-ingestion.service';
import { DocumentExtractionService } from './extraction/document.service';
import { ResumeStructurer } from './ai/resume.structurer';
import { CORE_SECTION_KEYS, ResumeData } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

describe('ResumeIngestionService Unit Tests', () => {
  let extractionService: DocumentExtractionService;
  let structurer: ResumeStructurer;
  let ingestionService: ResumeIngestionService;

  const sampleStructuredResume: ResumeData = {
    schemaVersion: 2,
    personalInfo: {
      fullName: 'Anvesh Srivastava',
      headline: 'Software Engineer',
      email: 'anvesh@example.com',
    },
    summary: 'Full stack developer',
    links: [],
    education: [
      {
        id: '11111111-1111-1111-1111-111111111111',
        institution: 'IIT',
        isCurrent: false,
        honors: [],
        coursework: [],
      },
    ],
    experience: [
      {
        id: '22222222-2222-2222-2222-222222222222',
        company: 'TechCorp',
        position: 'Backend Developer',
        isCurrent: false,
        highlights: [],
        technologies: [],
      },
    ],
    projects: [
      {
        id: '33333333-3333-3333-3333-333333333333',
        name: 'ResumeGraph',
        isCurrent: false,
        highlights: [],
        technologies: ['TypeScript'],
        metrics: [],
      },
    ],
    skillCategories: [
      {
        id: '44444444-4444-4444-4444-444444444444',
        category: 'Languages',
        skills: [{ id: '55555555-5555-5555-5555-555555555555', name: 'TypeScript' }],
      },
    ],
    certifications: [],
    achievements: [],
    publications: [],
    customSections: [],
    sectionOrder: [...CORE_SECTION_KEYS],
    visibleSections: {},
  };

  beforeEach(() => {
    extractionService = new DocumentExtractionService();
    structurer = new ResumeStructurer();
    ingestionService = new ResumeIngestionService(extractionService, structurer);
  });

  it('1. parseResumeUpload extracts and structures ephemerally and flags unmapped lines', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      text: 'Anvesh Srivastava\nSoftware Engineer\nIIT\nTechCorp\nVolunteer Coordinator at Local Robotics Club',
      characterCount: 89,
      pageCount: 1,
    });
    vi.spyOn(structurer, 'structureResumeText').mockResolvedValueOnce(sampleStructuredResume);

    const result = await ingestionService.parseResumeUpload(
      Buffer.from('%PDF'),
      'resume.pdf',
      'application/pdf'
    );

    expect(result.suggestedTitle).toBe('Anvesh Srivastava Resume');
    expect(result.draft.schemaVersion).toBe(2);
    expect(result.extractedText).toContain('Volunteer Coordinator at Local Robotics Club');
    expect(result.unmappedLines).toContain('Volunteer Coordinator at Local Robotics Club');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('2. extraction failure aborts import preview and performs no AI call', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockRejectedValueOnce(
      new AppError('Failed to parse corrupted PDF', 400, undefined, 'MALFORMED_DOCUMENT')
    );
    const structureSpy = vi.spyOn(structurer, 'structureResumeText');

    await expect(
      ingestionService.parseResumeUpload(Buffer.from('corrupt'), 'bad.pdf', 'application/pdf')
    ).rejects.toThrowError('Failed to parse corrupted PDF');

    expect(structureSpy).not.toHaveBeenCalled();
  });

  it('3. empty extracted text aborts immediately with 422 and makes no AI call', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'blank.pdf',
      mimeType: 'application/pdf',
      text: '   ',
      characterCount: 3,
      pageCount: 1,
    });
    const structureSpy = vi.spyOn(structurer, 'structureResumeText');

    await expect(
      ingestionService.parseResumeUpload(Buffer.from('blank'), 'blank.pdf', 'application/pdf')
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'INSUFFICIENT_DOCUMENT_TEXT',
    });

    expect(structureSpy).not.toHaveBeenCalled();
  });

  it('4. AI provider failure preserves extractedText in AppError.details while returning failure status', async () => {
    vi.spyOn(extractionService, 'extractDocumentText').mockResolvedValueOnce({
      fileName: 'resume.pdf',
      mimeType: 'application/pdf',
      text: 'Anvesh Srivastava - Distributed Systems Engineer\nExperience: Acme Corp',
      characterCount: 68,
      pageCount: 1,
    });
    vi.spyOn(structurer, 'structureResumeText').mockRejectedValueOnce(
      new AppError('Anthropic API key is not configured.', 503, undefined, 'AI_PROVIDER_UNCONFIGURED')
    );

    await expect(
      ingestionService.parseResumeUpload(Buffer.from('valid'), 'resume.pdf', 'application/pdf')
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'AI_PROVIDER_UNCONFIGURED',
      details: {
        extractionSucceeded: true,
        fileName: 'resume.pdf',
        extractedText: 'Anvesh Srivastava - Distributed Systems Engineer\nExperience: Acme Corp',
      },
    });
  });

  it('5. falls back to "Untitled Resume" when candidate name is absent and emits name warning', async () => {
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

    const parsed = await ingestionService.parseResumeUpload(
      Buffer.from('%PDF'),
      'resume.pdf',
      'application/pdf'
    );
    expect(parsed.suggestedTitle).toBe('Untitled Resume');
    expect(parsed.warnings.some((w) => w.includes('full name'))).toBe(true);
  });
});

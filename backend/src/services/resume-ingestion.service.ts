import { DocumentExtractionService, documentExtractionService } from './extraction/document.service';
import { ResumeStructurer, resumeStructurer } from './ai/resume.structurer';
import { MAX_AI_INPUT_TEXT_CHARS } from '../schemas/resume.schema';
import { ResumeData } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

export interface ParsedResumeDraft {
  fileName: string;
  mimeType: string;
  characterCount: number;
  pageCount?: number;
  extractedText: string;
  suggestedTitle: string;
  draft: ResumeData;
  unmappedLines: string[];
  warnings: string[];
}

function collectStructuredTextCorpus(resume: ResumeData): string {
  const parts: string[] = [
    resume.personalInfo.fullName,
    resume.personalInfo.headline ?? '',
    resume.personalInfo.email ?? '',
    resume.personalInfo.phone ?? '',
    resume.personalInfo.location ?? '',
    resume.summary ?? '',
  ];

  for (const link of resume.links) {
    parts.push(link.label, link.url);
  }
  for (const exp of resume.experience) {
    parts.push(
      exp.company,
      exp.position,
      exp.location ?? '',
      exp.startDate ?? '',
      exp.endDate ?? '',
      exp.description ?? '',
      ...exp.highlights,
      ...exp.technologies
    );
  }
  for (const edu of resume.education) {
    parts.push(
      edu.institution,
      edu.degree ?? '',
      edu.fieldOfStudy ?? '',
      edu.location ?? '',
      edu.startDate ?? '',
      edu.endDate ?? '',
      edu.grade ?? '',
      edu.description ?? '',
      ...edu.honors,
      ...edu.coursework
    );
  }
  for (const proj of resume.projects) {
    parts.push(
      proj.name,
      proj.tagline ?? '',
      proj.role ?? '',
      proj.url ?? '',
      proj.githubUrl ?? '',
      proj.description ?? '',
      ...proj.highlights,
      ...proj.technologies,
      ...proj.metrics
    );
  }
  for (const cat of resume.skillCategories) {
    parts.push(cat.category, ...cat.skills.map((s) => s.name));
  }
  for (const cert of resume.certifications) {
    parts.push(cert.name, cert.issuer ?? '', cert.issueDate ?? '', cert.credentialId ?? '');
  }
  for (const ach of resume.achievements) {
    parts.push(ach.title, ach.issuer ?? '', ach.date ?? '', ach.description ?? '', ach.metric ?? '');
  }
  for (const pub of resume.publications) {
    parts.push(pub.title, pub.publisher ?? '', pub.date ?? '', pub.url ?? '', ...pub.authors);
  }
  for (const cs of resume.customSections) {
    parts.push(cs.title);
    for (const entry of cs.entries) {
      parts.push(
        entry.title,
        entry.subtitle ?? '',
        entry.description ?? '',
        entry.date ?? '',
        entry.startDate ?? '',
        entry.endDate ?? '',
        entry.location ?? '',
        ...entry.highlights,
        ...entry.technologies,
        ...entry.links.flatMap((l) => [l.label, l.url])
      );
    }
  }

  return parts.join(' ').toLowerCase();
}

const SECTION_HEADER_WORDS = new Set([
  'summary',
  'profile',
  'experience',
  'work experience',
  'employment',
  'education',
  'projects',
  'skills',
  'technical skills',
  'certifications',
  'achievements',
  'awards',
  'publications',
  'links',
  'contact',
  'references',
]);

export function computeImportDiagnostics(
  extractedText: string,
  structured: ResumeData
): { unmappedLines: string[]; warnings: string[] } {
  const corpus = collectStructuredTextCorpus(structured);
  const corpusWords = new Set(corpus.match(/[a-z0-9]{2,}/g) ?? []);

  const unmappedLines: string[] = [];
  const rawLines = extractedText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[•\-*§\u2022]+\s*/, '').trim())
    .filter((line) => line.length >= 4);

  for (const line of rawLines) {
    const normalized = line.toLowerCase();
    if (SECTION_HEADER_WORDS.has(normalized.replace(/[:\s]+$/g, ''))) continue;
    if (/^--\s*\d+\s+of\s+\d+\s*--$/i.test(line)) continue;

    if (corpus.includes(normalized)) continue;
    const tokens = normalized.match(/[a-z0-9]{2,}/g) ?? [];
    if (tokens.length === 0) continue;

    const matchedCount = tokens.filter((t) => corpusWords.has(t)).length;
    const coverage = matchedCount / tokens.length;
    if (coverage < 0.45 && unmappedLines.length < 50) {
      unmappedLines.push(line);
    }
  }

  const warnings: string[] = [];
  if (!structured.personalInfo.fullName?.trim()) {
    warnings.push('Candidate full name was not detected automatically; enter it before saving.');
  }
  if (
    structured.experience.length === 0 &&
    structured.projects.length === 0 &&
    structured.education.length === 0
  ) {
    warnings.push(
      'No experience, project, or education entries were structured automatically. Review the extracted raw text below.'
    );
  }
  if (unmappedLines.length > 0) {
    warnings.push(
      `${unmappedLines.length} extracted line(s) did not closely match structured fields. Review unmapped content before saving.`
    );
  }

  return { unmappedLines, warnings };
}

export class ResumeIngestionService {
  private extractionService: DocumentExtractionService;
  private structurer: ResumeStructurer;

  constructor(
    extractionService: DocumentExtractionService = documentExtractionService,
    structurer: ResumeStructurer = resumeStructurer
  ) {
    this.extractionService = extractionService;
    this.structurer = structurer;
  }

  /**
   * Ephemerally extracts text from PDF/DOCX and structures it into a reviewable ResumeData draft
   * without persisting to PostgreSQL. If extraction succeeds but AI structuring fails, attaches
   * extractedText in AppError.details so the isolated UI review modal can retry or edit manually.
   */
  async parseResumeUpload(
    fileBuffer: Buffer,
    originalName: string,
    mimeType: string
  ): Promise<ParsedResumeDraft> {
    const extracted = await this.extractionService.extractDocumentText(
      fileBuffer,
      originalName,
      mimeType
    );

    const trimmedText = extracted.text ? extracted.text.trim() : '';
    const wordTokens = trimmedText.match(/[A-Za-z0-9]{2,}/g) ?? [];
    if (trimmedText.length === 0 || wordTokens.length < 2) {
      throw new AppError(
        'Extracted document text is empty or contains insufficient content to structure',
        422,
        {
          pageCount: extracted.pageCount,
          characterCount: extracted.characterCount,
        },
        'INSUFFICIENT_DOCUMENT_TEXT'
      );
    }

    if (trimmedText.length > MAX_AI_INPUT_TEXT_CHARS) {
      throw new AppError(
        `Extracted document text (${trimmedText.length} chars) exceeds maximum AI structuring limit of ${MAX_AI_INPUT_TEXT_CHARS} characters.`,
        400,
        {
          extractionSucceeded: true,
          fileName: extracted.fileName,
          mimeType: extracted.mimeType,
          characterCount: extracted.characterCount,
          ...(extracted.pageCount !== undefined ? { pageCount: extracted.pageCount } : {}),
          extractedText: trimmedText.slice(0, MAX_AI_INPUT_TEXT_CHARS),
        },
        'AI_INPUT_TOO_LARGE'
      );
    }

    let structuredResume: ResumeData;
    try {
      structuredResume = await this.structurer.structureResumeText(trimmedText);
    } catch (error) {
      const appErr =
        error instanceof AppError
          ? error
          : new AppError(
              error instanceof Error ? error.message : 'AI structuring failed',
              502,
              undefined,
              'AI_PROVIDER_ERROR'
            );

      throw new AppError(
        appErr.message,
        appErr.statusCode,
        {
          extractionSucceeded: true,
          fileName: extracted.fileName,
          mimeType: extracted.mimeType,
          characterCount: extracted.characterCount,
          ...(extracted.pageCount !== undefined ? { pageCount: extracted.pageCount } : {}),
          extractedText: trimmedText,
          structuringErrorCode: appErr.code,
          validationIssues: appErr.details,
        },
        appErr.code
      );
    }

    const candidateName = structuredResume.personalInfo?.fullName?.trim();
    const suggestedTitle = candidateName ? `${candidateName} Resume` : 'Untitled Resume';
    const { unmappedLines, warnings } = computeImportDiagnostics(trimmedText, structuredResume);

    return {
      fileName: extracted.fileName,
      mimeType: extracted.mimeType,
      characterCount: extracted.characterCount,
      ...(extracted.pageCount !== undefined ? { pageCount: extracted.pageCount } : {}),
      extractedText: trimmedText,
      suggestedTitle,
      draft: structuredResume,
      unmappedLines,
      warnings,
    };
  }
}

export const resumeIngestionService = new ResumeIngestionService();

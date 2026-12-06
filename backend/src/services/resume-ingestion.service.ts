import { DocumentExtractionService, documentExtractionService } from './extraction/document.service';
import { ResumeStructurer, resumeStructurer } from './ai/resume.structurer';
import { ResumeService, resumeService } from './resume.service';
import { ResumeData, ResumeWithGraph } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

export interface ParsedResumeDraft {
  fileName: string;
  mimeType: string;
  characterCount: number;
  suggestedTitle: string;
  draft: ResumeData;
}

export class ResumeIngestionService {
  private extractionService: DocumentExtractionService;
  private structurer: ResumeStructurer;
  private resService: ResumeService;

  constructor(
    extractionService: DocumentExtractionService = documentExtractionService,
    structurer: ResumeStructurer = resumeStructurer,
    resService: ResumeService = resumeService
  ) {
    this.extractionService = extractionService;
    this.structurer = structurer;
    this.resService = resService;
  }

  /**
   * Ephemerally extracts text from PDF/DOCX and structures it into a reviewable ResumeData draft
   * without persisting to PostgreSQL.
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
    if (trimmedText.length < 10) {
      throw new AppError(
        'Extracted document text is empty or contains insufficient content to structure',
        400
      );
    }

    const structuredResume = await this.structurer.structureResumeText(trimmedText);
    const candidateName = structuredResume.personalInfo?.fullName?.trim();
    const suggestedTitle = candidateName ? `${candidateName} Resume` : 'Untitled Resume';

    return {
      fileName: extracted.fileName,
      mimeType: extracted.mimeType,
      characterCount: extracted.characterCount,
      suggestedTitle,
      draft: structuredResume,
    };
  }

  /**
   * Legacy helper kept compatible with user-scoped graph creation.
   */
  async ingestResume(
    userId: string,
    fileBuffer: Buffer,
    originalName: string,
    mimeType: string
  ): Promise<ResumeWithGraph> {
    const parsed = await this.parseResumeUpload(fileBuffer, originalName, mimeType);
    return this.resService.persistNewResumeGraph(
      userId,
      parsed.suggestedTitle,
      parsed.draft,
      'Initial commit from uploaded resume'
    );
  }
}

export const resumeIngestionService = new ResumeIngestionService();

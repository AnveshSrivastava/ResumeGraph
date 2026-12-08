import path from 'node:path';
import { IDocumentExtractor } from './extractor.interface';
import { PdfExtractor } from './pdf.extractor';
import { DocxExtractor } from './docx.extractor';
import { AppError } from '../../middlewares/errorHandler';

export interface UploadResponseData {
  fileName: string;
  mimeType: string;
  text: string;
  characterCount: number;
  pageCount?: number;
}

export const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_TEXT_CHARS = 100_000;

export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream',
] as const;

export const ALLOWED_EXTENSIONS = ['.pdf', '.docx'] as const;

export function isExtensionAndMimeConsistent(extension: string, mimeType: string): boolean {
  const ext = extension.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (ext === '.pdf') {
    return mime === 'application/pdf' || mime === 'application/octet-stream' || mime === '';
  }
  if (ext === '.docx') {
    return (
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mime === 'application/octet-stream' ||
      mime === ''
    );
  }
  return false;
}

export function hasPdfMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  const headerWindow = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  return headerWindow.includes('%PDF-');
}

export function hasZipMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
  );
}

export class DocumentExtractionService {
  private pdfExtractor: IDocumentExtractor;
  private docxExtractor: IDocumentExtractor;

  constructor(
    pdfExtractor: IDocumentExtractor = new PdfExtractor(),
    docxExtractor: IDocumentExtractor = new DocxExtractor()
  ) {
    this.pdfExtractor = pdfExtractor;
    this.docxExtractor = docxExtractor;
  }

  /**
   * Identifies the document type, validates size/MIME/extension/magic-byte invariants,
   * and extracts bounded text without logging raw document contents.
   */
  async extractDocumentText(
    buffer: Buffer,
    originalName: string,
    mimeType: string
  ): Promise<UploadResponseData> {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new AppError('Uploaded document is empty.', 400, undefined, 'EMPTY_DOCUMENT');
    }
    if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
      throw new AppError(
        `File size exceeds limit of ${MAX_DOCUMENT_SIZE_BYTES / (1024 * 1024)}MB`,
        400,
        undefined,
        'FILE_TOO_LARGE'
      );
    }

    const ext = path.extname(originalName).toLowerCase();
    const extractor = this.getExtractor(mimeType, ext);

    if (!extractor) {
      throw new AppError(
        `Unsupported document format: ${mimeType || ext}. Only PDF (.pdf) and Word (.docx) files are supported.`,
        400,
        undefined,
        'UNSUPPORTED_FILE_FORMAT'
      );
    }

    const targetType = this.resolveDocumentKind(mimeType, ext);
    if (targetType === 'pdf' && !hasPdfMagicBytes(buffer)) {
      throw new AppError(
        'Invalid PDF file signature. The file contents do not match a valid PDF document.',
        400,
        undefined,
        'INVALID_FILE_SIGNATURE'
      );
    }
    if (targetType === 'docx' && !hasZipMagicBytes(buffer)) {
      throw new AppError(
        'Invalid DOCX file signature. The file contents do not match a valid OOXML archive.',
        400,
        undefined,
        'INVALID_FILE_SIGNATURE'
      );
    }

    const extracted = await extractor.extractText(buffer);
    if (extracted.text.length > MAX_EXTRACTED_TEXT_CHARS) {
      throw new AppError(
        `Extracted document text exceeds maximum allowed length of ${MAX_EXTRACTED_TEXT_CHARS} characters.`,
        400,
        undefined,
        'EXTRACTED_TEXT_TOO_LARGE'
      );
    }

    return {
      fileName: originalName,
      mimeType,
      text: extracted.text,
      characterCount: extracted.characterCount,
      ...(extracted.pageCount !== undefined ? { pageCount: extracted.pageCount } : {}),
    };
  }

  private resolveDocumentKind(mimeType: string, extension: string): 'pdf' | 'docx' | null {
    const ext = extension.toLowerCase();
    const mime = mimeType.toLowerCase();

    if (ext && !(ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
      return null;
    }
    if (ext && !isExtensionAndMimeConsistent(ext, mime)) {
      return null;
    }

    if (mime === 'application/pdf' || ext === '.pdf') {
      return 'pdf';
    }
    if (
      mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ext === '.docx'
    ) {
      return 'docx';
    }
    return null;
  }

  /**
   * Resolves the appropriate extractor based on validated extension and MIME consistency.
   */
  getExtractor(mimeType: string, extension: string): IDocumentExtractor | null {
    const kind = this.resolveDocumentKind(mimeType, extension);
    if (kind === 'pdf') return this.pdfExtractor;
    if (kind === 'docx') return this.docxExtractor;
    return null;
  }
}

export const documentExtractionService = new DocumentExtractionService();

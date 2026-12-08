import JSZip from 'jszip';
import mammoth from 'mammoth';
import { ExtractedDocument, IDocumentExtractor } from './extractor.interface';
import { AppError } from '../../middlewares/errorHandler';

export const MAX_DOCX_ENTRIES = 250;
export const MAX_DOCX_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB decompressed ceiling
export const MAX_DOCX_SINGLE_ENTRY_BYTES = 5 * 1024 * 1024;
export const MAX_DOCX_TEXT_CHARS = 100_000;

const FORBIDDEN_DOCX_ENTRY_PATTERNS = [
  /vbaProject\.bin$/i,
  /^word\/activeX\//i,
  /^word\/embeddings\//i,
  /\.bin$/i,
  /\.exe$/i,
  /\.dll$/i,
];

function isUnsafeArchiveEntryName(name: string): boolean {
  if (!name || name.includes('\0')) return true;
  if (name.startsWith('/') || name.startsWith('\\')) return true;
  const normalized = name.replace(/\\/g, '/');
  return normalized.split('/').some((seg) => seg === '..');
}

async function readBoundedEntryBytes(
  entry: JSZip.JSZipObject,
  maxEntryBytes: number,
  remainingTotalBytes: number
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const stream = entry.nodeStream();
    const chunks: Buffer[] = [];
    let readBytes = 0;
    let settled = false;

    const fail = (err: AppError) => {
      if (settled) return;
      settled = true;
      (stream as { destroy?: () => void }).destroy?.();
      reject(err);
    };

    stream.on('data', (chunk: Buffer | Uint8Array | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      readBytes += buf.length;
      if (readBytes > maxEntryBytes || readBytes > remainingTotalBytes) {
        fail(
          new AppError(
            'DOCX decompressed archive size exceeds security limit.',
            400,
            undefined,
            'DOCX_DECOMPRESSED_SIZE_EXCEEDED'
          )
        );
        return;
      }
      chunks.push(buf);
    });
    stream.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, readBytes));
    });
  });
}

export class DocxExtractor implements IDocumentExtractor {
  async validateOoxmlArchive(buffer: Buffer): Promise<void> {
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid ZIP container';
      throw new AppError(
        `Failed to parse DOCX document: ${message}`,
        400,
        undefined,
        'MALFORMED_DOCUMENT'
      );
    }

    const entryNames = Object.keys(zip.files);
    if (entryNames.length === 0) {
      throw new AppError(
        'DOCX archive contains no entries.',
        400,
        undefined,
        'INVALID_DOCX_STRUCTURE'
      );
    }
    if (entryNames.length > MAX_DOCX_ENTRIES) {
      throw new AppError(
        `DOCX archive exceeds maximum entry limit of ${MAX_DOCX_ENTRIES}.`,
        400,
        undefined,
        'DOCX_ARCHIVE_LIMIT_EXCEEDED'
      );
    }

    for (const name of entryNames) {
      if (isUnsafeArchiveEntryName(name)) {
        throw new AppError(
          'DOCX archive contains unsafe entry path.',
          400,
          undefined,
          'INVALID_DOCX_STRUCTURE'
        );
      }
      if (FORBIDDEN_DOCX_ENTRY_PATTERNS.some((pattern) => pattern.test(name))) {
        throw new AppError(
          'Macro-enabled or embedded binary DOCX documents are not supported.',
          422,
          undefined,
          'MACRO_ENABLED_DOCUMENT_REJECTED'
        );
      }
    }

    const hasContentTypes = Boolean(zip.file('[Content_Types].xml'));
    const hasRootRels = Boolean(zip.file('_rels/.rels'));
    const hasDocumentXml = Boolean(zip.file('word/document.xml'));
    if (!hasContentTypes || !hasRootRels || !hasDocumentXml) {
      throw new AppError(
        'Invalid DOCX structure: required OOXML package parts are missing.',
        400,
        undefined,
        'INVALID_DOCX_STRUCTURE'
      );
    }

    let totalDecompressed = 0;
    let contentTypesXml = '';
    for (const name of entryNames) {
      const entry = zip.files[name];
      if (!entry || entry.dir) continue;
      const entryBuf = await readBoundedEntryBytes(
        entry,
        MAX_DOCX_SINGLE_ENTRY_BYTES,
        MAX_DOCX_UNCOMPRESSED_BYTES - totalDecompressed
      );
      totalDecompressed += entryBuf.length;
      if (name === '[Content_Types].xml') {
        contentTypesXml = entryBuf.toString('utf8');
      }
    }

    if (/macroEnabled|vbaProject|ms-word\.document\.macroEnabled/i.test(contentTypesXml)) {
      throw new AppError(
        'Macro-enabled DOCX documents are rejected for security reasons.',
        422,
        undefined,
        'MACRO_ENABLED_DOCUMENT_REJECTED'
      );
    }
  }

  async extractText(buffer: Buffer): Promise<ExtractedDocument> {
    await this.validateOoxmlArchive(buffer);

    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || '').trim();
      const tokens = text.match(/[A-Za-z0-9]{2,}/g) ?? [];

      if (text.length === 0 || tokens.length === 0) {
        throw new AppError(
          'DOCX document contains no extractable resume text.',
          422,
          undefined,
          'EMPTY_OR_UNEXTRACTABLE_DOCUMENT'
        );
      }
      if (text.length > MAX_DOCX_TEXT_CHARS) {
        throw new AppError(
          `Extracted DOCX text exceeds maximum length of ${MAX_DOCX_TEXT_CHARS} characters.`,
          400,
          undefined,
          'EXTRACTED_TEXT_TOO_LARGE'
        );
      }

      return {
        text,
        characterCount: text.length,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      const message = error instanceof Error ? error.message : 'Unknown error parsing DOCX';
      throw new AppError(`Failed to parse DOCX document: ${message}`, 400, undefined, 'MALFORMED_DOCUMENT');
    }
  }
}

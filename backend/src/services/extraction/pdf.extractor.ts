import { PDFParse } from 'pdf-parse';
import { ExtractedDocument, IDocumentExtractor } from './extractor.interface';
import { AppError } from '../../middlewares/errorHandler';

const PAGE_MARKER_LINE_REGEX = /^(--\s*\d+\s+of\s+\d+\s*--|page\s+\d+(?:\s+of\s+\d+)?)$/i;
const WORD_TOKEN_REGEX = /[A-Za-z0-9]{2,}/g;
const MAX_PDF_TEXT_CHARS = 100_000;

export function stripPdfPageMarkers(rawText: string): string {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !PAGE_MARKER_LINE_REGEX.test(line))
    .join('\n')
    .trim();
}

export function detectPdfScanSignals(buffer: Buffer): {
  hasImageXObject: boolean;
  hasTextOperator: boolean;
  hasEncryptMarker: boolean;
} {
  const sample = buffer.toString('latin1', 0, Math.min(buffer.length, 512 * 1024));
  const hasImageXObject = /\/Subtype\s*\/Image\b/i.test(sample);
  const hasTextOperator = /\bT[jJ]\b/.test(sample);
  const hasEncryptMarker = /\/Encrypt\b/.test(sample);
  return { hasImageXObject, hasTextOperator, hasEncryptMarker };
}

export class PdfExtractor implements IDocumentExtractor {
  async extractText(buffer: Buffer): Promise<ExtractedDocument> {
    const signals = detectPdfScanSignals(buffer);
    const parser = new PDFParse({ data: buffer });
    try {
      const textResult = await parser.getText();
      const rawText = (textResult.text || '').trim();
      const pageCount = textResult.pages?.length ?? 1;
      const stripped = stripPdfPageMarkers(rawText);
      const wordTokens = stripped.match(WORD_TOKEN_REGEX) ?? [];
      const nonWhitespaceCount = stripped.replace(/\s+/g, '').length;

      const looksScanned =
        (signals.hasImageXObject && !signals.hasTextOperator && wordTokens.length < 10) ||
        (signals.hasImageXObject && wordTokens.length < 5) ||
        (wordTokens.length < 2 && nonWhitespaceCount < 10);

      if (looksScanned) {
        if (signals.hasImageXObject || pageCount >= 1) {
          const isDefinitelyScanned =
            signals.hasImageXObject || (rawText.length > 0 && stripped.length === 0);
          throw new AppError(
            isDefinitelyScanned
              ? 'This PDF appears to be scanned or image-only without an extractable text layer. Upload a text-based PDF/DOCX or create a resume manually.'
              : 'PDF document contains no extractable text content.',
            422,
            {
              pageCount,
              meaningfulTokenCount: wordTokens.length,
              hasImageXObject: signals.hasImageXObject,
            },
            isDefinitelyScanned ? 'SCANNED_OR_EMPTY_PDF' : 'EMPTY_OR_UNEXTRACTABLE_DOCUMENT'
          );
        }
      }

      if (rawText.length > MAX_PDF_TEXT_CHARS) {
        throw new AppError(
          `Extracted PDF text exceeds maximum length of ${MAX_PDF_TEXT_CHARS} characters.`,
          400,
          undefined,
          'EXTRACTED_TEXT_TOO_LARGE'
        );
      }

      return {
        text: rawText,
        characterCount: rawText.length,
        pageCount,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      const errName = error instanceof Error ? error.name : '';
      const message = error instanceof Error ? error.message : 'Unknown error parsing PDF';
      if (
        errName === 'PasswordException' ||
        /password|encrypted/i.test(message) ||
        signals.hasEncryptMarker
      ) {
        throw new AppError(
          'PDF document is password-protected or encrypted and cannot be imported.',
          422,
          undefined,
          'ENCRYPTED_DOCUMENT'
        );
      }
      throw new AppError(`Failed to parse PDF document: ${message}`, 400, undefined, 'MALFORMED_DOCUMENT');
    } finally {
      await parser.destroy().catch(() => {});
    }
  }
}

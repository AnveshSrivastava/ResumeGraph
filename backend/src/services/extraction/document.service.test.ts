import { describe, it, expect } from 'vitest';
import {
  DocumentExtractionService,
  documentExtractionService,
} from './document.service';
import { PdfExtractor } from './pdf.extractor';
import { DocxExtractor } from './docx.extractor';
import {
  createSamplePdfBuffer,
  createSampleDocxBuffer,
  createMalformedPdfBuffer,
  createMalformedDocxBuffer,
} from '../../test/fixtures';

describe('Document Extraction Unit Tests', () => {
  const service = new DocumentExtractionService();
  const pdfExtractor = new PdfExtractor();
  const docxExtractor = new DocxExtractor();

  it('PdfExtractor extracts text from a valid PDF buffer fixture', async () => {
    const pdfBuffer = createSamplePdfBuffer('Alex Rivera - Lead Software Architect');
    const result = await pdfExtractor.extractText(pdfBuffer);

    expect(result.text).toContain('Alex Rivera - Lead Software Architect');
    expect(result.characterCount).toBeGreaterThan(0);
    expect(result.pageCount).toBe(1);
  });

  it('DocxExtractor extracts text from a valid DOCX buffer fixture', async () => {
    const docxBuffer = await createSampleDocxBuffer('Alex Rivera - Full Stack Engineer');
    const result = await docxExtractor.extractText(docxBuffer);

    expect(result.text).toContain('Alex Rivera - Full Stack Engineer');
    expect(result.characterCount).toBeGreaterThan(0);
  });

  it('DocumentExtractionService dispatches PDF and extracts text successfully', async () => {
    const pdfBuffer = createSamplePdfBuffer('Jane Doe - Data Engineer');
    const result = await service.extractDocumentText(
      pdfBuffer,
      'jane_resume.pdf',
      'application/pdf'
    );

    expect(result.fileName).toBe('jane_resume.pdf');
    expect(result.mimeType).toBe('application/pdf');
    expect(result.text).toContain('Jane Doe - Data Engineer');
    expect(result.characterCount).toBeGreaterThan(0);
  });

  it('DocumentExtractionService dispatches DOCX and extracts text successfully', async () => {
    const docxBuffer = await createSampleDocxBuffer('John Smith - DevOps Engineer');
    const result = await service.extractDocumentText(
      docxBuffer,
      'john_resume.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );

    expect(result.fileName).toBe('john_resume.docx');
    expect(result.mimeType).toContain('wordprocessingml');
    expect(result.text).toContain('John Smith - DevOps Engineer');
    expect(result.characterCount).toBeGreaterThan(0);
  });

  it('DocumentExtractionService falls back to extension when mimeType is octet-stream', async () => {
    const pdfBuffer = createSamplePdfBuffer('Fallback PDF Test');
    const result = await service.extractDocumentText(
      pdfBuffer,
      'test.pdf',
      'application/octet-stream'
    );

    expect(result.text).toContain('Fallback PDF Test');
  });

  it('DocumentExtractionService rejects unsupported file format (e.g. image or text)', async () => {
    const txtBuffer = Buffer.from('Plain text file');

    await expect(
      service.extractDocumentText(txtBuffer, 'resume.txt', 'text/plain')
    ).rejects.toThrowError(/Unsupported document format/);
  });

  it('PdfExtractor throws error on malformed/corrupted PDF buffer', async () => {
    const corruptedBuffer = createMalformedPdfBuffer();

    await expect(pdfExtractor.extractText(corruptedBuffer)).rejects.toThrowError(
      /Failed to parse PDF document/
    );
  });

  it('DocxExtractor throws error on malformed/corrupted DOCX buffer', async () => {
    const corruptedBuffer = createMalformedDocxBuffer();

    await expect(docxExtractor.extractText(corruptedBuffer)).rejects.toThrowError(
      /Failed to parse DOCX document/
    );
  });

  it('rejects renamed text file masquerading as .pdf (magic-byte mismatch)', async () => {
    const spoofed = Buffer.from('Not actually a PDF file at all');
    await expect(
      service.extractDocumentText(spoofed, 'fake.pdf', 'application/pdf')
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_FILE_SIGNATURE',
    });
  });

  it('rejects legacy .doc / application/msword uploads cleanly', async () => {
    const buf = Buffer.from('legacy doc');
    await expect(
      service.extractDocumentText(buf, 'resume.doc', 'application/msword')
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'UNSUPPORTED_FILE_FORMAT',
    });
  });

  it('rejects macro-enabled DOCX archives containing vbaProject.bin', async () => {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file(
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>'
    );
    zip.file('_rels/.rels', '<Relationships></Relationships>');
    zip.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Hi</w:t></w:r></w:p></w:body></w:document>');
    zip.file('word/vbaProject.bin', Buffer.from('VBA_MACRO_BYTES'));
    const buf = await zip.generateAsync({ type: 'nodebuffer' });

    await expect(
      service.extractDocumentText(
        buf,
        'macros.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'MACRO_ENABLED_DOCUMENT_REJECTED',
    });
  });

  it('rejects DOCX ZIP missing required word/document.xml OOXML entry', async () => {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types></Types>');
    zip.file('_rels/.rels', '<Relationships></Relationships>');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });

    await expect(
      service.extractDocumentText(
        buf,
        'incomplete.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_DOCX_STRUCTURE',
    });
  });

  it('rejects ZIP-bomb DOCX exceeding decompressed archive limit', async () => {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types></Types>');
    zip.file('_rels/.rels', '<Relationships></Relationships>');
    zip.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Resume</w:t></w:r></w:p></w:body></w:document>');
    // Highly compressible repeated text exceeding 5MB single-entry / 10MB total ceiling
    zip.file('word/bloat.xml', 'A'.repeat(6 * 1024 * 1024));
    const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

    await expect(
      service.extractDocumentText(
        buf,
        'bomb.docx',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'DOCX_DECOMPRESSED_SIZE_EXCEEDED',
    });
  });

  it('rejects scanned/image-only PDF containing page marker text and /Subtype /Image', async () => {
    const scannedPdf = Buffer.from(
      `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 4 0 R >> >> >> endobj
4 0 obj << /Type /XObject /Subtype /Image /Width 10 /Height 10 /Length 0 >> stream
endstream endobj
trailer << /Size 5 /Root 1 0 R >>
%%EOF`,
      'binary'
    );

    await expect(
      service.extractDocumentText(scannedPdf, 'scanned.pdf', 'application/pdf')
    ).rejects.toMatchObject({
      statusCode: 422,
      code: 'SCANNED_OR_EMPTY_PDF',
    });
  });
});

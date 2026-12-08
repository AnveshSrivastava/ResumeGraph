import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { env } from '../src/config/env';
import { resumeDataSchema } from '../src/schemas/resume.schema';
import { GeminiProvider, hasUsableGeminiKey } from '../src/services/ai/gemini.provider';
import { ResumeStructurer } from '../src/services/ai/resume.structurer';
import { DocumentExtractionService } from '../src/services/extraction/document.service';
import { ResumeIngestionService } from '../src/services/resume-ingestion.service';
import { JdAlignmentService } from '../src/services/jdAlignment.service';

async function buildSyntheticDocxBuffer(lines: string[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>'
  );
  const paragraphs = lines
    .map(
      (line) =>
        `<w:p><w:r><w:t>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</w:t></w:r></w:p>`
    )
    .join('');
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

function buildSyntheticPdfBuffer(textLines: string[]): Buffer {
  const escaped = textLines.map((l) => `(${l.replace(/([()\\])/g, '\\$1')}) Tj T*`).join(' ');
  const streamContent = `BT /F1 11 Tf 48 740 Td 14 TL ${escaped} ET`;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}\nendstream endobj\n`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += o;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}

async function main() {
  const optIn = process.env.RUN_LIVE_AI_TESTS === 'true';
  const hasRealKey = hasUsableGeminiKey(env.GEMINI_API_KEY);

  if (!optIn) {
    console.log(
      JSON.stringify(
        {
          status: 'SKIPPED_OPT_IN_REQUIRED',
          liveProviderConfigured: hasRealKey,
          provider: 'gemini',
          model: env.GEMINI_MODEL,
          message:
            'Set RUN_LIVE_AI_TESTS=true with a valid GEMINI_API_KEY to execute live Gemini verification.',
        },
        null,
        2
      )
    );
    return;
  }

  if (!hasRealKey) {
    console.log(
      JSON.stringify(
        {
          status: 'INCOMPLETE_NO_LIVE_KEY',
          liveProviderConfigured: false,
          provider: 'gemini',
          model: env.GEMINI_MODEL,
          message:
            'GEMINI_API_KEY is missing or placeholder; live Gemini verification could not execute.',
        },
        null,
        2
      )
    );
    return;
  }

  const provider = new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_MODEL, env.AI_REQUEST_TIMEOUT_MS);
  const extraction = new DocumentExtractionService();
  const structurer = new ResumeStructurer(provider);
  const ingestion = new ResumeIngestionService(extraction, structurer);
  const jdService = new JdAlignmentService(provider);

  const syntheticLines = [
    'Jordan Taylor — Senior Distributed Systems Engineer',
    'Email: jordan.taylor@example.com | San Francisco, CA | https://github.com/jordantaylor',
    'Summary: Backend engineer with experience building TypeScript and PostgreSQL replication services.',
    'Experience: CloudScale Systems (2022-01 - Present) - Built deterministic DAG APIs in TypeScript and Go, cutting p95 read latency by 35%.',
    'Skills: TypeScript, Go, PostgreSQL, Docker',
    'Education: BS Computer Science, State University (2018-09 - 2022-05)',
  ];

  // 1. Live PDF extraction + Gemini structured output
  const pdfBuf = buildSyntheticPdfBuffer(syntheticLines);
  const parsedPdf = await ingestion.parseResumeUpload(pdfBuf, 'jordan-live.pdf', 'application/pdf');
  const validatedPdf = resumeDataSchema.parse(parsedPdf.draft);
  assert(validatedPdf.personalInfo.fullName.toLowerCase().includes('jordan'), 'Expected fullName Jordan');

  // 2. Live DOCX extraction + Gemini structured output
  const docxBuf = await buildSyntheticDocxBuffer(syntheticLines);
  const parsedDocx = await ingestion.parseResumeUpload(
    docxBuf,
    'jordan-live.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  );
  const validatedDocx = resumeDataSchema.parse(parsedDocx.draft);
  assert(validatedDocx.personalInfo.fullName.toLowerCase().includes('jordan'), 'Expected DOCX fullName Jordan');

  // 3. Live JD Alignment analysis (requirement extraction + deterministic score + grounded suggestions)
  const jdResult = await jdService.evaluateAlignment({
    company: 'Stripe',
    jobTitle: 'Staff Infrastructure Engineer',
    jdText:
      'Required: TypeScript, PostgreSQL, Distributed Systems, Kubernetes.\nPreferred: Go, Observability.\nMinimum 3 years backend systems experience.',
    snapshot: validatedPdf,
  });

  assert(jdResult.providerName === 'gemini', `Expected live provider gemini, got ${jdResult.providerName}`);
  assert(jdResult.modelId === env.GEMINI_MODEL, `Expected modelId ${env.GEMINI_MODEL}, got ${jdResult.modelId}`);
  assert(jdResult.fallbackReason === null, `Unexpected fallbackReason: ${jdResult.fallbackReason}`);
  assert(jdResult.requirements.length > 0, 'Expected extracted structured JD requirements');
  assert(typeof jdResult.alignmentScore === 'number', 'Expected deterministic numeric alignment score');

  console.log(
    JSON.stringify(
      {
        status: 'VERIFIED_LIVE',
        providerName: jdResult.providerName,
        modelId: jdResult.modelId,
        pdfExtractedChars: parsedPdf.characterCount,
        docxExtractedChars: parsedDocx.characterCount,
        structuredPdfExperienceCount: validatedPdf.experience.length,
        structuredDocxExperienceCount: validatedDocx.experience.length,
        extractedRequirementsCount: jdResult.requirements.length,
        alignmentScore: jdResult.alignmentScore,
        suggestionCount: jdResult.suggestions.length,
        groundedSuggestionStatuses: jdResult.suggestions.map((s) => s.groundingStatus),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('Live AI verification failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});

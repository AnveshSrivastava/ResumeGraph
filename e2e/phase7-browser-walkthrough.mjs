import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { chromium } from 'playwright';
import { createApp } from '../backend/src/app';
import { PdfExtractor } from '../backend/src/services/extraction/pdf.extractor';
import { parseEnv } from '../backend/src/config/env';
import { createTestDb, cleanTestDatabase } from '../backend/src/test/dbHelper';
import { AuthService } from '../backend/src/services/auth/auth.service';
import { PasswordService } from '../backend/src/services/auth/password.service';
import { SessionService } from '../backend/src/services/auth/session.service';
import { ResumeService } from '../backend/src/services/resume.service';
import { JdAnalysisService } from '../backend/src/services/jdAnalysis.service';
import { ResumeIngestionService } from '../backend/src/services/resume-ingestion.service';
import { DocumentExtractionService } from '../backend/src/services/extraction/document.service';
import { ResumeStructurer } from '../backend/src/services/ai/resume.structurer';
import { createSamplePdfBuffer } from '../backend/src/test/fixtures';

const ARTIFACT_OUT_DIR =
  process.argv[2] ||
  '/Users/anvesh/.gemini/antigravity/brain/2fb32092-47cc-4f08-b726-39d759221e26/scratch/phase7-e2e';

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function run() {
  await fs.mkdir(ARTIFACT_OUT_DIR, { recursive: true });
  const { pool, db } = createTestDb();
  await cleanTestDatabase(pool);

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  await fs.access(distIndex);

  const mockProvider = {
    providerName: 'claude',
    modelId: 'claude-haiku-4-5',
    isConfigured: () => true,
    async generateCompletion() {
      return {
        rawContent: JSON.stringify({
          personalInfo: {
            fullName: 'Ada Lovelace',
            headline: 'Analytical Systems Architect',
            email: 'ada@example.org',
            location: 'London, UK',
          },
          summary: 'Imported summary from PDF upload.',
          links: [{ label: 'GitHub', url: 'https://github.com/ada' }],
          experience: [
            {
              company: 'Babbage Engine Works',
              position: 'Chief Mathematician',
              startDate: '1840-01',
              isCurrent: true,
              highlights: ['Computed Bernoulli sequence tables'],
              technologies: ['Algorithms'],
            },
          ],
          projects: [],
          education: [],
          skillCategories: [
            { category: 'Core', skills: [{ name: 'Symbolic Logic', level: 'Expert' }] },
          ],
          certifications: [{ name: 'Royal Fellow', issuer: 'Academy', issueDate: '1843-01' }],
          achievements: [],
          publications: [],
          customSections: [],
        }),
      };
    },
  };

  // Start ephemeral single-origin server hosting built dist/ + real backend /api/*
  const app = express();
  const tempEnv = parseEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5433/resumegraph_test',
    SESSION_HMAC_SECRET: 'phase7-browser-e2e-hmac-secret-value-at-least-32-chars',
    CORS_ORIGIN: 'http://127.0.0.1:4179,http://localhost:4179',
    AI_RATE_LIMIT_MAX: '50',
    AUTH_RATE_LIMIT_MAX: '50',
  });

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db, tempEnv.SESSION_TTL_SECONDS);
  const authService = new AuthService(db, passwordService, sessionService, tempEnv);
  const resumeService = new ResumeService(db);
  const jdAnalysisService = new JdAnalysisService(db);
  const ingestionService = new ResumeIngestionService(
    new DocumentExtractionService(),
    new ResumeStructurer(mockProvider)
  );

  const backendApp = createApp(tempEnv, {
    authService,
    sessionService,
    resumeService,
    resumeIngestionService: ingestionService,
    jdAnalysisService,
  });

  app.use('/api', (req, res, next) => {
    // Re-attach original /api prefix and forward to backendApp
    req.url = `/api${req.url === '/' ? '' : req.url}`;
    backendApp(req, res, next);
  });
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(distIndex);
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(4179, '127.0.0.1', resolve));
  const baseUrl = 'http://127.0.0.1:4179';

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    // 1. Register user via real AuthModal
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Create Free Account/i }).click();
    await page.locator('#auth-full-name').fill('Linus User');
    await page.locator('#auth-email').fill('linus-e2e@example.com');
    await page.locator('#auth-password').fill('Browser-Test-Pass-2026!');
    await page.locator('form button[type="submit"]').click();

    await page.getByText(/Building Your Personal Resume Engine/i).waitFor({ timeout: 10000 });
    // Clear expected pre-auth /api/auth/me 401 session probe before asserting zero post-auth console errors
    consoleErrors.length = 0;

    // 2. Manual onboarding creation WITHOUT fabricated defaults
    await page.getByPlaceholder(/e.g. Jane Doe/i).fill('Linus Torvalds');
    for (let s = 1; s < 5; s++) {
      await page.getByRole('button', { name: /Continue/i }).click();
    }
    await page.getByRole('button', { name: /Create Resume in PostgreSQL/i }).click();
    await page.getByText(/SYNCED WITH POSTGRESQL/i).waitFor({ timeout: 10000 });

    // Verify no fake defaults were persisted
    await page.getByRole('button', { name: /^Preview$/i }).click();
    const previewHtml = await page.locator('#printable-resume-page').innerText();
    assert(!previewHtml.includes('University of Technology'), 'Must not fabricate University of Technology');
    assert(!previewHtml.includes('Core Application Engine'), 'Must not fabricate Core Application Engine');

    // Make an unsaved draft edit on manual resume before testing import cancellation
    await page.getByRole('button', { name: /^Editor$/i }).click();
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    await page.locator('#resume-summary-textarea').fill('Linus unsaved draft summary MUST survive cancel!');
    await page.getByText(/UNSAVED LOCAL DRAFT/i).waitFor({ timeout: 5000 });

    // 3. Import Review & Cancellation (preserves unsaved draft)
    const samplePdfPath = path.join(ARTIFACT_OUT_DIR, 'ada-import.pdf');
    await fs.writeFile(
      samplePdfPath,
      createSamplePdfBuffer('Ada Lovelace - Analytical Systems Architect\nBabbage Engine Works\nUnmapped Fellowship Line XYZ')
    );

    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles(samplePdfPath);
    await page.getByText(/Review Structured Import: ada-import\.pdf/i).waitFor({ timeout: 10000 });

    // Cancel import -> active resume and unsaved edit survive
    await page.getByRole('button', { name: /^Cancel$/i }).click();
    await page.getByText(/Review Structured Import/i).waitFor({ state: 'detached', timeout: 5000 });
    const survivedVal = await page.locator('#resume-summary-textarea').inputValue();
    assert(survivedVal === 'Linus unsaved draft summary MUST survive cancel!', 'Unsaved draft must survive import cancel');

    // Re-upload and Confirm Import
    await fileInput.setInputFiles(samplePdfPath);
    await page.getByText(/Review Structured Import: ada-import\.pdf/i).waitFor({ timeout: 10000 });
    await page.locator('#import-review-title-input').fill('Ada E2E Verified Resume');
    await page.getByRole('button', { name: /Confirm & Save Resume/i }).click();
    await page.getByText(/Imported "Ada E2E Verified Resume" into PostgreSQL/i).waitFor({ timeout: 10000 });

    // Dismiss floating BYTE speech bubble if open (real user interaction)
    const dismissCompanionBtn = page.getByTitle('Dismiss message');
    if (await dismissCompanionBtn.isVisible().catch(() => false)) {
      await dismissCompanionBtn.click();
    }

    // 4. Complete Canonical Editor edits: Education YYYY-MM, Custom Section + Nested Link, Visibility Toggle, Multi-page content
    await page.getByRole('button', { name: /^Education/i }).click();
    await page.getByRole('button', { name: /Add Education/i }).click();
    const eduCard = page.locator('main div.p-5').first();
    await eduCard.locator('input').nth(0).fill('Helsinki University');
    await eduCard.locator('input').nth(1).fill('M.S.');
    await eduCard.locator('input').nth(2).fill('Computer Science');
    const eduStartInput = page.locator('input[id^="edu-start-"]').first();
    const eduEndInput = page.locator('input[id^="edu-end-"]').first();
    await eduStartInput.fill('2018-09');
    await eduEndInput.fill('2022-05');

    // Add Profile Links (including duplicate GitHub label)
    await page.getByRole('button', { name: /Profile Links/i }).click();
    await page.getByRole('button', { name: /Add Link/i }).click();
    const linkInputs = page.locator('main input[placeholder="GitHub, Portfolio, Blog..."]');
    await linkInputs.last().fill('GitHub');
    const urlInputs = page.locator('main input[placeholder="https://..."]');
    await urlInputs.last().fill('https://github.com/ada-research');

    // Add Custom Section + Entry + Nested Link
    await page.getByRole('button', { name: /Add Custom Section/i }).click();
    await page.locator('input[id^="custom-section-title-"]').fill('Kernel Talks');
    await page.getByRole('button', { name: /Add Entry$/i }).click();
    await page.getByPlaceholder(/e\.g\. Kubernetes SIG Maintainer/i).fill('Linux Plumbers Keynote');
    await page.getByRole('button', { name: /Add Entry Link/i }).click();
    await page.getByPlaceholder(/Label \(e\.g\. Slides\)/i).fill('Slides');
    await page.locator('input[placeholder="https://..."]').last().fill('https://example.org/slides');

    // Hide Certifications section
    await page.getByTitle(/Hide Certifications in exports/i).click();

    // Add multi-page Experience entries so PDF genuinely spans 2+ pages
    await page.getByRole('button', { name: /Work Experience/i }).click();
    for (let i = 1; i <= 7; i++) {
      await page.getByRole('button', { name: /Add Position/i }).click();
      const topCard = page.locator('main div.p-5').first();
      await topCard.locator('input').nth(0).fill(`Systems Org ${i}`);
      await topCard.locator('input').nth(1).fill(`Staff Architect ${i}`);
      await topCard.locator('input').nth(2).fill('Remote');
      for (let b = 1; b <= 3; b++) {
        await topCard.getByRole('button', { name: /Add Bullet Point/i }).click();
        await topCard.locator('textarea').last().fill(
          `Engineered fault-tolerant subsystem ${i}.${b} achieving 99.99% SLA across distributed clusters with deterministic replication and low tail latency.`
        );
      }
    }

    // Commit to real PostgreSQL
    await page.getByRole('button', { name: /Commit \*/i }).click();
    await page.locator('#commit-message-input').fill('Phase 7 full E2E commit');
    await page.getByRole('button', { name: /Snapshot & Commit/i }).click();
    await page.getByText(/SYNCED WITH POSTGRESQL/i).waitFor({ timeout: 10000 });

    // 5. Reload page and verify round-trip fidelity from PostgreSQL
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByText(/SYNCED WITH POSTGRESQL/i).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /^Education/i }).click();
    const reloadedStart = await page.locator('input[id^="edu-start-"]').first().inputValue();
    const reloadedEnd = await page.locator('input[id^="edu-end-"]').first().inputValue();
    assert(reloadedStart === '2018-09', `Expected 2018-09 after reload, got ${reloadedStart}`);
    assert(reloadedEnd === '2022-05', `Expected 2022-05 after reload, got ${reloadedEnd}`);

    // Make an uncommitted draft edit BEFORE opening Preview & Exporting
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    await page.locator('#resume-summary-textarea').fill('UNCOMMITTED BROWSER DRAFT SUMMARY');
    await page.getByText(/UNSAVED LOCAL DRAFT/i).waitFor({ timeout: 5000 });

    // 6. Preview Working Draft vs Immutable Commit + Hidden Section Check
    await page.getByRole('button', { name: /^Preview$/i }).click();
    await page.locator('#printable-resume-page').waitFor();
    const draftPreviewText = await page.locator('#printable-resume-page').innerText();
    assert(draftPreviewText.includes('UNCOMMITTED BROWSER DRAFT SUMMARY'), 'Working draft preview must show uncommitted edit');
    assert(draftPreviewText.includes('Kernel Talks'.toUpperCase()) || draftPreviewText.includes('KERNEL TALKS'), 'Custom section must appear in preview');
    assert(draftPreviewText.includes('Helsinki University'), 'Education must appear in preview');
    assert(!draftPreviewText.includes('Royal Fellow'), 'Hidden Certifications must NOT appear in presentation preview');

    // Switch to Immutable Commit and verify committed text shown WITHOUT mutating working draft
    await page.getByRole('button', { name: /Immutable Commit/i }).click();
    const commitPreviewText = await page.locator('#printable-resume-page').innerText();
    assert(commitPreviewText.includes('Imported summary from PDF upload.'), 'Commit preview must show committed summary');
    assert(!commitPreviewText.includes('UNCOMMITTED BROWSER DRAFT SUMMARY'), 'Commit preview must not show uncommitted summary');

    // Switch back to Working Draft for exports
    await page.getByRole('button', { name: /Working Draft/i }).click();

    // 7. JSON & Plaintext Downloads
    const [txtDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download \.TXT/i }).click(),
    ]);
    const txtPath = path.join(ARTIFACT_OUT_DIR, txtDownload.suggestedFilename());
    await txtDownload.saveAs(txtPath);
    const txtContent = await fs.readFile(txtPath, 'utf8');
    assert(txtContent.includes('UNCOMMITTED BROWSER DRAFT SUMMARY'), 'Plaintext export must include draft summary');
    assert(txtContent.includes('KERNEL TALKS'), 'Plaintext export must include custom sections');
    assert(!txtContent.includes('Royal Fellow'), 'Plaintext export must omit hidden Certifications');

    await page.getByRole('button', { name: /Export JSON/i }).click();
    const [jsonFullDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download \.JSON/i }).click(),
    ]);
    const jsonFullPath = path.join(ARTIFACT_OUT_DIR, jsonFullDownload.suggestedFilename());
    await jsonFullDownload.saveAs(jsonFullPath);
    const jsonFullParsed = JSON.parse(await fs.readFile(jsonFullPath, 'utf8'));
    assert(jsonFullParsed.sourceType === 'working_draft', 'Working draft JSON must mark working_draft');
    assert(jsonFullParsed.commitId === undefined, 'Working draft JSON must not claim commitId');
    assert(Boolean(jsonFullParsed.baseCommitId), 'Working draft JSON must include baseCommitId');
    assert(jsonFullParsed.isCompleteCanonicalSnapshot === true, 'Default JSON includes hidden sections');
    assert(jsonFullParsed.resume.certifications.length === 1, 'Full JSON retains hidden Certifications');

    // Uncheck "Include hidden sections" -> filtered subset JSON
    await page.getByLabel(/Include hidden sections/i).uncheck();
    const [jsonSubsetDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download \.JSON/i }).click(),
    ]);
    const jsonSubsetPath = path.join(ARTIFACT_OUT_DIR, jsonSubsetDownload.suggestedFilename());
    await jsonSubsetDownload.saveAs(jsonSubsetPath);
    const jsonSubsetParsed = JSON.parse(await fs.readFile(jsonSubsetPath, 'utf8'));
    assert(jsonSubsetParsed.exportScope === 'visible_sections_subset', 'Filtered JSON marks subset scope');
    assert(jsonSubsetParsed.isCompleteCanonicalSnapshot === false, 'Filtered JSON is not complete canonical snapshot');
    assert(jsonSubsetParsed.resume.certifications.length === 0, 'Filtered JSON excludes hidden certifications');
    await page.getByRole('button', { name: /^Close$/i }).click();

    // 8. Real Chromium Multi-Page A4 PDF Rendering + Inspection
    // Capture screenshot under print media emulation for visual inspection
    await page.emulateMedia({ media: 'print' });
    await page.screenshot({
      path: path.join(ARTIFACT_OUT_DIR, 'print-media-preview-page1.png'),
      fullPage: false,
    });
    const renderedPdfPath = path.join(ARTIFACT_OUT_DIR, 'rendered-resume-e2e.pdf');
    await page.pdf({
      path: renderedPdfPath,
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
    await page.emulateMedia({ media: 'screen' });

    // Trigger window.print stub test for document.title restoration check
    await page.evaluate(() => {
      window.print = () => {};
    });
    const titleBefore = await page.title();
    await page.getByRole('button', { name: /Export PDF/i }).click();
    await page.waitForTimeout(1600);
    const titleAfter = await page.title();
    assert(titleAfter === titleBefore, `document.title not restored cleanly (${titleBefore} vs ${titleAfter})`);

    // Confirm unsaved draft STILL intact in Editor after all exports
    await page.getByRole('button', { name: /^Editor$/i }).click();
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    const afterExportsVal = await page.locator('#resume-summary-textarea').inputValue();
    assert(
      afterExportsVal === 'UNCOMMITTED BROWSER DRAFT SUMMARY',
      'Unsaved working draft must remain intact after JSON, TXT, and PDF exports'
    );

    // Parse the rendered PDF bytes using PdfExtractor to inspect page count and extracted text
    const pdfBytes = await fs.readFile(renderedPdfPath);
    const pdfExtractor = new PdfExtractor();
    const parsedPdf = await pdfExtractor.extractText(pdfBytes);
    const collapsedPdfText = parsedPdf.text.replace(/\s+/g, '').toUpperCase();
    const pdfSummary = {
      pageCount: parsedPdf.pageCount ?? 0,
      characterCount: parsedPdf.characterCount,
      hasDraftSummary: parsedPdf.text.includes('UNCOMMITTED BROWSER DRAFT SUMMARY'),
      hasEducationDates: parsedPdf.text.includes('2018-09') && parsedPdf.text.includes('2022-05'),
      hasCustomSection:
        (collapsedPdfText.includes('KERNELTALKS') || parsedPdf.text.includes('Kernel Talks')) &&
        parsedPdf.text.includes('Linux Plumbers Keynote'),
      hasHiddenCerts: parsedPdf.text.includes('Royal Fellow'),
      hasChromeLeak:
        parsedPdf.text.includes('PostgreSQL Record') ||
        parsedPdf.text.includes('Analyze Target Job') ||
        parsedPdf.text.includes('Download .TXT'),
    };

    assert(pdfSummary.pageCount >= 2, `Expected multi-page PDF (>=2 pages), got ${pdfSummary.pageCount}`);
    assert(pdfSummary.hasDraftSummary, 'Rendered PDF missing draft summary');
    assert(pdfSummary.hasEducationDates, 'Rendered PDF missing education YYYY-MM dates');
    assert(pdfSummary.hasCustomSection, 'Rendered PDF missing custom section');
    assert(!pdfSummary.hasHiddenCerts, 'Rendered PDF leaked hidden certifications');
    assert(!pdfSummary.hasChromeLeak, 'Rendered PDF leaked UI/toolbar chrome');
    assert(consoleErrors.length === 0, `Unexpected browser console errors: ${consoleErrors.join('; ')}`);
    assert(pageErrors.length === 0, `Unexpected browser page errors: ${pageErrors.join('; ')}`);

    // Render Page 1 & Page 2 of the generated PDF in Chromium's built-in viewer for visual inspection?
    // Or load PDF bytes in a helper page? Note Chromium headless screenshot of local PDF or rendered print page.
    console.log(
      JSON.stringify(
        {
          status: 'PASSED',
          renderedPdfPath,
          txtPath,
          jsonFullPath,
          jsonSubsetPath,
          screenshotPath: path.join(ARTIFACT_OUT_DIR, 'print-media-preview-page1.png'),
          pdfSummary,
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
    await cleanTestDatabase(pool);
    await pool.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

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
import { ApplicationService } from '../backend/src/services/application.service';

const ARTIFACT_OUT_DIR =
  process.argv[2] ||
  '/Users/anvesh/.gemini/antigravity/brain/2fb32092-47cc-4f08-b726-39d759221e26/scratch/phase8-e2e';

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

  const portHolder = { port: 0 };
  const hostEnv = (origin) =>
    parseEnv({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ||
        'postgresql://postgres:postgres@localhost:5433/resumegraph_test',
      SESSION_HMAC_SECRET: 'phase8-playwright-e2e-hmac-secret-value-at-least-32-chars',
      CORS_ORIGIN: origin,
      AI_RATE_LIMIT_MAX: '200',
      AUTH_RATE_LIMIT_MAX: '200',
    });

  // Allocate ephemeral server port first so CORS_ORIGIN matches exact origin
  const probeServer = http.createServer();
  await new Promise((resolve) => probeServer.listen(0, '127.0.0.1', resolve));
  portHolder.port = probeServer.address().port;
  await new Promise((resolve) => probeServer.close(resolve));

  const baseUrl = `http://127.0.0.1:${portHolder.port}`;
  const envCfg = hostEnv(baseUrl);

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db, envCfg.SESSION_TTL_SECONDS);
  const authService = new AuthService(db, passwordService, sessionService, envCfg);
  const resumeService = new ResumeService(db);
  const jdAnalysisService = new JdAnalysisService(db);
  const applicationService = new ApplicationService(db);

  const apiApp = createApp(envCfg, {
    authService,
    sessionService,
    resumeService,
    jdAnalysisService,
    applicationService,
  });

  const hostApp = express();
  hostApp.use(express.static(distDir));
  hostApp.use(apiApp);
  hostApp.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(distIndex);
  });

  const server = http.createServer(hostApp);
  await new Promise((resolve) => server.listen(portHolder.port, '127.0.0.1', resolve));

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 920 },
    acceptDownloads: true,
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    // 1. Register user + create Resume A with multi-page Experience entries for C1 PDF check
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Create Free Account/i }).click();
    await page.locator('#auth-full-name').fill('Ada E2E Phase8');
    await page.locator('#auth-email').fill('ada-p8-e2e@example.com');
    await page.locator('#auth-password').fill('Browser-Test-Pass-2026!');
    await page.locator('form button[type="submit"]').click();

    await page.getByText(/Building Your Personal Resume Engine/i).waitFor({ timeout: 10000 });
    consoleErrors.length = 0;

    await page.getByPlaceholder(/e.g. Jane Doe/i).fill('Ada Lovelace');
    for (let s = 1; s < 5; s++) {
      await page.getByRole('button', { name: /Continue/i }).click();
    }
    await page.getByRole('button', { name: /Create Resume in PostgreSQL/i }).click();
    await page.getByText(/SYNCED WITH POSTGRESQL/i).waitFor({ timeout: 10000 });

    const dismissCompanionBtn = page.getByTitle('Dismiss message');
    if (await dismissCompanionBtn.isVisible().catch(() => false)) {
      await dismissCompanionBtn.click();
    }

    // Add C1 summary and multi-page experience items so SubmittedResumeModal produces a >=2-page PDF
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    await page.locator('#resume-summary-textarea').fill('C1 IMMUTABLE SUBMITTED SUMMARY CONTENT');

    await page.getByRole('button', { name: /Work Experience/i }).click();
    for (let i = 1; i <= 9; i++) {
      await page.getByRole('button', { name: /Add Position/i }).click();
      const topCard = page.locator('main div.p-5').first();
      await topCard.locator('input').nth(0).fill(`Analytical Lab ${i}`);
      await topCard.locator('input').nth(1).fill(`Principal Systems Architect ${i}`);
      await topCard.locator('input').nth(2).fill('London, UK');
      for (let b = 1; b <= 3; b++) {
        await topCard.getByRole('button', { name: /Add Bullet Point/i }).click();
        await topCard.locator('textarea').last().fill(
          `Built deterministic replication protocol ${i}.${b} sustaining 99.99% SLA across distributed PostgreSQL clusters.`
        );
      }
    }

    await page.getByRole('button', { name: /Commit \*/i }).click();
    await page.locator('#commit-message-input').fill('Commit C1 baseline for applications');
    await page.getByRole('button', { name: /Snapshot & Commit/i }).click();
    await page.getByText(/SYNCED WITH POSTGRESQL/i).waitFor({ timeout: 10000 });

    // Grab active Resume A ID & C1 ID via /api/resumes for direct verification comparison
    const resumesResp = await page.evaluate(async () => {
      const r = await fetch('/api/resumes');
      return r.json();
    });
    const resumeAId = resumesResp.data[0].id;
    const graphAResp = await page.evaluate(async (id) => {
      const r = await fetch(`/api/resumes/${id}`);
      return r.json();
    }, resumeAId);
    const c1Id = graphAResp.data.headCommit.id;

    // 2. Open Applications tracker -> verify empty state, create Saved opportunity -> select C1 -> Submit
    await page.getByRole('button', { name: /Applications/i }).click();
    await page.getByText(/No Applications Recorded Yet/i).waitFor({ timeout: 8000 });

    await page.getByRole('button', { name: /Log First Opportunity/i }).click();
    await page.locator('#app-company-input').fill('Acme Distributed Systems');
    await page.locator('#app-role-input').fill('Staff Infrastructure Engineer');
    await page.getByRole('button', { name: /Save to Pipeline/i }).click();

    await page.getByText(/Selected Target Resume Provenance/i).waitFor({ timeout: 8000 });
    await page.getByLabel(/Target commit/i).selectOption(c1Id);
    await page.getByLabel(/Next application stage/i).selectOption('applied');
    await page.getByRole('button', { name: /Submit Application/i }).click();
    await page.getByRole('button', { name: /Confirm & Submit Application|Confirm & Lock Submission/i }).click();
    await page.getByText(/Locked Resume Submission Provenance/i).waitFor({ timeout: 8000 });

    // 3. Advance through Online Assessment -> Interview -> Interview -> Accidental Offer -> Correction -> Rejected
    await page.getByLabel(/Next application stage/i).selectOption('online_assessment');
    await page.getByPlaceholder(/Round details/i).fill('Passed systems benchmark');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#3/i).waitFor({ timeout: 5000 });

    await page.getByLabel(/Next application stage/i).selectOption('interview');
    await page.getByPlaceholder(/Round details/i).fill('Onsite architecture loop');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#4/i).waitFor({ timeout: 5000 });

    await page.getByLabel(/Next application stage/i).selectOption('offer');
    await page.getByPlaceholder(/Round details/i).fill('Accidental click');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#5/i).waitFor({ timeout: 5000 });

    // Correct accidental Offer -> Interview
    await page.getByLabel(/Correct Latest Accidental Transition/i).check();
    await page.getByLabel(/Next application stage/i).selectOption('interview');
    await page.getByPlaceholder(/Explain why the latest transition/i).fill('Clicked Offer by mistake');
    await page.getByRole('button', { name: /Record Correction/i }).click();
    await page.getByText(/#6/i).waitFor({ timeout: 5000 });

    // Advance to Rejected
    await page.getByLabel(/Next application stage/i).selectOption('rejected');
    await page.getByPlaceholder(/Round details/i).fill('Closed after committee review');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#7/i).waitFor({ timeout: 5000 });

    const effectiveText = await page.getByText(/Effective Stages:/i).innerText();
    assert(!effectiveText.includes('Offer'), `Effective stages must exclude corrected Offer: ${effectiveText}`);
    assert(effectiveText.includes('Rejected'), `Effective stages missing Rejected: ${effectiveText}`);

    // Close drawer
    await page.getByRole('button', { name: /Close application drawer/i }).click();

    // 4. Return to Editor -> Commit C2 + leave an uncommitted local draft tweak
    await page.getByRole('button', { name: /^Editor$/i }).click();
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    await page.locator('#resume-summary-textarea').fill('NEWER COMMIT C2 SUMMARY DIFFERENT');
    await page.getByRole('button', { name: /Commit \*/i }).click();
    await page.locator('#commit-message-input').fill('Commit C2 newer head');
    await page.getByRole('button', { name: /Snapshot & Commit/i }).click();
    await page.getByText(/SYNCED WITH POSTGRESQL/i).waitFor({ timeout: 10000 });

    await page.locator('#resume-summary-textarea').fill('UNCOMMITTED BROWSER DRAFT MUST SURVIVE');
    await page.getByText(/UNSAVED LOCAL DRAFT/i).waitFor({ timeout: 5000 });

    // 5. Return to Applications -> Inspect Submitted Resume -> verify C1 content, not C2 or Draft
    await page.getByRole('button', { name: /Applications/i }).click();
    await page.getByRole('button', { name: /Inspect Submitted Resume/i }).click();
    await page.getByText(/Submitted Resume Inspection — Acme Distributed Systems/i).waitFor({ timeout: 8000 });
    await page.locator('#printable-resume-page').waitFor({ timeout: 8000 });

    const modalPreviewText = await page.locator('#printable-resume-page').innerText();
    assert(modalPreviewText.includes('C1 IMMUTABLE SUBMITTED SUMMARY CONTENT'), 'Modal must show original C1 summary');
    assert(!modalPreviewText.includes('NEWER COMMIT C2 SUMMARY DIFFERENT'), 'Modal must NOT show newer C2 summary');
    assert(!modalPreviewText.includes('UNCOMMITTED BROWSER DRAFT MUST SURVIVE'), 'Modal must NOT show uncommitted draft');

    // 6. Export TXT, JSON, AND real multi-page PDF directly from SubmittedResumeModal!
    const [txtDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download \.TXT/i }).click(),
    ]);
    const txtPath = path.join(ARTIFACT_OUT_DIR, `modal-${txtDownload.suggestedFilename()}`);
    await txtDownload.saveAs(txtPath);
    const txtContent = await fs.readFile(txtPath, 'utf8');
    assert(txtContent.includes('C1 IMMUTABLE SUBMITTED SUMMARY CONTENT'), 'Modal TXT export must contain C1 summary');
    assert(!txtContent.includes('NEWER COMMIT C2 SUMMARY DIFFERENT'), 'Modal TXT export must exclude C2');

    await page.getByRole('button', { name: /Export JSON/i }).click();
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download \.JSON/i }).click(),
    ]);
    const jsonPath = path.join(ARTIFACT_OUT_DIR, `modal-${jsonDownload.suggestedFilename()}`);
    await jsonDownload.saveAs(jsonPath);
    const jsonParsed = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
    assert(jsonParsed.sourceType === 'commit', 'Modal JSON must mark commit');
    assert(jsonParsed.commitId === c1Id, `Modal JSON commitId mismatch: expected ${c1Id}, got ${jsonParsed.commitId}`);
    assert(jsonParsed.resume.summary === 'C1 IMMUTABLE SUBMITTED SUMMARY CONTENT', 'Modal JSON resume summary mismatch');
    await page.getByRole('button', { name: /^Close$/i }).click();

    // Real Chromium Multi-Page Print-to-PDF inside SubmittedResumeModal (testing print isolation!)
    const renderedPdfPath = path.join(ARTIFACT_OUT_DIR, 'submitted-modal-e2e.pdf');
    await page.emulateMedia({ media: 'print' });
    await page.pdf({
      path: renderedPdfPath,
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
    await page.emulateMedia({ media: 'screen' });

    const pdfBytes = await fs.readFile(renderedPdfPath);
    const parsedPdf = await new PdfExtractor().extractText(pdfBytes);
    const pdfSummary = {
      pageCount: parsedPdf.pageCount ?? 0,
      characterCount: parsedPdf.characterCount,
      hasC1Summary: parsedPdf.text.includes('C1 IMMUTABLE SUBMITTED SUMMARY CONTENT'),
      hasC2Leak: parsedPdf.text.includes('NEWER COMMIT C2 SUMMARY DIFFERENT'),
      hasDraftLeak: parsedPdf.text.includes('UNCOMMITTED BROWSER DRAFT MUST SURVIVE'),
      hasModalOrTrackerChromeLeak:
        parsedPdf.text.includes('Submitted Resume Inspection') ||
        parsedPdf.text.includes('Application Pipeline Ledger') ||
        parsedPdf.text.includes('Close Inspection') ||
        parsedPdf.text.includes('Acme Distributed Systems'),
    };
    assert(pdfSummary.pageCount >= 2, `Expected multi-page modal PDF (>=2 pages), got ${pdfSummary.pageCount}`);
    assert(pdfSummary.hasC1Summary, 'Rendered modal PDF missing C1 summary');
    assert(!pdfSummary.hasC2Leak, 'Rendered modal PDF leaked C2 summary');
    assert(!pdfSummary.hasDraftLeak, 'Rendered modal PDF leaked uncommitted draft');
    assert(!pdfSummary.hasModalOrTrackerChromeLeak, 'Rendered modal PDF leaked modal chrome or tracker board!');

    // Close modal & return to Editor -> confirm uncommitted draft STILL intact!
    await page.getByRole('button', { name: /Close Inspection/i }).click();
    await page.getByRole('button', { name: /^Editor$/i }).click();
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    const afterInspectDraft = await page.locator('#resume-summary-textarea').inputValue();
    assert(
      afterInspectDraft === 'UNCOMMITTED BROWSER DRAFT MUST SURVIVE',
      'Draft edit must remain untouched after SubmittedResumeModal inspect & exports'
    );

    // 7. Edit metadata & delete a second application cleanly
    await page.getByRole('button', { name: /Applications/i }).click();
    await page.getByRole('button', { name: /Log Application/i }).click();
    await page.locator('#app-company-input').fill('Temp Delete Corp');
    await page.locator('#app-role-input').fill('Temp Role');
    await page.getByRole('button', { name: /Save to Pipeline/i }).click();
    await page.getByText(/Temp Delete Corp — Temp Role/i).waitFor({ timeout: 8000 });

    await page.getByRole('button', { name: /Save Details/i }).click();
    await page.getByText(/• v2/i).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /Delete Record/i }).click();
    await page.getByRole('button', { name: /Yes, Delete/i }).click();
    await page.getByRole('heading', { name: 'Temp Delete Corp', exact: true }).waitFor({
      state: 'detached',
      timeout: 5000,
    });

    // 8. Create second resume ("Second Resume B") and verify resume-switch isolation
    await page.getByRole('button', { name: /Save as New Resume/i }).click();
    await page.locator('#new-resume-title-input').fill('Second Resume B');
    await page.getByRole('button', { name: /Create Independent Resume/i }).click();
    await page.getByText(/Created independent resume/i).waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: /Applications/i }).click();
    await page.getByText(/No Applications Recorded Yet/i).waitFor({ timeout: 8000 });
    const acmeVisibleOnB = await page.getByText('Acme Distributed Systems').isVisible().catch(() => false);
    assert(!acmeVisibleOnB, 'Resume A application leaked onto Resume B!');

    assert(consoleErrors.length === 0, `Unexpected browser console errors: ${consoleErrors.join('; ')}`);
    assert(pageErrors.length === 0, `Unexpected browser page errors: ${pageErrors.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASSED',
          renderedPdfPath,
          txtPath,
          jsonPath,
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

import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { chromium } from 'playwright';
import { createApp } from '../backend/src/app';
import { parseEnv } from '../backend/src/config/env';
import { createTestDb, cleanTestDatabase } from '../backend/src/test/dbHelper';
import { AuthService } from '../backend/src/services/auth/auth.service';
import { PasswordService } from '../backend/src/services/auth/password.service';
import { SessionService } from '../backend/src/services/auth/session.service';
import { ResumeService } from '../backend/src/services/resume.service';
import { JdAnalysisService } from '../backend/src/services/jdAnalysis.service';
import { ApplicationService } from '../backend/src/services/application.service';
import { AnalyticsService } from '../backend/src/services/analytics.service';

const ARTIFACT_OUT_DIR =
  process.argv[2] ||
  '/Users/anvesh/.gemini/antigravity/brain/2fb32092-47cc-4f08-b726-39d759221e26/scratch/phase9-e2e';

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

  const probeServer = http.createServer();
  await new Promise((resolve) => probeServer.listen(0, '127.0.0.1', resolve));
  const port = probeServer.address().port;
  await new Promise((resolve) => probeServer.close(resolve));

  const baseUrl = `http://127.0.0.1:${port}`;
  const envCfg = parseEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5433/resumegraph_test',
    SESSION_HMAC_SECRET: 'phase9-playwright-e2e-hmac-secret-value-at-least-32-chars',
    CORS_ORIGIN: baseUrl,
    AI_RATE_LIMIT_MAX: '200',
    AUTH_RATE_LIMIT_MAX: '200',
  });

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db, envCfg.SESSION_TTL_SECONDS);
  const authService = new AuthService(db, passwordService, sessionService, envCfg);
  const resumeService = new ResumeService(db);
  const jdAnalysisService = new JdAnalysisService(db);
  const applicationService = new ApplicationService(db);
  const analyticsService = new AnalyticsService(db);

  const apiApp = createApp(envCfg, {
    authService,
    sessionService,
    resumeService,
    jdAnalysisService,
    applicationService,
    analyticsService,
  });

  const hostApp = express();
  hostApp.use(express.static(distDir));
  hostApp.use(apiApp);
  hostApp.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(distIndex);
  });

  const server = http.createServer(hostApp);
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 920 },
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  try {
    // 1. Register user & create initial resume C1 via real OnboardingWizard
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Create Free Account/i }).click();
    await page.locator('#auth-full-name').fill('Ada Empirical P9');
    await page.locator('#auth-email').fill('ada-p9-e2e@example.com');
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

    // Add initial summary + skill in Editor and commit (feat -> editing commit #1)
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    await page.locator('#resume-summary-textarea').fill('Distributed TypeScript & PostgreSQL Architect');
    await page.getByRole('button', { name: /^Skills/i }).click();
    await page.getByRole('button', { name: /Add Category/i }).click();
    await page.locator('main input[placeholder="Category Name *"]').first().fill('Systems');
    await page.getByRole('button', { name: /Add Skill Entry/i }).first().click();
    await page.locator('main input[placeholder="Skill Name *"]').last().fill('Rust');

    await page.getByRole('button', { name: /Commit \*/i }).click();
    await page.locator('#commit-message-input').fill('Add Rust and Systems summary');
    await page.getByRole('button', { name: /Snapshot & Commit/i }).click();
    await page.getByText(/SYNCED WITH POSTGRESQL/i).waitFor({ timeout: 10000 });

    // 2. Run JD Alignment on current HEAD commit via API inside browser session
    const meta = await page.evaluate(async () => {
      const r = await fetch('/api/resumes');
      const list = await r.json();
      const resumeId = list.data[0].id;
      const g = await (await fetch(`/api/resumes/${resumeId}`)).json();
      return {
        resumeId,
        branchId: g.data.activeBranch.id,
        headCommitId: g.data.headCommit.id,
      };
    });

    await page.getByRole('button', { name: /JD Alignment/i }).click();
    await page.locator('#jd-company-input').fill('Stripe');
    await page.locator('#jd-role-input').fill('Staff Systems Engineer');
    await page.locator('#jd-text-input').fill('Required: Rust, PostgreSQL, Kubernetes\nPreferred: GraphQL');
    await page.getByRole('button', { name: /Analyze JD Alignment/i }).click();
    await page.getByText(/JD Alignment Score \(Heuristic\)/i).waitFor({ timeout: 10000 });
    await page.getByLabel(/Close JD Alignment Studio/i).click();

    // 3. Log unsubmitted saved->withdrawn app AND submitted app with 2 interviews + corrected accidental offer -> rejected
    await page.getByRole('button', { name: /Applications/i }).click();
    await page.getByRole('button', { name: /Log First Opportunity/i }).click();
    await page.locator('#app-company-input').fill('PreWithdraw Corp');
    await page.locator('#app-role-input').fill('Backend Eng');
    await page.getByRole('button', { name: /Save to Pipeline/i }).click();
    await page.getByText(/Selected Target Resume Provenance/i).waitFor({ timeout: 8000 });
    await page.getByLabel(/Next application stage/i).selectOption('withdrawn');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByRole('button', { name: /Close application drawer/i }).click();

    await page.getByRole('button', { name: /Log Application/i }).click();
    await page.getByRole('button', { name: /Submit Application \(Lock Commit\)/i }).click();
    await page.locator('#app-company-input').fill('Stripe');
    await page.locator('#app-role-input').fill('Staff Systems Engineer');
    await page.getByLabel(/Compatible JD analysis picker/i).locator('option', { hasText: 'Stripe' }).waitFor({ state: 'attached', timeout: 8000 });
    await page.getByLabel(/Compatible JD analysis picker/i).selectOption({ index: 1 });
    await page.getByRole('button', { name: /Review & Submit/i }).click();
    await page.getByRole('button', { name: /Confirm & Submit Application/i }).click();
    await page.getByText(/Locked Resume Submission Provenance/i).waitFor({ timeout: 8000 });

    // Record 2 interviews, accidental offer, correction back to interview, then rejected
    await page.getByLabel(/Next application stage/i).selectOption('interview');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#2/i).waitFor({ timeout: 5000 });

    await page.getByLabel(/Next application stage/i).selectOption('interview');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#3/i).waitFor({ timeout: 5000 });

    await page.getByLabel(/Next application stage/i).selectOption('offer');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#4/i).waitFor({ timeout: 5000 });

    await page.getByLabel(/Correct Latest Accidental Transition/i).check();
    await page.getByLabel(/Next application stage/i).selectOption('interview');
    await page.getByPlaceholder(/Explain why the latest transition/i).fill('Erroneous offer fixed');
    await page.getByRole('button', { name: /Record Correction/i }).click();
    await page.getByText(/#5/i).waitFor({ timeout: 5000 });

    await page.getByLabel(/Next application stage/i).selectOption('rejected');
    await page.getByRole('button', { name: /Record Stage Transition/i }).click();
    await page.getByText(/#6/i).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /Close application drawer/i }).click();

    // Leave an uncommitted local draft edit in Editor before entering Analytics
    await page.getByRole('button', { name: /^Editor$/i }).click();
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    await page.locator('#resume-summary-textarea').fill('UNCOMMITTED ANALYTICS DRAFT MUST SURVIVE');

    // 4. Open Live Analytics Dashboard and verify rendered metrics + screenshot
    await page.getByRole('button', { name: /Analytics/i }).click();
    await page.getByText(/Resume & Application Analytics/i).waitFor({ timeout: 10000 });
    await page.getByText(/1 corrected excluded/i).waitFor({ timeout: 5000 });

    const bodyText = await page.locator('main').innerText();
    assert(bodyText.includes('Descriptive Empirical Observations Only'), 'Missing non-causality notice');
    assert(bodyText.includes('1 of 1 submitted'), 'Interview denominator must be 1 of 1 submitted');
    assert(bodyText.includes('0 of 1 submitted'), 'Offer denominator must exclude corrected offer (0 of 1)');
    assert(bodyText.includes('Unsubmitted excluded: 0 saved, 1 withdrawn pre-apply'), 'Must report excluded pre-withdraw');
    assert(bodyText.includes('2 event(s)'), 'Repeated genuine interview rounds must be 2 event(s), not inflated by correction');
    assert(bodyText.includes('+ Rust'), 'Documented skill coverage must show + Rust');
    assert(bodyText.includes('Kubernetes: 1/1 runs'), 'Missing term must show Kubernetes: 1/1 runs');
    assert(!bodyText.includes('PyTorch / CUDA'), 'Legacy hardcoded mock data must not exist');

    const screenshotPath = path.join(ARTIFACT_OUT_DIR, 'phase9-analytics-dashboard.png');
    await page.screenshot({ path: screenshotPath, fullPage: true });

    // Confirm Editor uncommitted draft remained untouched after viewing & refreshing Analytics
    await page.getByRole('button', { name: /Refresh Analytics/i }).click();
    await page.getByRole('button', { name: /^Editor$/i }).click();
    await page.getByRole('button', { name: /Executive Summary/i }).click();
    const survivedDraft = await page.locator('#resume-summary-textarea').inputValue();
    assert(survivedDraft === 'UNCOMMITTED ANALYTICS DRAFT MUST SURVIVE', 'Draft mutated after viewing Analytics!');

    // 5. Create second resume ("Second Resume B") -> Analytics switches cleanly to empty state
    await page.getByRole('button', { name: /Save as New Resume/i }).click();
    await page.locator('#new-resume-title-input').fill('Second Resume B');
    await page.getByRole('button', { name: /Create Independent Resume/i }).click();
    await page.getByText(/Created independent resume/i).waitFor({ timeout: 8000 });

    await page.getByRole('button', { name: /Analytics/i }).click();
    await page.getByText(/Resume & Application Analytics — Second Resume B/i).waitFor({ timeout: 8000 });
    await page.getByText(/No Retained Submissions \(n = 0\)/i).first().waitFor({ timeout: 8000 });
    const textB = await page.locator('main').innerText();
    assert(/No Retained Submissions \(n = 0\)/i.test(textB), 'Second resume must have clean empty submissions state');
    assert(!textB.includes('Kubernetes: 1/1 runs'), 'Resume A JD missing terms leaked into Resume B!');

    assert(consoleErrors.length === 0, `Unexpected browser console errors: ${consoleErrors.join('; ')}`);
    assert(pageErrors.length === 0, `Unexpected browser page errors: ${pageErrors.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          status: 'PASSED',
          screenshotPath,
          verifiedResumeId: meta.resumeId,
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

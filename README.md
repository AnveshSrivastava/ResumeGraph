# ResumeFlow (`ResumeGraph`)

A version-controlled resume workspace, tailoring studio, application pipeline ledger, and empirical analytics platform backed by PostgreSQL and React.

## Key Capabilities

- **DAG Version Control & 3-Way Semantic Merge:** Immutable commit snapshots (`ResumeCommit`), multi-parent merge commits using verified lowest common ancestor (LCA) resolution, fast-forward/3-way conflict detection, branch forking, and restore commits stored in PostgreSQL.
- **Structural Diff & Section-Complete Editor:** Schema-validated (`schemaVersion: 2`) editing across Personal Info, Summary, Links, Experience, Projects, Education, Skills, Certifications, Achievements, Publications, Custom Sections, and display ordering.
- **Draft Loss Protection:** Scoped per-user local draft persistence with quota/availability safeguards, draft recovery modal on stale base commits, and explicit user choice when signing out with unsaved edits.
- **Resume Ingestion & Isolated Review:** Client-uploaded PDF and DOCX files are extracted and structured in memory (`POST /api/resumes/preview-import`) without creating database records until the user reviews, edits, and confirms via `ResumeService.createResume`. Legacy `POST /api/resumes/ingest` returns `410 LEGACY_ENDPOINT_RETIRED`.
- **PDF, JSON, and Plaintext Export:** Browser print-to-PDF isolation (`@media print`), structured canonical `resumeflow-v2-json` export (with commit vs working-draft provenance metadata), and formatted `.txt` export.
- **Evidence-Grounded JD Alignment:** Deterministic keyword/duration analysis plus optional Google Gemini tailoring suggestions (`POST /api/resumes/:id/jd-analyses`). Suggestions are explicitly reviewed before applying to the draft, and unsupported additions are flagged or blocked. Legacy `/api/gemini/*` endpoints return `410 LEGACY_ENDPOINT_RETIRED`.
- **Application Pipeline Ledger:** Tracks unsubmitted opportunities and submitted applications locked to immutable commits and branch names, supporting append-only stage history and explicit transition corrections with optimistic concurrency.
- **Empirical Analytics (Read-Only):** Deterministic aggregation over retained PostgreSQL tables and effective stage history with explicit denominators, small-sample warnings, and no predictive or causal claims.

## Architecture & Topology

### Development Mode (Two-Process)
- **Frontend:** Vite dev server (`http://localhost:5173`) proxying `/api` and `/health` to `http://localhost:4000` (see [vite.config.ts](file:///Users/anvesh/Documents/Codes/Resumeflow/ResumeGraph/vite.config.ts)).
- **Backend:** Express + TypeScript (`http://localhost:4000`) connecting to PostgreSQL.

### Production Mode (Single-Server Same-Origin)
- Build the frontend (`dist/`) and backend (`backend/dist/`).
- With `NODE_ENV=production` (`SERVE_FRONTEND` defaults to `true`), [backend/src/app.ts](file:///Users/anvesh/Documents/Codes/Resumeflow/ResumeGraph/backend/src/app.ts) serves `dist/` static assets, handles SPA `GET`/`HEAD` fallback to `index.html`, returns JSON `404` for unknown `/api/*` routes, enforces strict security headers (Content Security Policy, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, conditional HSTS), and handles authenticated REST endpoints on a single origin.

## Prerequisites

- **Node.js** `>= 20.0.0` (tested on Node `v26.8.1`)
- **PostgreSQL** `>= 15` (**Required**: migrations use column-specific composite `ON DELETE SET NULL (<column>)` constraints introduced in PostgreSQL 15; verified on PostgreSQL `16.15`)

## Setup & Local Development

1. **Install dependencies:**
   ```bash
   npm install
   npm --prefix backend install
   ```

2. **Configure environment variables:**
   - Copy [.env.example](file:///Users/anvesh/Documents/Codes/Resumeflow/ResumeGraph/.env.example) to `.env` if needed for Vite overrides.
   - Copy [backend/.env.example](file:///Users/anvesh/Documents/Codes/Resumeflow/ResumeGraph/backend/.env.example) to `backend/.env` and set `DATABASE_URL` (and optionally `GEMINI_API_KEY` and `TEST_DATABASE_URL`).

3. **Run database migrations:**
   ```bash
   npm --prefix backend run db:migrate
   ```

4. **Start dev servers (in separate terminals):**
   ```bash
   npm --prefix backend run dev
   npm run dev
   ```
   Open `http://localhost:5173`.

## Production Build & Startup

```bash
# Build frontend (leave VITE_API_BASE_URL empty or unset for same-origin production requests)
VITE_API_BASE_URL="" npm run build

# Build backend
npm --prefix backend run build

# Apply migrations & start single production server
npm --prefix backend run db:migrate
NODE_ENV=production CORS_ORIGIN=https://your-domain.example npm start
```

> [!IMPORTANT]
> In `NODE_ENV=production`, `CORS_ORIGIN` is required (wildcard `*` is rejected), `COOKIE_SECURE` defaults to `true` (requiring HTTPS), and `TRUST_PROXY` must be configured explicitly if running behind a reverse proxy (`true` and `*` are rejected). See [backend/README.md](file:///Users/anvesh/Documents/Codes/Resumeflow/ResumeGraph/backend/README.md).

## Verification & Testing

- **Frontend TypeScript check, unit tests & production build:**
  ```bash
  npm run lint
  npm test
  npm run build
  ```
- **Backend TypeScript build & unit/PostgreSQL integration tests:**
  ```bash
  npm --prefix backend run build
  npm --prefix backend test
  ```
  (Requires `TEST_DATABASE_URL` pointing to a dedicated disposable PostgreSQL test database; never point tests at your development database.)
- **End-to-End Browser Walkthroughs (Playwright Chromium):**
  ```bash
  npx tsx e2e/phase7-browser-walkthrough.mjs
  npx tsx e2e/phase8-applications-walkthrough.mjs
  npx tsx e2e/phase9-analytics-walkthrough.mjs
  npx tsx e2e/phase10-release-walkthrough.mjs
  ```
- **Opt-In Live Gemini Verification:**
  ```bash
  RUN_LIVE_AI_TESTS=true npm --prefix backend run verify:live-ai
  ```
- **API Load & Query Benchmark (Test DB):**
  ```bash
  npm --prefix backend run benchmark:load
  ```

## Known Limitations & AI Data-Handling Notes

- **Live Gemini AI Integration & Quotas:** JD alignment works deterministically without an API key, and uploaded PDF/DOCX text extraction runs locally, whereas AI structuring (`POST /api/resumes/import/preview`) and LLM JD tailoring require a valid `GEMINI_API_KEY`. Requests to Google Gemini (`gemini-3.5-flash-lite` default) are subject to Google AI Studio / Gemini API per-minute and daily quota limits, as well as the backend `AI_RATE_LIMIT_MAX` window (`15` requests per `10` minutes per user by default). Live Gemini API calls were not executed during local verification when no usable `GEMINI_API_KEY` was configured (`INCOMPLETE_NO_LIVE_KEY`).
- **Resume Data Handling with Gemini:** When `GEMINI_API_KEY` is configured and you trigger document structuring or JD alignment analysis, extracted resume text and job description content are transmitted from the authenticated backend to Google's Gemini API (`@google/genai`). No API credentials are exposed to browsers or frontend environment variables, uploaded files are processed transiently in memory without disk writes, and untrusted resume/JD text is wrapped with injection-defense delimiters plus strict Zod schema and grounding verification on return. Operators handling sensitive candidate data should review Google Gemini API data-governance and tier terms before enabling paid/free API keys in production.
- **Browser Matrix:** Automated Playwright E2E suites ran in headless Chromium; Firefox and WebKit browser binaries were not installed or verified locally.
- **PDF Generation Fidelity:** Resume PDF export uses browser print CSS (`@media print` / `window.print()`); exact page-break layout mirrors the Chromium print rendering engine.
- **Audit Tooling Findings:** Production dependencies have zero known critical/high vulnerabilities after non-breaking audit resolution; remaining npm audit advisories are scoped to test/tooling devDependencies or indirect schema/ORM ranges requiring breaking major upgrades (`drizzle-orm`, `zod`, `vitest`/`tinypool`).

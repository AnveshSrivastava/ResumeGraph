# ResumeFlow Backend (`resumegraph-backend`)

Express + TypeScript + PostgreSQL API server (and single-server production host for `dist/`) powering ResumeFlow's authentication, DAG version control, 3-way semantic merge, PDF/DOCX extraction, JD alignment, application ledger, and empirical analytics.

## Database Requirements & Migration Architecture

- **PostgreSQL `>= 15` is required** (verified on PostgreSQL `16.15`).
  - Migration `0007` uses PostgreSQL 15+ column-specific composite foreign key actions: `ON DELETE SET NULL (<column>)` (specifically `FOREIGN KEY (resume_id, submitted_branch_id) ... ON DELETE SET NULL (submitted_branch_id)` and equivalent constraints) so branch deletion detaches historical submission attribution without clearing `resume_id`.
- **SQL Migrations (`src/db/migrations/0000` – `0007`):**
  - Migrations are checked-in PostgreSQL SQL scripts applied with `npm run db:migrate`.
  - **Important for maintainers:** Several security, tenancy, and referential integrity guarantees live in manually maintained SQL constraints/indexes beyond Drizzle table definitions (notably in `0002`, `0003`, `0004`, `0006`, and `0007`), including composite ownership foreign keys, same-resume parent-commit enforcement triggers, partial unique active-item indexes, and append-only event sequence uniqueness. Always run checked-in SQL migrations rather than `drizzle-kit push`, and update SQL migrations alongside Drizzle schema changes.

## Environment Configuration

Copy [backend/.env.example](file:///Users/anvesh/Documents/Codes/Resumeflow/ResumeGraph/backend/.env.example) to `backend/.env`:

| Variable | Description | Default / Requirement |
| --- | --- | --- |
| `NODE_ENV` | `development`, `test`, or `production` | `development` |
| `PORT` | HTTP listen port | `4000` |
| `DATABASE_URL` | Primary PostgreSQL connection URL | Required |
| `TEST_DATABASE_URL` | Isolated PostgreSQL URL for tests, benchmarks, and E2E scripts | Required for integration/E2E suites |
| `CORS_ORIGIN` | Comma-separated explicit origins (`*` rejected) | Required in production |
| `TRUST_PROXY` | Reverse proxy policy (`false`, `1`–`10`, loopback/IP/CIDR; `true` & `*` rejected) | `false` |
| `SERVE_FRONTEND` | Serve frontend `dist/` static assets + SPA fallback | `true` in production, `false` otherwise |
| `FRONTEND_DIST_DIR` | Path to built frontend `dist/` directory | `../dist` (relative to backend package root) |
| `COOKIE_NAME` | Session cookie name | `rf_sid` |
| `COOKIE_SAME_SITE` | `lax`, `strict`, or `none` | `lax` |
| `COOKIE_SECURE` | Require HTTPS for cookies | `true` in production, `false` otherwise |
| `CSRF_HEADER_NAME` | CSRF double-submit header name | `x-csrf-token` |
| `SESSION_IDLE_TTL_HOURS` | Sliding session idle TTL in hours | `168` |
| `SESSION_ABSOLUTE_TTL_DAYS` | Absolute session max lifetime in days | `30` |
| `GEMINI_API_KEY` | Optional Google Gemini API key (omitted/placeholder falls back cleanly for deterministic JD analysis; AI structuring requires a live key) | Unset / placeholder |
| `GEMINI_MODEL` | Gemini model identifier (Flash-series text model) | `gemini-3.5-flash-lite` |
| `AI_REQUEST_TIMEOUT_MS` | Timeout for upstream AI requests | `20000` |
| `AI_RATE_LIMIT_WINDOW_MS` | Sliding window for `/api/ai` and AI endpoints | `600000` |
| `AI_RATE_LIMIT_MAX` | Max AI requests per window per user/IP | `15` |

## Security Model Overview

- **Sessions & Passwords:** Passwords hashed via Argon2id; opaque 256-bit random session tokens stored SHA-256 hashed in PostgreSQL (`sessions`), rotated when stale, and pruned in bounded batches during rotation.
- **CSRF & Origin Defense:** State-changing cookie-authenticated requests (`POST`, `PUT`, `PATCH`, `DELETE`) enforce Origin/Referer allowlist verification plus a cryptographic `x-csrf-token` cookie-bound double-submit token check.
- **HTTP Headers:** Strict `Content-Security-Policy` (`script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `Referrer-Policy: no-referrer`, and `Strict-Transport-Security` when `NODE_ENV === 'production'`. Unknown `/api/*` routes return JSON `404` rather than SPA HTML; legacy `/api/resumes/ingest` and `/api/gemini/*` return `410 LEGACY_ENDPOINT_RETIRED`.
- **Upload & URL Hygiene:** `multer` memory-only uploads (`5 MB` limit), magic-byte + OOXML zip safety verification (anti-zip-bomb/traversal), and strict URL scheme validation blocking `javascript:`, `data:`, `vbscript:`, `file:`, and `blob:` links prior to persistence.

## Common Commands

```bash
# Development (watch mode)
npm run dev

# Apply PostgreSQL migrations
npm run db:migrate

# Compile TypeScript -> dist/
npm run build

# Start compiled server
NODE_ENV=production CORS_ORIGIN=https://your-domain.example npm start

# Run backend unit & PostgreSQL integration tests
npm test

# Opt-in live Gemini API verification (requires valid GEMINI_API_KEY)
RUN_LIVE_AI_TESTS=true npm run verify:live-ai

# Representative latency & memory benchmark (uses TEST_DATABASE_URL)
npm run benchmark:load
```

## Backup & Restore Basics

Back up and restore your PostgreSQL `DATABASE_URL` database cleanly with standard PostgreSQL tools before upgrades or destructive operations:

```bash
# Logical backup (custom compressed format)
pg_dump --format=custom --no-owner --file=resumeflow_$(date +%F).dump "$DATABASE_URL"

# Restore into a fresh PostgreSQL >= 15 database
createdb resumeflow_restored
pg_restore --no-owner --dbname=resumeflow_restored resumeflow_YYYY-MM-DD.dump
```

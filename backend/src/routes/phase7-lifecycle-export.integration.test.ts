import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { resumes, resumeCreationIdempotency } from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { JdAnalysisService } from '../services/jdAnalysis.service';
import { ResumeIngestionService } from '../services/resume-ingestion.service';
import { DocumentExtractionService } from '../services/extraction/document.service';
import { ResumeStructurer } from '../services/ai/resume.structurer';
import { createSamplePdfBuffer } from '../test/fixtures';
import { CORE_SECTION_KEYS } from '../types/resume';
import type { IAIProvider } from '../services/ai/ai.provider';

const { pool, db } = createTestDb();

function extractSessionCookie(setCookies: string[] | undefined, cookieName: string): string {
  const line = (setCookies ?? []).find((c) => c.startsWith(`${cookieName}=`));
  if (!line) throw new Error(`Missing ${cookieName} cookie`);
  return line.split(';')[0];
}

describe('Phase 7 Backend Ingestion, Idempotency & Canonical Round-Trip (Real PostgreSQL)', () => {
  let server: http.Server;
  let baseUrl = '';
  let mockStructurerShouldFail = false;

  const testEnv = parseEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5433/resumegraph_test',
    SESSION_HMAC_SECRET: 'phase7-integration-test-hmac-secret-value-at-least-32-chars',
    CORS_ORIGIN: 'http://localhost:5173',
    AI_RATE_LIMIT_MAX: '50',
    AUTH_RATE_LIMIT_MAX: '50',
  });

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db, testEnv.SESSION_TTL_SECONDS);
  const authService = new AuthService(db, passwordService, sessionService, testEnv);
  const resumeService = new ResumeService(db);
  const jdAnalysisService = new JdAnalysisService(db);

  const mockAiProvider: IAIProvider = {
    providerName: 'gemini',
    modelId: 'gemini-3.5-flash-lite',
    isConfigured: () => !mockStructurerShouldFail,
    async generateCompletion() {
      if (mockStructurerShouldFail) {
        throw new Error('Provider unavailable in test');
      }
      return {
        rawContent: JSON.stringify({
          personalInfo: {
            fullName: 'Ada Lovelace',
            headline: 'Founding Analytical Programmer',
            email: 'ada@example.org',
          },
          summary: 'Algorithm design pioneer.',
          links: [{ label: 'Notes', url: 'https://example.org/notes' }],
          experience: [
            {
              company: 'Analytical Engine Lab',
              position: 'Lead Programmer',
              isCurrent: false,
              highlights: ['Computed Bernoulli sequence'],
              technologies: ['PunchCards'],
            },
          ],
          projects: [],
          education: [],
          skillCategories: [{ category: 'Math', skills: [{ name: 'Calculus', level: 'Expert' }] }],
          certifications: [],
          achievements: [],
          publications: [],
          customSections: [
            {
              title: 'Monographs',
              entries: [
                {
                  title: 'Note G',
                  highlights: ['First published algorithm'],
                  links: [{ label: 'Paper', url: 'https://example.org/note-g' }],
                },
              ],
            },
          ],
        }),
      };
    },
  };

  const structurer = new ResumeStructurer(mockAiProvider);
  const ingestionService = new ResumeIngestionService(new DocumentExtractionService(), structurer);

  beforeAll(async () => {
    const app = createApp(testEnv, {
      authService,
      sessionService,
      resumeService,
      resumeIngestionService: ingestionService,
      jdAnalysisService,
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    mockStructurerShouldFail = false;
    await cleanTestDatabase(pool);
  });

  async function registerUser(email: string, fullName: string) {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        email,
        fullName,
        password: 'Valid-Password-2026!',
      }),
    });
    const body = (await res.json()) as { data: { csrfToken: string; user: { id: string } } };
    const cookie = extractSessionCookie(res.headers.getSetCookie(), testEnv.COOKIE_NAME);
    return {
      cookie,
      csrfToken: body.data.csrfToken,
      userId: body.data.user.id,
    };
  }

  it('enforces /api/resumes/ingest retirement (410), ephemeral /import/preview with zero DB writes, durable PG idempotency, and full canonical round-trip', async () => {
    const alice = await registerUser('alice-p7@example.com', 'Alice Phase7');

    // 1. Legacy immediate-persistence /api/resumes/ingest permanently returns 410 and persists nothing
    const samplePdf = createSamplePdfBuffer(
      'Ada Lovelace\nAnalytical Engine Lab\nMonographs\nNote G published'
    );
    const fdRetired = new FormData();
    fdRetired.append('resume', new Blob([samplePdf], { type: 'application/pdf' }), 'ada.pdf');
    const retiredRes = await fetch(`${baseUrl}/api/resumes/ingest`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: alice.cookie,
        [testEnv.CSRF_HEADER_NAME]: alice.csrfToken,
      },
      body: fdRetired,
    });
    expect(retiredRes.status).toBe(410);
    const retiredBody = (await retiredRes.json()) as { error: { code: string } };
    expect(retiredBody.error.code).toBe('LEGACY_ENDPOINT_RETIRED');

    // 2. Ephemeral /api/resumes/import/preview extracts + structures WITHOUT persisting anything in PostgreSQL
    const fdPreview = new FormData();
    fdPreview.append('resume', new Blob([samplePdf], { type: 'application/pdf' }), 'ada.pdf');
    const previewRes = await fetch(`${baseUrl}/api/resumes/import/preview`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: alice.cookie,
        [testEnv.CSRF_HEADER_NAME]: alice.csrfToken,
      },
      body: fdPreview,
    });
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as {
      data: { suggestedTitle: string; extractedText: string; draft: { personalInfo: { fullName: string } } };
    };
    expect(previewBody.data.suggestedTitle).toBe('Ada Lovelace Resume');
    expect(previewBody.data.extractedText).toContain('Ada Lovelace');

    const rowsAfterPreview = await db
      .select()
      .from(resumes)
      .where(eq(resumes.userId, alice.userId));
    expect(rowsAfterPreview).toHaveLength(0);

    // 3. Durable PostgreSQL idempotent resume creation (including concurrent double-submit + payload conflict)
    const createPayload = {
      title: 'Ada Lovelace Official Resume',
      initialCommitMessage: 'Confirmed import commit',
      data: {
        personalInfo: { fullName: 'Ada Lovelace', headline: 'Mathematician' },
        summary: 'Computing pioneer.',
        links: [
          { label: 'GitHub', url: 'https://github.com/ada' },
          { label: 'GitHub', url: 'https://github.com/ada-research' },
        ],
        experience: [
          {
            company: 'Analytical Engine Lab',
            position: 'Lead Programmer',
            description: 'Engineered symbolic computation tables.',
            isCurrent: false,
            highlights: ['Published Note G'],
            technologies: ['Algorithms'],
          },
        ],
        education: [
          {
            institution: 'London Tutoring',
            degree: 'Independent Study',
            fieldOfStudy: 'Mathematics',
            startDate: '1832-01',
            endDate: '1842-06',
            isCurrent: false,
            grade: 'Distinction',
            honors: ['Royal Society Citation'],
            coursework: ['Calculus'],
          },
        ],
        projects: [
          {
            name: 'Bernoulli Sequence',
            role: 'Author',
            url: 'https://example.org/bernoulli',
            startDate: '1842-01',
            endDate: '1843-08',
            isCurrent: false,
            description: 'First published computer algorithm',
            highlights: ['Verified loop invariants'],
            technologies: ['Math'],
            metrics: ['100% deterministic'],
          },
        ],
        skillCategories: [
          {
            category: 'Core',
            skills: [{ name: 'Calculus', level: 'Expert' }],
          },
        ],
        certifications: [
          {
            name: 'Royal Academy Fellow',
            issuer: 'Academy',
            issueDate: '1843-01',
            credentialId: 'RAF-1',
            url: 'https://example.org/raf-1',
          },
        ],
        achievements: [
          {
            title: 'Published Note G',
            issuer: 'Scientific Memoirs',
            date: '1843-08',
            description: 'Seminal publication',
            metric: 'First algorithm',
          },
        ],
        publications: [
          {
            title: 'Sketch of the Analytical Engine',
            publisher: 'Taylor Scientific Memoirs',
            date: '1843-08',
            url: 'https://example.org/sketch',
            authors: ['Ada Lovelace'],
          },
        ],
        customSections: [
          {
            title: 'Patents & Letters',
            entries: [
              {
                title: 'Letter to Babbage',
                subtitle: 'Symbolic reasoning notes',
                location: 'London',
                date: '1843-07',
                highlights: ['Outlined musical synthesis'],
                technologies: ['Logic'],
                links: [{ label: 'Archive', url: 'https://example.org/letter' }],
              },
            ],
          },
        ],
        sectionOrder: ['custom-index:0', ...CORE_SECTION_KEYS],
        visibleSections: {
          summary: true,
          links: true,
          experience: true,
          education: true,
          projects: true,
          skills: true,
          certifications: true,
          achievements: true,
          publications: false,
          'custom-index:0': true,
        },
      },
    };

    const idempotencyKey = 'confirm-import-ada-0001';
    const [concurrentA, concurrentB] = await Promise.all([
      fetch(`${baseUrl}/api/resumes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:5173',
          Cookie: alice.cookie,
          [testEnv.CSRF_HEADER_NAME]: alice.csrfToken,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(createPayload),
      }),
      fetch(`${baseUrl}/api/resumes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:5173',
          Cookie: alice.cookie,
          [testEnv.CSRF_HEADER_NAME]: alice.csrfToken,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(createPayload),
      }),
    ]);

    expect([200, 201]).toContain(concurrentA.status);
    expect([200, 201]).toContain(concurrentB.status);
    const bodyA = (await concurrentA.json()) as {
      data: { resume: { id: string }; activeBranch: { id: string }; headCommit: { id: string; snapshot: typeof createPayload.data & { skillCategories: Array<{ id: string; skills: Array<{ id: string; name: string; level?: string }> }>; links: Array<{ id: string; label: string; url: string }> } } };
    };
    const bodyB = (await concurrentB.json()) as { data: { resume: { id: string } } };
    expect(bodyA.data.resume.id).toBe(bodyB.data.resume.id);

    const rowsAfterConfirm = await db
      .select()
      .from(resumes)
      .where(eq(resumes.userId, alice.userId));
    expect(rowsAfterConfirm).toHaveLength(1);

    const idemRows = await db
      .select()
      .from(resumeCreationIdempotency)
      .where(eq(resumeCreationIdempotency.userId, alice.userId));
    expect(idemRows).toHaveLength(1);

    // Same idempotency key with DIFFERENT content rejects cleanly with 409 IDEMPOTENCY_KEY_CONFLICT
    const conflictRes = await fetch(`${baseUrl}/api/resumes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
        Cookie: alice.cookie,
        [testEnv.CSRF_HEADER_NAME]: alice.csrfToken,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ ...createPayload, title: 'Mutated Title Conflict' }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as { error: { code: string } };
    expect(conflictBody.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');

    // Intentional new creation without reusing key remains independent
    const secondRes = await fetch(`${baseUrl}/api/resumes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
        Cookie: alice.cookie,
        [testEnv.CSRF_HEADER_NAME]: alice.csrfToken,
        'Idempotency-Key': 'confirm-import-ada-0002',
      },
      body: JSON.stringify(createPayload),
    });
    expect(secondRes.status).toBe(201);
    const secondBody = (await secondRes.json()) as { data: { resume: { id: string } } };
    expect(secondBody.data.resume.id).not.toBe(bodyA.data.resume.id);

    // 4. Commit clearing skill.level via level: null and updating duplicate-label links preserving UUIDs
    const createdGraph = bodyA.data;
    const skillCat = createdGraph.headCommit.snapshot.skillCategories[0];
    const skill = skillCat.skills[0];
    const secondLink = createdGraph.headCommit.snapshot.links[1];

    const commitRes = await fetch(
      `${baseUrl}/api/resumes/${createdGraph.resume.id}/branches/${createdGraph.activeBranch.id}/commits`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:5173',
          Cookie: alice.cookie,
          [testEnv.CSRF_HEADER_NAME]: alice.csrfToken,
        },
        body: JSON.stringify({
          expectedHeadCommitId: createdGraph.headCommit.id,
          message: 'Clear skill level and rename second GitHub link',
          category: 'fix',
          data: {
            links: [
              { id: secondLink.id, label: 'Research GitHub', url: secondLink.url },
              {
                id: createdGraph.headCommit.snapshot.links[0].id,
                label: 'GitHub',
                url: createdGraph.headCommit.snapshot.links[0].url,
              },
            ],
            skillCategories: [
              {
                id: skillCat.id,
                category: skillCat.category,
                skills: [{ id: skill.id, name: skill.name, level: null }],
              },
            ],
          },
        }),
      }
    );
    expect(commitRes.status).toBe(201);
    const commitBody = (await commitRes.json()) as {
      data: {
        commit: {
          snapshot: {
            links: Array<{ id: string; label: string }>;
            skillCategories: Array<{ skills: Array<{ id: string; level?: string }> }>;
          };
        };
      };
    };

    expect(commitBody.data.commit.snapshot.links.map((l) => l.id)).toEqual([
      secondLink.id,
      createdGraph.headCommit.snapshot.links[0].id,
    ]);
    expect(commitBody.data.commit.snapshot.links[0].label).toBe('Research GitHub');
    expect(commitBody.data.commit.snapshot.skillCategories[0].skills[0].id).toBe(skill.id);
    expect(commitBody.data.commit.snapshot.skillCategories[0].skills[0].level).toBeUndefined();
  });
});

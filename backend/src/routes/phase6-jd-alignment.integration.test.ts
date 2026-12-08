import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { commits, jdAnalyses, resumes } from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { JdAnalysisService } from '../services/jdAnalysis.service';
import { JdAlignmentService } from '../services/jdAlignment.service';
import { GeminiProvider } from '../services/ai/gemini.provider';
import { createApiClient, ApiError } from '../../../src/services/apiClient';
import { createAuthApi } from '../../../src/services/authApi';
import { createResumeApi } from '../../../src/services/resumeApi';
import {
  fromApiResumeGraph,
  toApiCreateResumeInput,
  toApiDraftSnapshotForAnalysis,
  toApiUpdateResumeInput,
} from '../../../src/utils/resumeAdapter';
import { applySuggestionToDraft } from '../../../src/utils/jdSuggestions';

const { pool, db } = createTestDb();

function createCookieJarFetch(originHeader?: string): typeof fetch {
  const cookies = new Map<string, string>();
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    if (originHeader && !headers.has('origin')) {
      headers.set('origin', originHeader);
    }
    if (cookies.size > 0) {
      headers.set(
        'cookie',
        Array.from(cookies.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join('; ')
      );
    }
    const res = await globalThis.fetch(input, { ...init, headers });
    const setCookies =
      typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    for (const raw of setCookies) {
      const [pair, ...attrs] = raw.split(';').map((s) => s.trim());
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx);
      const val = pair.slice(eqIdx + 1);
      if (val === '' || attrs.some((a) => a.toLowerCase() === 'max-age=0')) {
        cookies.delete(name);
      } else {
        cookies.set(name, val);
      }
    }
    return res;
  };
}

describe('Phase 6 Real PostgreSQL JD Alignment, Provenance, Constraints, Rate Limit & ai-opt Commit E2E', () => {
  const passwords = new PasswordService();
  const sessionSvc = new SessionService(db);
  const authSvc = new AuthService(db, passwords, sessionSvc);
  const resumeSvc = new ResumeService(db);
  const jdSvc = new JdAnalysisService(
    db,
    new JdAlignmentService(new GeminiProvider('', 'gemini-3.5-flash-lite'))
  );

  const testEnv = parseEnv({
    NODE_ENV: 'test',
    CORS_ORIGIN: 'http://localhost:5173',
  });

  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    await pool.query('SELECT 1');
    const app = createApp(testEnv, {
      authService: authSvc,
      sessionService: sessionSvc,
      resumeService: resumeSvc,
      jdAnalysisService: jdSvc,
      aiRateLimitMax: 4,
      aiRateLimitWindowMs: 60000,
    });
    server = app.listen(0);
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    await cleanTestDatabase(pool);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  it('persists commit & draft provenance, preserves draft client IDs, stages suggestions into ai-opt commit, enforces rate limit & DB constraints, and isolates users', async () => {
    const clientAlice = createApiClient({
      baseUrl,
      fetchImpl: createCookieJarFetch('http://localhost:5173'),
    });
    const clientBob = createApiClient({
      baseUrl,
      fetchImpl: createCookieJarFetch('http://localhost:5173'),
    });

    const aliceAuth = createAuthApi(clientAlice);
    const aliceResumeApi = createResumeApi(clientAlice);
    const bobAuth = createAuthApi(clientBob);
    const bobResumeApi = createResumeApi(clientBob);

    await aliceAuth.register({
      email: 'alice.p6@example.com',
      fullName: 'Alice Phase6',
      password: 'CorrectHorseBatteryStaple123!',
    });
    await bobAuth.register({
      email: 'bob.p6@example.com',
      fullName: 'Bob Phase6',
      password: 'CorrectHorseBatteryStaple123!',
    });

    // 1. Create baseline resume C1
    const g1 = await aliceResumeApi.createResume({
      title: 'Alice Systems Resume',
      initialCommitMessage: 'Root snapshot',
      data: toApiCreateResumeInput({
        id: 'tmp-1',
        versionId: 'tmp-v1',
        branchId: 'tmp-b1',
        schemaVersion: 2,
        profile: {
          fullName: 'Alice Phase6',
          title: 'Distributed Systems Engineer',
          email: 'alice@example.com',
          phone: '',
          location: 'SF',
        },
        summary: { text: 'Backend engineer specializing in distributed infrastructure.' },
        experience: [
          {
            id: 'tmp-exp-1',
            company: 'AcmeCloud',
            role: 'Senior Engineer',
            location: 'SF',
            startDate: '2021-01',
            endDate: 'Present',
            current: true,
            description: 'Designed replicated storage services in Go.',
            bullets: ['Built Raft consensus WAL in Go reducing tail latency by 35%.'],
            techStack: ['Go', 'PostgreSQL'],
          },
        ],
        projects: [],
        education: [],
        skillCategories: [
          {
            id: 'tmp-cat-1',
            categoryName: 'Infrastructure',
            skills: [{ id: 'tmp-sk-1', name: 'Go', level: 'Expert' }],
          },
        ],
        certifications: [],
        achievements: [],
        publications: [],
        customSections: [],
        sectionOrder: ['summary', 'experience', 'skills'],
        visibleSections: {
          summary: true,
          experience: true,
          projects: false,
          skills: true,
          education: false,
          certifications: false,
          achievements: false,
          publications: false,
        },
      }),
    });

    const resumeId = g1.resume.id;
    const branchId = g1.activeBranch.id;
    const commit1Id = g1.headCommit.id;
    const baseUi = fromApiResumeGraph(g1).resumeData;

    // 2. Analyze immutable commit C1 (deterministic fallback since no Gemini API key)
    const commitAnalysis = await aliceResumeApi.createJdAnalysis(resumeId, {
      targetType: 'commit',
      commitId: commit1Id,
      branchId,
      company: 'Stripe',
      jobTitle: 'Staff Infrastructure Engineer',
      jdText:
        'Required:\n- 3+ years Go and PostgreSQL\n- Distributed Systems\nPreferred:\n- Kubernetes',
    });

    expect(commitAnalysis.targetType).toBe('commit');
    expect(commitAnalysis.commitId).toBe(commit1Id);
    expect(commitAnalysis.draftBaseCommitId).toBeNull();
    expect(commitAnalysis.evaluatedSnapshot).toBeNull();
    expect(commitAnalysis.providerName).toBe('deterministic');
    expect(commitAnalysis.fallbackReason).toBe('api_key_missing');
    expect(commitAnalysis.alignmentScore).toBeTypeOf('number');

    // Verify PostgreSQL blocks direct deletion of evaluated commit (`jd_analyses_same_resume_commit_fk`)
    await expect(db.delete(commits).where(eq(commits.id, commit1Id))).rejects.toThrow();

    // 3. Analyze unsaved working draft containing an uncommitted local entry with client temp ID
    const draftUi = structuredClone(baseUi);
    draftUi.projects.push({
      id: 'local-unsaved-proj-777',
      name: 'KubeProxy',
      tagline: 'Edge proxy on Kubernetes',
      bullets: ['Operated Kubernetes ingress routing in Go.'],
      techStack: ['Kubernetes', 'Go'],
    });

    const draftAnalysis = await aliceResumeApi.createJdAnalysis(resumeId, {
      targetType: 'draft',
      branchId,
      draftBaseCommitId: commit1Id,
      draftSnapshot: toApiDraftSnapshotForAnalysis(draftUi),
      company: 'Stripe',
      jobTitle: 'Staff Infrastructure Engineer',
      jdText: 'Required:\n- Go\n- Kubernetes',
    });

    expect(draftAnalysis.targetType).toBe('draft');
    expect(draftAnalysis.commitId).toBeNull();
    expect(draftAnalysis.draftBaseCommitId).toBe(commit1Id);
    expect(draftAnalysis.evaluatedSnapshot).not.toBeNull();
    expect(draftAnalysis.evaluatedSnapshot?.projects[0].id).toBe('local-unsaved-proj-777');
    expect(draftAnalysis.alignmentScore).toBe(100);

    // 4. Selectively apply grounded suggestion onto draftUi and persist via EXISTING commit workflow (`category: 'ai-opt'`)
    const applicableSug = draftAnalysis.suggestions.find((s) => s.applicability === 'applicable');
    expect(applicableSug).toBeDefined();
    const applied = applySuggestionToDraft(applicableSug!, draftAnalysis, resumeId, draftUi);
    expect(applied.ok).toBe(true);
    if (!applied.ok) throw new Error('Expected applicable suggestion');

    const aiOptCommit = await aliceResumeApi.createCommit(resumeId, branchId, {
      expectedHeadCommitId: commit1Id,
      message: 'Tailor summary for Stripe Staff Infrastructure',
      category: 'ai-opt',
      data: toApiUpdateResumeInput(applied.updatedDraft, g1.headCommit.snapshot),
    });
    expect(aiOptCommit.commit.category).toBe('ai-opt');
    expect(aiOptCommit.commit.parentCommitIds).toEqual([commit1Id]);

    // 5. Cross-user isolation: Bob gets 404 on Alice's list, detail, create & delete
    await expect(bobResumeApi.listJdAnalyses(resumeId)).rejects.toMatchObject({ status: 404 });
    await expect(bobResumeApi.getJdAnalysis(resumeId, commitAnalysis.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(bobResumeApi.deleteJdAnalysis(resumeId, commitAnalysis.id)).rejects.toMatchObject({
      status: 404,
    });

    // Cross-resume commitId rejection
    const bobResume = await bobResumeApi.createResume({
      title: 'Bob Resume',
      data: toApiCreateResumeInput({ ...baseUi, id: 'b1' }),
    });
    await expect(
      bobResumeApi.createJdAnalysis(bobResume.resume.id, {
        targetType: 'commit',
        commitId: commit1Id, // belongs to Alice's resume!
        company: 'Acme',
        jobTitle: 'SWE',
        jdText: 'Required: Go systems engineering background',
      })
    ).rejects.toMatchObject({ status: 404 });

    // 6. Rate limiter triggers 429 after 4 calls on Alice (Alice made 2 calls so far -> 3rd & 4th succeed, 5th hits 429)
    await aliceResumeApi.createJdAnalysis(resumeId, {
      targetType: 'commit',
      commitId: aiOptCommit.commit.id,
      company: 'Stripe',
      jobTitle: 'SWE',
      jdText: 'Required: Go programming and Linux internals',
    });
    await aliceResumeApi.createJdAnalysis(resumeId, {
      targetType: 'commit',
      commitId: aiOptCommit.commit.id,
      company: 'Stripe',
      jobTitle: 'SWE',
      jdText: 'Required: Go programming and Distributed Systems',
    });
    await expect(
      aliceResumeApi.createJdAnalysis(resumeId, {
        targetType: 'commit',
        commitId: aiOptCommit.commit.id,
        company: 'Stripe',
        jobTitle: 'SWE',
        jdText: 'Required: Go programming and PostgreSQL',
      })
    ).rejects.toBeInstanceOf(ApiError);

    // 7. Preserve historical Anthropic/Claude analysis provenance alongside new deterministic/Gemini records
    await db.insert(jdAnalyses).values({
      resumeId,
      targetType: 'commit',
      branchId,
      commitId: aiOptCommit.commit.id,
      evaluatedSnapshot: null,
      evaluatedSnapshotHash: commitAnalysis.evaluatedSnapshotHash,
      evaluatedAt: new Date('2026-12-07T00:00:00.000Z'),
      algorithmVersion: 'jd-alignment-v1',
      providerName: 'claude',
      modelId: 'claude-haiku-4-5',
      fallbackReason: null,
      company: 'Legacy Provenance Co',
      jobTitle: 'Historical AI Role',
      rawText: 'Required: TypeScript, PostgreSQL, Distributed Systems',
      requirements: commitAnalysis.requirements,
      alignmentScore: 84,
      scoreBreakdown: commitAnalysis.scoreBreakdown,
      matchingBreakdown: commitAnalysis.matchingBreakdown,
      suggestions: [],
    });

    // 8. Listing & deleting own analysis cleanly (verifying historical provenance remains intact)
    const listed = await aliceResumeApi.listJdAnalyses(resumeId);
    expect(listed.length).toBeGreaterThanOrEqual(5);
    const preservedHistorical = listed.find((item) => item.company === 'Legacy Provenance Co');
    expect(preservedHistorical).toMatchObject({
      providerName: 'claude',
      modelId: 'claude-haiku-4-5',
      alignmentScore: 84,
      algorithmVersion: 'jd-alignment-v1',
    });
    await aliceResumeApi.deleteJdAnalysis(resumeId, commitAnalysis.id);
    const remaining = await db
      .select()
      .from(jdAnalyses)
      .where(eq(jdAnalyses.id, commitAnalysis.id));
    expect(remaining).toHaveLength(0);

    // 8. Hard-deleting a resume cascades cleanly to both commits and remaining jd_analyses rows without FK conflict
    await db.delete(resumes).where(eq(resumes.id, resumeId));
    const analysesAfterResumeDelete = await db
      .select()
      .from(jdAnalyses)
      .where(eq(jdAnalyses.resumeId, resumeId));
    expect(analysesAfterResumeDelete).toHaveLength(0);
  });
});

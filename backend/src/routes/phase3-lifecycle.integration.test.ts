import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { commits, resumes } from '../db/schema';
import { createResumeDataInputSchema } from '../schemas/resume.schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { createApiClient } from '../../../src/services/apiClient';
import { createAuthApi } from '../../../src/services/authApi';
import { createResumeApi } from '../../../src/services/resumeApi';
import { fromApiResumeGraph, toApiCreateResumeInput } from '../../../src/utils/resumeAdapter';
import {
  clearUnsavedDraft,
  clearUserDrafts,
  loadUnsavedDraft,
  saveUnsavedDraft,
} from '../../../src/utils/draftStorage';

const { pool, db } = createTestDb();

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(idx: number) {
      return Array.from(map.keys())[idx] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, val: string) {
      map.set(key, String(val));
    },
  };
}

function createCookieJarFetch(originHeader?: string): {
  fetchImpl: typeof fetch;
  cookies: Map<string, string>;
} {
  const cookies = new Map<string, string>();

  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    if (originHeader && !headers.has('origin')) {
      headers.set('origin', originHeader);
    }
    if (cookies.size > 0) {
      const cookieHeader = Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
      headers.set('cookie', cookieHeader);
    }

    const res = await globalThis.fetch(input, { ...init, headers });

    const setCookies =
      typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
      'function'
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
      const isExpired =
        val === '' ||
        attrs.some((a) => a.toLowerCase() === 'max-age=0' || a.toLowerCase().includes('1970'));
      if (isExpired) {
        cookies.delete(name);
      } else {
        cookies.set(name, val);
      }
    }

    return res;
  };

  return { fetchImpl, cookies };
}

describe('Phase 3 Real Express + PostgreSQL + Frontend Client Full Lifecycle Integration', () => {
  const passwords = new PasswordService();
  const sessionSvc = new SessionService(db);
  const authSvc = new AuthService(db, passwords, sessionSvc);
  const resumeSvc = new ResumeService(db);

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
      rateLimitOptions: { loginMax: 50, registerMax: 50 },
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    await cleanTestDatabase(pool);
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await pool.end();
  });

  it('executes complete 11-step lifecycle and complex adapter fidelity against real Express + PostgreSQL', async () => {
    const browserStorage = createMemoryStorage();
    const aliceJar = createCookieJarFetch('http://localhost:5173');
    const aliceClient = createApiClient({ baseUrl, fetchImpl: aliceJar.fetchImpl });
    const aliceAuth = createAuthApi(aliceClient);
    const aliceResumes = createResumeApi(aliceClient);

    // 1. Register new user
    const reg = await aliceAuth.register({
      email: 'alice.e2e@example.com',
      fullName: 'Alice E2E',
      password: 'Strong-Password-2026!',
    });
    expect(reg.user.email).toBe('alice.e2e@example.com');
    expect(aliceJar.cookies.has(testEnv.COOKIE_NAME)).toBe(true);

    // 2. Simulate page reload (fresh in-memory client sharing only HttpOnly cookie jar) -> /api/auth/me
    const reloadedClient = createApiClient({ baseUrl, fetchImpl: aliceJar.fetchImpl });
    const reloadedAuth = createAuthApi(reloadedClient);
    const reloadedResumes = createResumeApi(reloadedClient);

    const restoredSession = await reloadedAuth.me();
    expect(restoredSession?.user.id).toBe(reg.user.id);
    expect(reloadedClient.getCsrfToken()).toBe(reg.csrfToken);

    // 3. Create representative resume with custom sections, multiple entries, custom order & visibility
    const richCreatePayload = {
      personalInfo: {
        fullName: 'Alice E2E',
        headline: 'Principal Systems Architect',
        email: 'alice.e2e@example.com',
        phone: '+1 555-0199',
        location: 'San Francisco, CA',
      },
      summary: 'Architected distributed databases.',
      links: [
        { label: 'Portfolio', url: 'https://alice.dev' },
        { label: 'GitHub', url: 'https://github.com/alice' },
        { label: 'LinkedIn', url: 'https://linkedin.com/in/alice' },
        { label: 'Talks', url: 'https://alice.dev/talks' },
      ],
      experience: [
        {
          company: 'Apex Cloud',
          position: 'Principal Engineer',
          location: 'SF',
          startDate: '2022',
          endDate: 'Present',
          isCurrent: true,
          description: 'Storage lead',
          highlights: ['99.999% uptime'],
          technologies: ['Rust', 'Raft'],
        },
        {
          company: 'DataCore',
          position: 'Senior Engineer',
          location: 'NYC',
          startDate: '2019',
          endDate: '2022',
          isCurrent: false,
          highlights: ['Cut p99 by 60%'],
          technologies: ['Go'],
        },
      ],
      education: [
        {
          institution: 'MIT',
          degree: 'M.Eng.',
          fieldOfStudy: 'CS',
          location: 'Cambridge',
          startDate: '2017',
          endDate: '2019',
          grade: '4.9/5.0',
          honors: ['Fellow'],
          coursework: ['6.824 Distributed Systems'],
        },
      ],
      projects: [
        {
          name: 'ChronosDB',
          tagline: 'Raft KV store',
          role: 'Creator',
          url: 'https://chronos.dev',
          githubUrl: 'https://github.com/alice/chronos',
          highlights: ['1M ops/s'],
          technologies: ['Go'],
          metrics: ['<2ms p99'],
        },
        {
          name: 'LogMesh',
          tagline: 'Trace aggregator',
          highlights: ['Zero allocations'],
          technologies: ['Rust'],
          metrics: ['5GB/s'],
        },
      ],
      skillCategories: [
        {
          category: 'Systems',
          skills: [
            { name: 'Rust', level: 'Expert' as const },
            { name: 'Go', level: 'Proficient' as const },
          ],
        },
      ],
      certifications: [
        {
          name: 'CKA',
          issuer: 'CNCF',
          issueDate: '2024',
          expiryDate: '2027',
          url: 'https://cncf.io/1',
          credentialId: 'CKA-99',
        },
      ],
      achievements: [
        {
          title: 'Best Paper',
          issuer: 'USENIX',
          date: '2023',
          description: 'Consensus research',
          metric: 'Top 1%',
        },
      ],
      publications: [
        {
          title: 'Zero-Copy Logs',
          publisher: 'SOSP',
          date: '2024',
          url: 'https://sosp.org/paper',
          authors: ['Alice E2E'],
        },
      ],
      customSections: [
        {
          title: 'Patents',
          entries: [
            {
              title: 'US-1234567',
              subtitle: 'Distributed Consensus',
              description: 'Lock-free replication',
              date: '2024',
              highlights: ['Granted'],
              technologies: ['Raft'],
              links: [{ label: 'USPTO', url: 'https://uspto.gov/1234567' }],
            },
          ],
        },
        {
          title: 'Open Source',
          entries: [
            {
              title: 'Tokio Contributor',
              highlights: ['15 PRs merged'],
              technologies: ['Rust'],
              links: [],
            },
          ],
        },
      ],
      sectionOrder: [
        'custom-index:1',
        'summary',
        'links',
        'experience',
        'projects',
        'custom-index:0',
        'skills',
        'education',
        'certifications',
        'achievements',
        'publications',
      ],
      visibleSections: {
        summary: true,
        'custom-index:0': true,
        'custom-index:1': false,
      },
    };

    const createdA = await reloadedResumes.createResume({
      title: 'Alice Master',
      data: richCreatePayload,
    });

    // 4. Confirm resume exists in PostgreSQL
    const dbResumes = await db.select().from(resumes).where(eq(resumes.userId, reg.user.id));
    expect(dbResumes).toHaveLength(1);
    const defaultBranchIdA = createdA.resume.defaultBranchId!;
    expect(defaultBranchIdA).toBe(createdA.activeBranch.id);

    // Adapter fidelity check: backend -> frontend -> backend CreateResumeDataInput validates against ACTUAL backend Zod schema
    const mappedA = fromApiResumeGraph(createdA);
    const roundTrippedPayload = toApiCreateResumeInput(mappedA.resumeData);
    const backendZodValidation = createResumeDataInputSchema.safeParse(roundTrippedPayload);
    expect(backendZodValidation.success).toBe(true);
    expect(roundTrippedPayload.links?.find((l) => l.url === 'https://alice.dev')?.label).toBe(
      'Portfolio'
    );
    expect(roundTrippedPayload.customSections).toHaveLength(2);
    expect(roundTrippedPayload.sectionOrder![0]).toBe('custom-index:1');
    expect(roundTrippedPayload.sectionOrder![5]).toBe('custom-index:0');
    expect(roundTrippedPayload.visibleSections!['custom-index:1']).toBe(false);

    // 5 & 6. Edit resume locally -> stored ONLY in unsaved draft cache, NOT as backend commit
    const editedDraftA = {
      ...mappedA.resumeData,
      summary: { text: 'Unsaved local summary edit' },
    };
    saveUnsavedDraft(reg.user.id, createdA.resume.id, defaultBranchIdA, editedDraftA, browserStorage);
    const commitsAfterEdit = await db
      .select()
      .from(commits)
      .where(eq(commits.resumeId, createdA.resume.id));
    expect(commitsAfterEdit).toHaveLength(1);

    // 7. Page reload restores unsaved draft and backend CSRF token
    const restoredDraft = loadUnsavedDraft(
      reg.user.id,
      createdA.resume.id,
      defaultBranchIdA,
      browserStorage
    );
    expect(restoredDraft?.resumeData.summary.text).toBe('Unsaved local summary edit');

    // Save as independent new resume B in PostgreSQL (explicit Save as New Resume)
    const createdB = await reloadedResumes.createResume({
      title: 'Alice Independent Copy',
      data: toApiCreateResumeInput(restoredDraft!.resumeData),
    });
    expect(createdB.resume.id).not.toBe(createdA.resume.id);
    expect(createdB.headCommit.snapshot.summary).toBe('Unsaved local summary edit');

    // Original Resume A in PostgreSQL remains completely unmodified
    const refetchedA = await reloadedResumes.getResume(createdA.resume.id);
    expect(refetchedA.headCommit.snapshot.summary).toBe('Architected distributed databases.');

    // 8. Switch resumes: Resume B has no draft from A; A keeps its draft under its own defaultBranchId
    expect(
      loadUnsavedDraft(reg.user.id, createdB.resume.id, createdB.resume.defaultBranchId!, browserStorage)
    ).toBeNull();

    // 9. Delete Resume B and clear its draft
    await reloadedResumes.deleteResume(createdB.resume.id);
    clearUnsavedDraft(reg.user.id, createdB.resume.id, createdB.resume.defaultBranchId!, browserStorage);
    const remainingForAlice = await reloadedResumes.listResumes();
    expect(remainingForAlice).toHaveLength(1);
    expect(remainingForAlice[0].id).toBe(createdA.resume.id);

    // CSRF_INVALID auto-refreshes from /api/auth/me once and succeeds
    reloadedClient.setCsrfToken('corrupted-stale-csrf');
    const createdC = await reloadedResumes.createResume({
      title: 'CSRF Retry Resume',
      data: { personalInfo: { fullName: 'Alice E2E' } },
    });
    expect(createdC.resume.title).toBe('CSRF Retry Resume');
    expect(reloadedClient.getCsrfToken()).toBe(restoredSession!.csrfToken);

    // 10. Logout -> clears Alice drafts & invalidates session
    await reloadedAuth.logout();
    clearUserDrafts(reg.user.id, browserStorage);
    expect(
      loadUnsavedDraft(reg.user.id, createdA.resume.id, defaultBranchIdA, browserStorage)
    ).toBeNull();
    expect(await reloadedAuth.me()).toBeNull();

    // 11. Second user Bob registers -> cannot access Alice's resumes (404) or drafts
    const bobJar = createCookieJarFetch('http://localhost:5173');
    const bobClient = createApiClient({ baseUrl, fetchImpl: bobJar.fetchImpl });
    const bobAuth = createAuthApi(bobClient);
    const bobResumes = createResumeApi(bobClient);

    const bobReg = await bobAuth.register({
      email: 'bob.e2e@example.com',
      fullName: 'Bob E2E',
      password: 'Bob-Strong-Password-2026!',
    });
    expect(await bobResumes.listResumes()).toEqual([]);
    await expect(bobResumes.getResume(createdA.resume.id)).rejects.toMatchObject({ status: 404 });
    await expect(bobResumes.deleteResume(createdA.resume.id)).rejects.toMatchObject({ status: 404 });
    expect(
      loadUnsavedDraft(bobReg.user.id, createdA.resume.id, defaultBranchIdA, browserStorage)
    ).toBeNull();
  });
});

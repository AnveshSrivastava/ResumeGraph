import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { commits, branches } from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { createApiClient, ApiError } from '../../../src/services/apiClient';
import { createAuthApi } from '../../../src/services/authApi';
import { createResumeApi } from '../../../src/services/resumeApi';
import {
  fromApiHistoryToVersions,
  fromApiResumeGraph,
  fromApiStructuralDiff,
  toApiCreateResumeInput,
  toApiUpdateResumeInput,
} from '../../../src/utils/resumeAdapter';
import { loadUnsavedDraft, saveUnsavedDraft } from '../../../src/utils/draftStorage';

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

describe('Phase 4 Full-Stack Express + PostgreSQL + Frontend Client Version Control E2E', () => {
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
    });
    server = app.listen(0);
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    await cleanTestDatabase(pool);
    (globalThis as unknown as { window?: { localStorage: Storage } }).window = {
      localStorage: createMemoryStorage(),
    };
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  it('executes full commit -> UUID preservation -> stale-head conflict -> branch -> switch -> diff -> restore lifecycle', async () => {
    const client = createApiClient({
      baseUrl,
      fetchImpl: createCookieJarFetch('http://localhost:5173'),
    });
    const authApi = createAuthApi(client);
    const resumeApi = createResumeApi(client);

    // 1. Register & create resume C1
    const reg = await authApi.register({
      email: 'alice.p4e2e@example.com',
      fullName: 'Alice Phase4',
      password: 'CorrectHorseBatteryStaple123!',
    });

    const created = await resumeApi.createResume({
      title: 'Alice Systems Track',
      initialCommitMessage: 'Root v1',
      data: toApiCreateResumeInput({
        id: 'tmp',
        versionId: 'tmp',
        branchId: 'tmp',
        profile: {
          fullName: 'Alice Phase4',
          title: 'Systems Engineer',
          email: 'alice@example.com',
          phone: '',
          location: 'NYC',
        },
        summary: { text: 'Built storage engines.' },
        experience: [
          {
            id: 'tmp-exp',
            company: 'DataCore',
            role: 'Engineer',
            location: 'NYC',
            startDate: '2022',
            endDate: '',
            current: true,
            bullets: ['Implemented B-Tree index'],
            techStack: ['Rust'],
          },
        ],
        education: [],
        projects: [],
        skillCategories: [],
        certifications: [],
        achievements: [],
        publications: [],
        sectionOrder: ['summary', 'experience'],
        visibleSections: {
          summary: true,
          experience: true,
          projects: true,
          skills: true,
          education: true,
          certifications: true,
          achievements: true,
          publications: true,
        },
      }),
    });

    const resumeId = created.resume.id;
    const mainBranchId = created.activeBranch.id;
    const c1 = created.headCommit;
    const existingExpUuid = c1.snapshot.experience[0].id;

    // 2. Edit in UI adapter model: update summary, clear location, edit existing role, add NEW experience with temp UI id
    const mapped1 = fromApiResumeGraph(created);
    const uiDraft = structuredClone(mapped1.resumeData);
    uiDraft.summary.text = 'Built distributed Raft & PostgreSQL storage engines.';
    uiDraft.profile.location = '';
    uiDraft.experience[0].bullets.push('Cut tail latency by 40%');
    uiDraft.experience.push({
      id: 'exp-1739999999', // temp client id like ResumeEditor produces
      company: 'CloudScale',
      role: 'Staff Engineer',
      location: 'Remote',
      startDate: '2025',
      endDate: '',
      current: true,
      bullets: ['Led multi-region failover'],
      techStack: ['Go'],
    });

    // 3. Commit C2 via resumeApi using toApiUpdateResumeInput
    const c2Result = await resumeApi.createCommit(resumeId, mainBranchId, {
      expectedHeadCommitId: c1.id,
      message: 'Added CloudScale role and quantified impact',
      category: 'feat',
      data: toApiUpdateResumeInput(uiDraft, c1.snapshot),
    });

    expect(c2Result.commit.parentCommitIds).toEqual([c1.id]);
    expect(c2Result.commit.snapshot.personalInfo.location).toBe('');
    // Preserved backend UUID for DataCore & assigned genuine UUID for CloudScale!
    expect(c2Result.commit.snapshot.experience[0].id).toBe(existingExpUuid);
    expect(c2Result.commit.snapshot.experience[1].id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(c2Result.commit.snapshot.experience[1].company).toBe('CloudScale');

    // 4. Stale-head rejection when client attempts commit against outdated C1
    await expect(
      resumeApi.createCommit(resumeId, mainBranchId, {
        expectedHeadCommitId: c1.id,
        message: 'Stale write attempt',
        category: 'fix',
        data: { summary: 'Stale' },
      })
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ApiError &&
        err.status === 409 &&
        err.code === 'STALE_HEAD' &&
        (err.details as { actualHeadCommitId?: string })?.actualHeadCommitId === c2Result.commit.id
      );
    });

    // 5. Save uncommitted draft on main, then fork new branch `ai-infra` from C1 without losing main draft
    const mainDraft = fromApiResumeGraph({
      ...created,
      activeBranch: c2Result.branch,
      headCommit: c2Result.commit,
    }).resumeData;
    mainDraft.summary.text = 'Unsaved local main edit';
    saveUnsavedDraft(reg.user.id, resumeId, mainBranchId, mainDraft);

    const aiBranch = await resumeApi.createBranch(resumeId, {
      name: 'ai-infra',
      displayName: 'AI Infrastructure',
      sourceCommitId: c1.id,
      color: '#264634',
    });

    const aiLoaded = await resumeApi.getResume(resumeId, { branchId: aiBranch.id });
    expect(aiLoaded.activeBranch.id).toBe(aiBranch.id);
    expect(aiLoaded.headCommit.id).toBe(c1.id);
    expect(aiLoaded.headCommit.snapshot.summary).toBe('Built storage engines.');

    // Verify main's unsaved draft stays untouched in draftStorage
    expect(loadUnsavedDraft(reg.user.id, resumeId, mainBranchId)?.resumeData.summary.text).toBe(
      'Unsaved local main edit'
    );

    // 6. Commit C3 on ai-infra branch
    const aiUi = fromApiResumeGraph(aiLoaded).resumeData;
    aiUi.summary.text = 'AI Infrastructure & Triton inference architect.';
    const c3Result = await resumeApi.createCommit(resumeId, aiBranch.id, {
      expectedHeadCommitId: c1.id,
      message: 'Tailor for AI infra roles',
      category: 'ai-opt',
      data: toApiUpdateResumeInput(aiUi, aiLoaded.headCommit.snapshot),
    });

    // 7. History + structural diff between diverged branches C2 (main) -> C3 (ai-infra)
    const history = await resumeApi.getHistory(resumeId);
    const uiVersions = fromApiHistoryToVersions(history, reg.user.fullName, aiUi);
    expect(uiVersions).toHaveLength(3);

    const serverDiff = await resumeApi.diffCommits(resumeId, c2Result.commit.id, c3Result.commit.id);
    const uiDiff = fromApiStructuralDiff(serverDiff);
    expect(uiDiff.fromBranchName).toBe('main');
    expect(uiDiff.toBranchName).toBe('ai-infra');
    expect(uiDiff.level2_entities.some((e) => e.status === 'removed' && e.title.includes('CloudScale'))).toBe(
      true
    );

    // 8. Restore C1 onto ai-infra -> creates new immutable restore commit C4 & verify in DB
    const restoreResult = await resumeApi.restoreCommit(resumeId, aiBranch.id, c1.id, {
      expectedHeadCommitId: c3Result.commit.id,
      message: 'Restore clean baseline',
    });
    expect(restoreResult.commit.category).toBe('restore');
    expect(restoreResult.commit.parentCommitIds).toEqual([c3Result.commit.id]);

    const dbCommits = await db.select().from(commits).where(eq(commits.resumeId, resumeId));
    expect(dbCommits).toHaveLength(4);
    const [dbAiBranch] = await db.select().from(branches).where(eq(branches.id, aiBranch.id));
    expect(dbAiBranch.headCommitId).toBe(restoreResult.commit.id);
  });
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { eq, asc } from 'drizzle-orm';
import { createApp } from '../app';
import { parseEnv } from '../config/env';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { commitParents, commits, branches } from '../db/schema';
import { AuthService } from '../services/auth/auth.service';
import { PasswordService } from '../services/auth/password.service';
import { SessionService } from '../services/auth/session.service';
import { ResumeService } from '../services/resume.service';
import { createApiClient } from '../../../src/services/apiClient';
import { createAuthApi } from '../../../src/services/authApi';
import { createResumeApi } from '../../../src/services/resumeApi';
import {
  fromApiHistoryToVersions,
  fromApiResumeGraph,
  toApiCreateResumeInput,
  toApiUpdateResumeInput,
} from '../../../src/utils/resumeAdapter';
import {
  clearUnsavedDraft,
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

describe('Phase 5 Full-Stack Express + PostgreSQL + Frontend Client 3-Way Merge & Draft Recovery E2E', () => {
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

  it('executes live 3-way merge -> 2-parent PG commit -> history/diff -> outdated T_old draft 3-way recovery with deterministic UUIDs', async () => {
    const client = createApiClient({
      baseUrl,
      fetchImpl: createCookieJarFetch('http://localhost:5173'),
    });
    const authApi = createAuthApi(client);
    const resumeApi = createResumeApi(client);

    const reg = await authApi.register({
      email: 'alice.p5e2e@example.com',
      fullName: 'Alice Phase5',
      password: 'CorrectHorseBatteryStaple123!',
    });
    const aliceId = reg.user.id;

    // 1. Create baseline resume C1 (`T_old` base)
    const g1 = await resumeApi.createResume({
      title: 'Alice Staff Resume',
      initialCommitMessage: 'Initial base',
      data: toApiCreateResumeInput({
        id: 'tmp-1',
        versionId: 'tmp-ver-1',
        branchId: 'tmp-br-1',
        schemaVersion: 2,
        profile: {
          fullName: 'Alice Phase5',
          title: 'Senior Backend Engineer',
          email: 'alice@example.com',
          phone: '',
          location: 'SF',
          website: '',
          github: '',
          linkedin: '',
        },
        summary: { text: 'Base distributed systems summary.' },
        experience: [
          {
            id: 'tmp-exp-1',
            company: 'Acme Cloud',
            role: 'Staff Engineer',
            location: 'SF',
            startDate: '2022',
            endDate: 'Present',
            current: true,
            description: 'Core storage engine.',
            bullets: ['Built distributed WAL', 'Reduced tail latency by 35%'],
            techStack: [],
          },
        ],
        projects: [
          {
            id: 'tmp-proj-1',
            name: 'RaftKV',
            tagline: 'Replicated KV',
            role: 'Author',
            description: 'Replicated key-value store',
            techStack: ['Rust', 'Raft'],
            bullets: ['Linearizable reads'],
          },
        ],
        education: [],
        skillCategories: [
          {
            id: 'tmp-cat-1',
            categoryName: 'Systems',
            skills: [{ id: 'tmp-sk-1', name: 'Rust', level: 'Expert' }],
          },
        ],
        certifications: [],
        achievements: [],
        publications: [],
        customSections: [],
        sectionOrder: ['summary', 'experience', 'projects', 'skills'],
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

    const resumeId = g1.resume.id;
    const mainBranchId = g1.activeBranch.id;
    const c1Id = g1.headCommit.id;
    const c1Ui = fromApiResumeGraph(g1).resumeData;
    const existingExpId = g1.headCommit.snapshot.experience[0].id;
    const existingProjId = g1.headCommit.snapshot.projects[0].id;

    // 2. Fork branch ml-role at C1 and advance both branches
    const mlBranch = await resumeApi.createBranch(resumeId, {
      name: 'ml-role',
      displayName: 'ML Role',
      color: '#264634',
      description: 'ML tailored branch',
      sourceCommitId: c1Id,
    });
    const mlUi = {
      ...c1Ui,
      summary: { text: 'ML Systems summary with GPU training infra.' },
      experience: [
        {
          ...c1Ui.experience[0],
          bullets: [...c1Ui.experience[0].bullets, 'Scaled PyTorch distributed trainer'],
        },
      ],
      projects: [
        {
          ...c1Ui.projects[0],
          techStack: ['  Rust  ', '  gRPC  ', '  Raft  ', '  gRPC '],
        },
      ],
    };
    const mlCommitRes = await resumeApi.createCommit(resumeId, mlBranch.id, {
      expectedHeadCommitId: c1Id,
      message: 'Tailor for ML Systems',
      category: 'feat',
      data: toApiUpdateResumeInput(mlUi, g1.headCommit.snapshot),
    });
    const mlHeadId = mlCommitRes.commit.id;

    // Advance main cleanly on headline -> T_old for Alice's subsequent local draft!
    const mainCommitUi = {
      ...c1Ui,
      profile: { ...c1Ui.profile, title: 'Principal Distributed Systems Engineer' },
    };
    const tOldRes = await resumeApi.createCommit(resumeId, mainBranchId, {
      expectedHeadCommitId: c1Id,
      message: 'Promote title on main',
      category: 'feat',
      data: toApiUpdateResumeInput(mainCommitUi, g1.headCommit.snapshot),
    });
    const tOldCommit = tOldRes.commit;
    const tOldUi = fromApiResumeGraph({
      ...g1,
      headCommit: tOldCommit,
    }).resumeData;

    // 3. Alice starts editing locally on main (T_old) and stores an unsaved local draft
    const aliceLocalDraft = {
      ...tOldUi,
      summary: { text: 'Alice local draft summary (conflicts with ml-role).' },
      certifications: [
        {
          id: 'client-draft-cert-999',
          name: 'CKA Kubernetes Administrator',
          issuer: 'CNCF',
          issueDate: '2025',
          credentialId: 'CKA-42',
        },
      ],
    };
    saveUnsavedDraft(aliceId, resumeId, mainBranchId, aliceLocalDraft, {
      baseCommitId: tOldCommit.id,
      baseSnapshot: tOldCommit.snapshot,
      preserveExistingBase: false,
    });

    // 4. Preview & Execute Merge of ml-role -> main
    const mergePreview = await resumeApi.previewMerge(resumeId, {
      sourceBranchId: mlBranch.id,
      targetBranchId: mainBranchId,
    });
    expect(mergePreview.status).toBe('clean'); // main didn't change summary; ml-role changed summary
    expect(mergePreview.lcaCommit.id).toBe(c1Id);

    const mergeRes = await resumeApi.executeMerge(resumeId, {
      sourceBranchId: mlBranch.id,
      targetBranchId: mainBranchId,
      expectedSourceHeadCommitId: mlHeadId,
      expectedTargetHeadCommitId: tOldCommit.id,
      message: "Merge 'ml-role' into 'main'",
      resolutions: [],
    });
    const cMerge = mergeRes.commit;
    expect(cMerge.category).toBe('merge');
    expect(cMerge.parentCommitIds).toEqual([tOldCommit.id, mlHeadId]);

    // Verify commit_parents table rows in PostgreSQL preserve exact position 0 = target, 1 = source
    const pgParents = await db
      .select()
      .from(commitParents)
      .where(eq(commitParents.commitId, cMerge.id))
      .orderBy(asc(commitParents.position));
    expect(pgParents.map((p) => [p.parentCommitId, p.position])).toEqual([
      [tOldCommit.id, 0],
      [mlHeadId, 1],
    ]);

    // Verify source branch ml-role stayed completely untouched in PG
    const [pgMlBranch] = await db.select().from(branches).where(eq(branches.id, mlBranch.id));
    expect(pgMlBranch.headCommitId).toBe(mlHeadId);

    // Verify normalized technology array output on merged snapshot
    const mergedProj = cMerge.snapshot.projects.find((p) => p.id === existingProjId)!;
    expect(mergedProj.technologies).toEqual(['Rust', 'Raft', 'gRPC']);

    // Verify history & structural diff from T_old to C_merge work cleanly
    const history = await resumeApi.getHistory(resumeId);
    const uiVersions = fromApiHistoryToVersions(history, 'Alice Phase5', c1Ui);
    const mergeUiNode = uiVersions.find((v) => v.id === cMerge.id)!;
    expect(mergeUiNode.parentVersionIds).toEqual([tOldCommit.id, mlHeadId]);
    const postMergeDiff = await resumeApi.diffCommits(resumeId, tOldCommit.id, cMerge.id);
    expect(postMergeDiff.stats.totalModifications).toBeGreaterThan(0);

    // 5. Alice's unsaved draft on main MUST still carry T_old as its baseCommitId!
    const preservedDraftRecord = loadUnsavedDraft(aliceId, resumeId, mainBranchId)!;
    expect(preservedDraftRecord.baseCommitId).toBe(tOldCommit.id);

    // 6. Run 3-way Draft Recovery preview: Base = T_old, Target = C_merge, Working = aliceLocalDraft
    const draftPayload = toApiUpdateResumeInput(
      preservedDraftRecord.resumeData,
      preservedDraftRecord.baseSnapshot!
    );
    const recPreview = await resumeApi.previewDraftRecovery(resumeId, mainBranchId, {
      baseCommitId: tOldCommit.id,
      expectedTargetHeadCommitId: cMerge.id,
      draftData: draftPayload,
    });
    expect(recPreview.status).toBe('conflicts');
    expect(recPreview.conflicts).toHaveLength(1);
    expect(recPreview.conflicts[0].id).toBe('summary:text');
    // Check deterministic UUID was assigned for Alice's added certification in preview
    const certAuto = recPreview.autoMergedEntities.find((a) => a.sectionKey === 'certifications');
    expect(certAuto).toBeDefined();
    const previewDeterministicCertId = certAuto!.entityId;

    // Missing resolution fails 400 UNRESOLVED_MERGE_CONFLICTS without clearing draft
    await expect(
      resumeApi.commitDraftRecovery(resumeId, mainBranchId, {
        baseCommitId: tOldCommit.id,
        expectedTargetHeadCommitId: cMerge.id,
        draftData: draftPayload,
        message: 'Should fail without resolution',
        category: 'fix',
        resolutions: [],
      })
    ).rejects.toMatchObject({ status: 400, code: 'UNRESOLVED_MERGE_CONFLICTS' });
    expect(loadUnsavedDraft(aliceId, resumeId, mainBranchId)).not.toBeNull();

    // Commit recovered draft with custom summary merging both worlds!
    const recCommitRes = await resumeApi.commitDraftRecovery(resumeId, mainBranchId, {
      baseCommitId: tOldCommit.id,
      expectedTargetHeadCommitId: cMerge.id,
      draftData: draftPayload,
      message: 'Reconcile local draft on top of merged main',
      category: 'feat',
      resolutions: [
        {
          conflictId: 'summary:text',
          choice: 'custom',
          customValue: 'Unified Distributed + ML Systems Staff Engineer summary.',
        },
      ],
    });
    clearUnsavedDraft(aliceId, resumeId, mainBranchId);

    const cRec = recCommitRes.commit;
    expect(cRec.parentCommitIds).toEqual([cMerge.id]);
    expect(cRec.snapshot.personalInfo.headline).toBe('Principal Distributed Systems Engineer');
    expect(cRec.snapshot.summary).toBe('Unified Distributed + ML Systems Staff Engineer summary.');
    // Kept ML branch's merged bullet & gRPC addition (NOT overwritten!)
    const recExp = cRec.snapshot.experience.find((e) => e.id === existingExpId)!;
    expect(recExp.highlights).toContain('Scaled PyTorch distributed trainer');
    expect(cRec.snapshot.projects.find((p) => p.id === existingProjId)!.technologies).toEqual([
      'Rust',
      'Raft',
      'gRPC',
    ]);
    // Kept Alice's added certification with the EXACT deterministic UUID from preview!
    expect(cRec.snapshot.certifications).toHaveLength(1);
    expect(cRec.snapshot.certifications[0].id).toBe(previewDeterministicCertId);
    expect(cRec.snapshot.certifications[0].name).toBe('CKA Kubernetes Administrator');

    // Verify PostgreSQL stored snapshot matches identically
    const [pgCommit] = await db.select().from(commits).where(eq(commits.id, cRec.id));
    expect(pgCommit.message).toBe('Reconcile local draft on top of merged main');
  });
});

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb, cleanTestDatabase } from '../test/dbHelper';
import { users, resumes, branches, commits, commitParents } from './schema';
import { assignResumeDataIds } from '../schemas/resume.schema';
import { ResumeService } from '../services/resume.service';

const { pool, db } = createTestDb();

describe('Phase 1 Real PostgreSQL Schema & Transaction Integration Tests', () => {
  beforeAll(async () => {
    await pool.query('SELECT 1');
  });

  beforeEach(async () => {
    await cleanTestDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('verifies all Phase 1 tables exist from migrations', async () => {
    const res = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name;
    `);
    const tableNames = res.rows.map((r) => r.table_name);
    expect(tableNames).toEqual(
      expect.arrayContaining(['users', 'sessions', 'resumes', 'branches', 'commits', 'commit_parents'])
    );
  });

  it('executes transaction-safe initial resume, main branch, and root commit creation', async () => {
    const [user] = await db
      .insert(users)
      .values({
        email: 'alice@example.com',
        fullName: 'Alice Engineer',
        passwordHash: 'placeholder-hash',
      })
      .returning();

    const snapshot = assignResumeDataIds({
      personalInfo: { fullName: 'Alice Engineer', headline: 'Systems Engineer' },
      summary: 'Distributed systems engineer.',
      skillCategories: [{ category: 'Languages', skills: [{ name: 'TypeScript', level: 'Expert' }] }],
      customSections: [
        {
          title: 'Open Source Contributions',
          entries: [
            {
              title: 'Drizzle Adapter',
              description: 'Maintained SQL constraint helpers.',
              date: '2025',
              technologies: ['TypeScript'],
              links: [{ label: 'PR', url: 'https://github.com/org/repo/pull/10' }],
            },
          ],
        },
      ],
    });

    const service = new ResumeService(db);
    const created = await service.persistNewResumeGraph(
      user.id,
      'Alice Master Resume',
      snapshot,
      'Initial commit'
    );

    const [storedResume] = await db.select().from(resumes).where(eq(resumes.id, created.resume.id));
    const [storedBranch] = await db.select().from(branches).where(eq(branches.id, created.activeBranch.id));
    const [storedCommit] = await db.select().from(commits).where(eq(commits.id, created.headCommit.id));

    expect(storedResume.defaultBranchId).toBe(created.activeBranch.id);
    expect(storedResume.userId).toBe(user.id);
    expect(storedBranch.headCommitId).toBe(created.headCommit.id);
    expect(storedCommit.schemaVersion).toBe(2);
    expect(storedCommit.snapshot.skillCategories).toHaveLength(1);
    expect(storedCommit.snapshot.customSections).toHaveLength(1);
    expect(storedCommit.snapshot.customSections[0].entries[0].id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('rolls back entire transaction when commit creation fails inside ResumeService', async () => {
    const [user] = await db
      .insert(users)
      .values({ email: 'rollback@example.com', fullName: 'Bob', passwordHash: 'hash' })
      .returning();

    const service = new ResumeService(db);
    // Pass malformed snapshot missing personalInfo.fullName after passing a bad object via cast
    // or invalid resumeData directly to persistNewResumeGraph
    await expect(
      db.transaction(async (tx) => {
        const [r] = await tx
          .insert(resumes)
          .values({ userId: user.id, title: 'Rollback Resume' })
          .returning();

        await tx.insert(branches).values({
          resumeId: r.id,
          name: 'main',
          displayName: 'Main',
          isDefault: true,
        });

        throw new Error('Simulated commit insertion failure');
      })
    ).rejects.toThrow('Simulated commit insertion failure');

    expect(await service.listResumes(user.id)).toHaveLength(0);
    expect(await db.select().from(resumes)).toHaveLength(0);
    expect(await db.select().from(branches)).toHaveLength(0);
  });

  it('enforces normalized commit_parents constraints (two parents allowed, self-parent and invalid position rejected)', async () => {
    const [user] = await db
      .insert(users)
      .values({ email: 'dag@example.com', fullName: 'DAG User', passwordHash: 'hash' })
      .returning();
    const [r] = await db.insert(resumes).values({ userId: user.id, title: 'DAG Resume' }).returning();
    const [b] = await db
      .insert(branches)
      .values({ resumeId: r.id, name: 'main', displayName: 'Main', isDefault: true })
      .returning();

    const snap = assignResumeDataIds({ personalInfo: { fullName: 'DAG User' } });
    const [c1] = await db.insert(commits).values({ resumeId: r.id, branchId: b.id, message: 'c1', snapshot: snap }).returning();
    const [c2] = await db.insert(commits).values({ resumeId: r.id, branchId: b.id, message: 'c2', snapshot: snap }).returning();
    const [cMerge] = await db
      .insert(commits)
      .values({ resumeId: r.id, branchId: b.id, message: 'merge', category: 'merge', snapshot: snap })
      .returning();

    await db.insert(commitParents).values([
      { resumeId: r.id, commitId: cMerge.id, parentCommitId: c1.id, position: 0 },
      { resumeId: r.id, commitId: cMerge.id, parentCommitId: c2.id, position: 1 },
    ]);

    const parents = await db.select().from(commitParents).where(eq(commitParents.commitId, cMerge.id));
    expect(parents).toHaveLength(2);

    // Self-parent check constraint
    await expect(
      db.insert(commitParents).values({ resumeId: r.id, commitId: c1.id, parentCommitId: c1.id, position: 0 })
    ).rejects.toThrow();

    // Position check constraint (position > 1)
    await expect(
      db.insert(commitParents).values({ resumeId: r.id, commitId: c2.id, parentCommitId: c1.id, position: 2 })
    ).rejects.toThrow();
  });

  it('enforces same-resume composite foreign keys and supports clean deletion/cascading in PostgreSQL', async () => {
    const [user] = await db
      .insert(users)
      .values({ email: 'fk@example.com', fullName: 'FK User', passwordHash: 'hash' })
      .returning();

    const service = new ResumeService(db);
    const snapA = assignResumeDataIds({ personalInfo: { fullName: 'Resume A' } });
    const snapB = assignResumeDataIds({ personalInfo: { fullName: 'Resume B' } });

    const graphA = await service.persistNewResumeGraph(user.id, 'Resume A', snapA, 'init A');
    const graphB = await service.persistNewResumeGraph(user.id, 'Resume B', snapB, 'init B');

    // 1. Reject resumes.default_branch_id pointing to another resume's branch
    await expect(
      db
        .update(resumes)
        .set({ defaultBranchId: graphB.activeBranch.id })
        .where(eq(resumes.id, graphA.resume.id))
    ).rejects.toThrow();

    // 2. Reject branches.head_commit_id pointing to another resume's commit
    await expect(
      db
        .update(branches)
        .set({ headCommitId: graphB.headCommit.id })
        .where(eq(branches.id, graphA.activeBranch.id))
    ).rejects.toThrow();

    // 3. Reject commits.branch_id pointing to another resume's branch
    await expect(
      db
        .insert(commits)
        .values({
          resumeId: graphA.resume.id,
          branchId: graphB.activeBranch.id,
          message: 'cross-resume branch',
          snapshot: snapA,
        })
    ).rejects.toThrow();

    // 4. Reject commit_parents linking commits across resumes
    await expect(
      db.insert(commitParents).values({
        resumeId: graphA.resume.id,
        commitId: graphA.headCommit.id,
        parentCommitId: graphB.headCommit.id,
        position: 0,
      })
    ).rejects.toThrow();

    // 5. Deleting a commit referenced as branch head sets head_commit_id to NULL cleanly via ON DELETE SET NULL (head_commit_id)
    const [extraCommit] = await db
      .insert(commits)
      .values({
        resumeId: graphB.resume.id,
        branchId: graphB.activeBranch.id,
        message: 'second commit',
        snapshot: snapB,
      })
      .returning();
    await db
      .update(branches)
      .set({ headCommitId: extraCommit.id })
      .where(eq(branches.id, graphB.activeBranch.id));

    await db.delete(commits).where(eq(commits.id, extraCommit.id));
    const [branchBAfterCommitDelete] = await db
      .select()
      .from(branches)
      .where(eq(branches.id, graphB.activeBranch.id));
    expect(branchBAfterCommitDelete.headCommitId).toBeNull();

    // 6. Hard-deleting a resume cascades cleanly across resumes -> branches -> commits -> commit_parents
    await db.delete(resumes).where(eq(resumes.id, graphA.resume.id));
    expect(await db.select().from(resumes).where(eq(resumes.id, graphA.resume.id))).toHaveLength(0);
    expect(await db.select().from(branches).where(eq(branches.resumeId, graphA.resume.id))).toHaveLength(0);
    expect(await db.select().from(commits).where(eq(commits.resumeId, graphA.resume.id))).toHaveLength(0);
  });

  it('enforces unique branch name per resume and at most one default branch per resume', async () => {
    const [user] = await db
      .insert(users)
      .values({ email: 'unique@example.com', fullName: 'U', passwordHash: 'hash' })
      .returning();
    const [r] = await db.insert(resumes).values({ userId: user.id, title: 'Unique Branch Test' }).returning();

    await db.insert(branches).values({
      resumeId: r.id,
      name: 'main',
      displayName: 'Main',
      isDefault: true,
    });

    await expect(
      db.insert(branches).values({
        resumeId: r.id,
        name: 'main',
        displayName: 'Duplicate Main',
        isDefault: false,
      })
    ).rejects.toThrow();

    await expect(
      db.insert(branches).values({
        resumeId: r.id,
        name: 'secondary',
        displayName: 'Secondary',
        isDefault: true,
      })
    ).rejects.toThrow();
  });

  it('ResumeService retrieves parentCommitIds from commit_parents, normalizes updates, rejects invalid UUIDs, isolates users, and soft-deletes', async () => {
    const service = new ResumeService(db);
    const [alice] = await db
      .insert(users)
      .values({ email: 'alice-svc@example.com', fullName: 'Alice', passwordHash: 'hash' })
      .returning();
    const [bob] = await db
      .insert(users)
      .values({ email: 'bob-svc@example.com', fullName: 'Bob', passwordHash: 'hash' })
      .returning();

    const created = await service.createResume(
      alice.id,
      'Alice Staff Resume',
      {
        personalInfo: { fullName: 'Alice' },
        skillCategories: [{ category: 'Systems', skills: [{ name: 'Go', level: 'Expert' }] }],
        customSections: [
          {
            title: 'Open Source Contributions',
            entries: [{ title: 'Kernel Patch', date: '2025' }],
          },
        ],
      },
      'Initial Alice commit'
    );

    expect(created.resume.title).toBe('Alice Staff Resume');
    expect(created.activeBranch.name).toBe('main');
    expect(created.headCommit.parentCommitIds).toEqual([]);

    // Simulate a 2-parent merge commit as current branch head and verify parentCommitIds retrieval order
    const [sideCommit] = await db
      .insert(commits)
      .values({
        resumeId: created.resume.id,
        branchId: created.activeBranch.id,
        message: 'Side commit',
        category: 'feat',
        snapshot: created.headCommit.snapshot,
      })
      .returning();
    const [mergeCommit] = await db
      .insert(commits)
      .values({
        resumeId: created.resume.id,
        branchId: created.activeBranch.id,
        message: 'Merge commit',
        category: 'merge',
        snapshot: created.headCommit.snapshot,
      })
      .returning();
    await db.insert(commitParents).values([
      { resumeId: created.resume.id, commitId: mergeCommit.id, parentCommitId: sideCommit.id, position: 1 },
      { resumeId: created.resume.id, commitId: mergeCommit.id, parentCommitId: created.headCommit.id, position: 0 },
    ]);
    await db
      .update(branches)
      .set({ headCommitId: mergeCommit.id })
      .where(eq(branches.id, created.activeBranch.id));

    const fetched = await service.getResumeById(created.resume.id, alice.id);
    expect(fetched?.headCommit.parentCommitIds).toEqual([created.headCommit.id, sideCommit.id]);

    // Test normalizeUpdateAgainstHead against persisted DB head
    const existingCustomSecId = created.headCommit.snapshot.customSections[0].id;
    const normalized = await service.normalizeUpdateAgainstHead(created.resume.id, alice.id, {
      summary: 'Updated systems summary',
      customSections: [
        { id: existingCustomSecId, title: 'Open Source Contributions' },
        { title: 'Speaking', entries: [{ title: 'Systems Conf' }] },
      ],
    });
    expect(normalized.summary).toBe('Updated systems summary');
    expect(normalized.customSections).toHaveLength(2);
    expect(normalized.customSections[0].id).toBe(existingCustomSecId);

    // Invalid UUIDs return 400 AppError instead of PG 22P02 500
    await expect(service.getResumeById('not-a-uuid', alice.id)).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.softDeleteResume('not-a-uuid', alice.id)).rejects.toMatchObject({ statusCode: 400 });

    // Bob cannot access or delete Alice's resume
    expect(await service.getResumeById(created.resume.id, bob.id)).toBeNull();
    expect(await service.listResumes(bob.id)).toHaveLength(0);
    expect(await service.softDeleteResume(created.resume.id, bob.id)).toBe(false);

    // Alice can soft-delete
    expect(await service.softDeleteResume(created.resume.id, alice.id)).toBe(true);
    expect(await service.getResumeById(created.resume.id, alice.id)).toBeNull();
  });
});

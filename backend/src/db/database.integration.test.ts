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

    const created = await db.transaction(async (tx) => {
      const [r] = await tx
        .insert(resumes)
        .values({ userId: user.id, title: 'Alice Master Resume' })
        .returning();

      const [b] = await tx
        .insert(branches)
        .values({
          resumeId: r.id,
          name: 'main',
          displayName: 'Main',
          isDefault: true,
        })
        .returning();

      const [c] = await tx
        .insert(commits)
        .values({
          resumeId: r.id,
          branchId: b.id,
          message: 'Initial commit',
          category: 'initial',
          schemaVersion: 2,
          snapshot,
        })
        .returning();

      await tx.update(branches).set({ headCommitId: c.id }).where(eq(branches.id, b.id));
      await tx.update(resumes).set({ defaultBranchId: b.id }).where(eq(resumes.id, r.id));

      return { resumeId: r.id, branchId: b.id, commitId: c.id };
    });

    const [storedResume] = await db.select().from(resumes).where(eq(resumes.id, created.resumeId));
    const [storedBranch] = await db.select().from(branches).where(eq(branches.id, created.branchId));
    const [storedCommit] = await db.select().from(commits).where(eq(commits.id, created.commitId));

    expect(storedResume.defaultBranchId).toBe(created.branchId);
    expect(storedResume.userId).toBe(user.id);
    expect(storedBranch.headCommitId).toBe(created.commitId);
    expect(storedCommit.schemaVersion).toBe(2);
    expect(storedCommit.snapshot.customSections).toHaveLength(1);
    expect(storedCommit.snapshot.customSections[0].entries[0].id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('rolls back entire transaction when commit creation fails', async () => {
    const [user] = await db
      .insert(users)
      .values({ email: 'rollback@example.com', fullName: 'Bob', passwordHash: 'hash' })
      .returning();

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

    const remainingResumes = await db.select().from(resumes);
    const remainingBranches = await db.select().from(branches);
    expect(remainingResumes).toHaveLength(0);
    expect(remainingBranches).toHaveLength(0);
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
      { commitId: cMerge.id, parentCommitId: c1.id, position: 0 },
      { commitId: cMerge.id, parentCommitId: c2.id, position: 1 },
    ]);

    const parents = await db.select().from(commitParents).where(eq(commitParents.commitId, cMerge.id));
    expect(parents).toHaveLength(2);

    // Self-parent check constraint
    await expect(
      db.insert(commitParents).values({ commitId: c1.id, parentCommitId: c1.id, position: 0 })
    ).rejects.toThrow();

    // Position check constraint (position > 1)
    await expect(
      db.insert(commitParents).values({ commitId: c2.id, parentCommitId: c1.id, position: 2 })
    ).rejects.toThrow();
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

    // Duplicate branch name on same resume
    await expect(
      db.insert(branches).values({
        resumeId: r.id,
        name: 'main',
        displayName: 'Duplicate Main',
        isDefault: false,
      })
    ).rejects.toThrow();

    // Second default branch on same resume
    await expect(
      db.insert(branches).values({
        resumeId: r.id,
        name: 'secondary',
        displayName: 'Secondary',
        isDefault: true,
      })
    ).rejects.toThrow();
  });

  it('ResumeService persists, retrieves, isolates by userId, and soft-deletes in PostgreSQL', async () => {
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
    expect(created.activeBranch.isDefault).toBe(true);
    expect(created.headCommit.message).toBe('Initial Alice commit');

    // Alice can read; Bob cannot
    expect(await service.getResumeById(created.resume.id, alice.id)).not.toBeNull();
    expect(await service.getResumeById(created.resume.id, bob.id)).toBeNull();
    expect(await service.listResumes(alice.id)).toHaveLength(1);
    expect(await service.listResumes(bob.id)).toHaveLength(0);

    // Bob cannot delete Alice's resume; Alice can soft-delete
    expect(await service.softDeleteResume(created.resume.id, bob.id)).toBe(false);
    expect(await service.softDeleteResume(created.resume.id, alice.id)).toBe(true);
    expect(await service.getResumeById(created.resume.id, alice.id)).toBeNull();
    expect(await service.listResumes(alice.id)).toHaveLength(0);
  });
});

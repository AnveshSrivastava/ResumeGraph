import { eq, and, isNull, desc, asc, inArray } from 'drizzle-orm';
import { db } from '../config/db';
import {
  resumes,
  branches,
  commits,
  commitParents,
  resumeCreationIdempotency,
} from '../db/schema';
import { sha256CanonicalJson } from '../utils/canonicalJson';
import {
  BranchEntity,
  CommitCategory,
  CommitEntity,
  CommitSummary,
  CreateBranchInput,
  CreateCommitInput,
  CreateCommitResult,
  CreateResumeDataInput,
  DraftRecoveryCommitInput,
  DraftRecoveryPreviewInput,
  DraftRecoveryPreviewResult,
  MergeExecuteInput,
  MergePreviewResult,
  MergeResolution,
  RestoreCommitInput,
  ResumeData,
  ResumeHistoryGraph,
  ResumeSummary,
  ResumeWithGraph,
  StructuralDiffResult,
  UpdateResumeDataInput,
} from '../types/resume';
import { DiffService, diffService as defaultDiffService } from './diff.service';
import { MergeService, mergeService as defaultMergeService } from './merge.service';
import {
  assignResumeDataIds,
  createDeterministicUuidFactory,
  normalizeResumeDataForUpdate,
  resumeDataSchema,
  uuidParamSchema,
} from '../schemas/resume.schema';
import { AppError } from '../middlewares/errorHandler';

function assertValidUuid(value: string, label: string): void {
  const parsed = uuidParamSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(`Invalid ${label} UUID format`, 400);
  }
}

function isBranchNameUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as {
    code?: unknown;
    constraint?: unknown;
    cause?: { code?: unknown; constraint?: unknown };
  };
  if (errObj.code === '23505' && errObj.constraint === 'branches_resume_id_name_uidx') {
    return true;
  }
  return (
    errObj.cause?.code === '23505' && errObj.cause?.constraint === 'branches_resume_id_name_uidx'
  );
}

function isCreationIdempotencyUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as {
    code?: unknown;
    constraint?: unknown;
    cause?: { code?: unknown; constraint?: unknown };
  };
  const code = errObj.code ?? errObj.cause?.code;
  const constraint = errObj.constraint ?? errObj.cause?.constraint;
  return (
    code === '23505' &&
    (constraint === 'resume_creation_idempotency_user_id_idempotency_key_pk' ||
      constraint === 'resume_creation_idempotency_pkey')
  );
}

function toBranchEntity(row: typeof branches.$inferSelect): BranchEntity {
  return {
    id: row.id,
    resumeId: row.resumeId,
    name: row.name,
    displayName: row.displayName,
    color: row.color,
    description: row.description,
    headCommitId: row.headCommitId,
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toResumeSummary(row: typeof resumes.$inferSelect): ResumeSummary {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    defaultBranchId: row.defaultBranchId,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toCommitEntity(row: typeof commits.$inferSelect, parentCommitIds: string[]): CommitEntity {
  return {
    id: row.id,
    resumeId: row.resumeId,
    branchId: row.branchId,
    parentCommitIds,
    message: row.message,
    category: row.category as CommitCategory,
    schemaVersion: row.schemaVersion,
    snapshot: row.snapshot as ResumeData,
    createdAt: row.createdAt,
  };
}

function toCommitSummary(row: typeof commits.$inferSelect, parentCommitIds: string[]): CommitSummary {
  const snap = row.snapshot as ResumeData;
  const skillCount = (snap.skillCategories ?? []).reduce(
    (acc, cat) => acc + (cat.skills?.length ?? 0),
    0
  );
  return {
    id: row.id,
    resumeId: row.resumeId,
    branchId: row.branchId,
    parentCommitIds,
    message: row.message,
    category: row.category as CommitCategory,
    schemaVersion: row.schemaVersion,
    entityCounts: {
      experience: snap.experience?.length ?? 0,
      projects: snap.projects?.length ?? 0,
      skills: skillCount,
      education: snap.education?.length ?? 0,
    },
    createdAt: row.createdAt,
  };
}

export class ResumeService {
  constructor(private readonly database = db) {}

  /**
   * Transactionally creates a resume, its default `main` branch, and its initial root commit.
   */
  async createResume(
    userId: string,
    title: string,
    dataInput: CreateResumeDataInput,
    initialCommitMessage = 'Initial commit'
  ): Promise<ResumeWithGraph> {
    assertValidUuid(userId, 'userId');
    const fullResumeData = assignResumeDataIds(dataInput);
    return this.persistNewResumeGraph(userId, title, fullResumeData, initialCommitMessage);
  }

  /**
   * Durable PostgreSQL-backed idempotent resume creation.
   * Replaying the same (userId, idempotencyKey) with identical payload returns the original graph;
   * reusing the same key with a different payload rejects with 409 IDEMPOTENCY_KEY_CONFLICT.
   */
  async createResumeIdempotent(
    userId: string,
    title: string,
    dataInput: CreateResumeDataInput,
    initialCommitMessage = 'Initial commit',
    idempotencyKey?: string
  ): Promise<{ graph: ResumeWithGraph; replayed: boolean }> {
    assertValidUuid(userId, 'userId');
    if (!idempotencyKey) {
      const graph = await this.createResume(userId, title, dataInput, initialCommitMessage);
      return { graph, replayed: false };
    }

    const normalizedKey = idempotencyKey.trim();
    const requestHash = sha256CanonicalJson({
      title,
      data: dataInput,
      initialCommitMessage,
    });

    const resolveExistingIdempotency = async (): Promise<{
      graph: ResumeWithGraph;
      replayed: boolean;
    } | null> => {
      const [existing] = await this.database
        .select()
        .from(resumeCreationIdempotency)
        .where(
          and(
            eq(resumeCreationIdempotency.userId, userId),
            eq(resumeCreationIdempotency.idempotencyKey, normalizedKey)
          )
        )
        .limit(1);

      if (!existing) return null;

      if (existing.requestHash !== requestHash) {
        throw new AppError(
          'Idempotency key has already been used for a different resume creation payload.',
          409,
          undefined,
          'IDEMPOTENCY_KEY_CONFLICT'
        );
      }

      const existingGraph = await this.getResumeById(existing.resumeId, userId);
      if (!existingGraph) {
        throw new AppError(
          'The resume originally created with this idempotency key no longer exists.',
          409,
          undefined,
          'IDEMPOTENCY_RESOURCE_DELETED'
        );
      }
      return { graph: existingGraph, replayed: true };
    };

    const fastHit = await resolveExistingIdempotency();
    if (fastHit) return fastHit;

    const fullResumeData = assignResumeDataIds(dataInput);
    try {
      const graph = await this.persistNewResumeGraph(
        userId,
        title,
        fullResumeData,
        initialCommitMessage,
        {
          idempotencyKey: normalizedKey,
          requestHash,
        }
      );
      return { graph, replayed: false };
    } catch (error) {
      if (isCreationIdempotencyUniqueViolation(error)) {
        const concurrentHit = await resolveExistingIdempotency();
        if (concurrentHit) return concurrentHit;
      }
      throw error;
    }
  }

  /**
   * Transactionally persists a pre-validated ResumeData snapshot as a new resume,
   * creating the `main` branch and initial root commit atomically.
   */
  async persistNewResumeGraph(
    userId: string,
    title: string,
    data: ResumeData,
    initialCommitMessage = 'Initial commit',
    idempotency?: { idempotencyKey: string; requestHash: string }
  ): Promise<ResumeWithGraph> {
    assertValidUuid(userId, 'userId');
    const validatedData = resumeDataSchema.parse(data);

    return this.database.transaction(async (tx) => {
      const [insertedResume] = await tx
        .insert(resumes)
        .values({
          userId,
          title,
        })
        .returning();

      if (idempotency) {
        await tx.insert(resumeCreationIdempotency).values({
          userId,
          idempotencyKey: idempotency.idempotencyKey,
          requestHash: idempotency.requestHash,
          resumeId: insertedResume.id,
        });
      }

      const [mainBranch] = await tx
        .insert(branches)
        .values({
          resumeId: insertedResume.id,
          name: 'main',
          displayName: 'Main',
          color: '#121212',
          description: 'Canonical main branch',
          isDefault: true,
        })
        .returning();

      const [rootCommit] = await tx
        .insert(commits)
        .values({
          resumeId: insertedResume.id,
          branchId: mainBranch.id,
          message: initialCommitMessage,
          category: 'initial',
          schemaVersion: validatedData.schemaVersion,
          snapshot: validatedData,
        })
        .returning();

      const [updatedBranch] = await tx
        .update(branches)
        .set({ headCommitId: rootCommit.id, updatedAt: new Date() })
        .where(eq(branches.id, mainBranch.id))
        .returning();

      const [updatedResume] = await tx
        .update(resumes)
        .set({ defaultBranchId: mainBranch.id, updatedAt: new Date() })
        .where(eq(resumes.id, insertedResume.id))
        .returning();

      const resumeSummary: ResumeSummary = {
        id: updatedResume.id,
        userId: updatedResume.userId,
        title: updatedResume.title,
        defaultBranchId: updatedResume.defaultBranchId,
        deletedAt: updatedResume.deletedAt,
        createdAt: updatedResume.createdAt,
        updatedAt: updatedResume.updatedAt,
      };

      const activeBranch: BranchEntity = {
        id: updatedBranch.id,
        resumeId: updatedBranch.resumeId,
        name: updatedBranch.name,
        displayName: updatedBranch.displayName,
        color: updatedBranch.color,
        description: updatedBranch.description,
        headCommitId: updatedBranch.headCommitId,
        isDefault: updatedBranch.isDefault,
        createdAt: updatedBranch.createdAt,
        updatedAt: updatedBranch.updatedAt,
      };

      const headCommit: CommitEntity = {
        id: rootCommit.id,
        resumeId: rootCommit.resumeId,
        branchId: rootCommit.branchId,
        parentCommitIds: [],
        message: rootCommit.message,
        category: 'initial',
        schemaVersion: rootCommit.schemaVersion,
        snapshot: rootCommit.snapshot as ResumeData,
        createdAt: rootCommit.createdAt,
      };

      return {
        resume: resumeSummary,
        branches: [activeBranch],
        activeBranch,
        headCommit,
      };
    });
  }

  /**
   * Retrieves a user-owned resume along with its branches and default branch head commit
   * (including parentCommitIds queried from commit_parents).
   */
  async getResumeById(
    resumeId: string,
    userId: string,
    branchId?: string
  ): Promise<ResumeWithGraph | null> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');
    if (branchId !== undefined) {
      assertValidUuid(branchId, 'branchId');
    }

    const [record] = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) return null;

    const branchRows = await this.database
      .select()
      .from(branches)
      .where(eq(branches.resumeId, record.id))
      .orderBy(desc(branches.isDefault), asc(branches.createdAt));

    let activeBranchRow: typeof branches.$inferSelect | undefined;
    if (branchId) {
      activeBranchRow = branchRows.find((b) => b.id === branchId);
      if (!activeBranchRow) {
        throw new AppError(`Branch not found with id: ${branchId}`, 404, undefined, 'BRANCH_NOT_FOUND');
      }
    } else {
      activeBranchRow =
        branchRows.find((b) => b.id === record.defaultBranchId) ||
        branchRows.find((b) => b.isDefault) ||
        branchRows[0];
    }

    if (!activeBranchRow || !activeBranchRow.headCommitId) {
      throw new AppError('Resume branch state is inconsistent', 500);
    }

    const [headRow] = await this.database
      .select()
      .from(commits)
      .where(and(eq(commits.id, activeBranchRow.headCommitId), eq(commits.resumeId, record.id)))
      .limit(1);

    if (!headRow) {
      throw new AppError('Head commit not found', 500);
    }

    const parentRows = await this.database
      .select({ parentCommitId: commitParents.parentCommitId })
      .from(commitParents)
      .where(eq(commitParents.commitId, headRow.id))
      .orderBy(asc(commitParents.position));

    return {
      resume: toResumeSummary(record),
      branches: branchRows.map(toBranchEntity),
      activeBranch: toBranchEntity(activeBranchRow),
      headCommit: toCommitEntity(
        headRow,
        parentRows.map((p) => p.parentCommitId)
      ),
    };
  }

  /**
   * Lists user-owned non-deleted resumes ordered by most recently updated.
   */
  async listResumes(userId: string): Promise<ResumeSummary[]> {
    assertValidUuid(userId, 'userId');

    const records = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .orderBy(desc(resumes.updatedAt));

    return records.map((record) => ({
      id: record.id,
      userId: record.userId,
      title: record.title,
      defaultBranchId: record.defaultBranchId,
      deletedAt: record.deletedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }));
  }

  /**
   * Updates resume title or normalizes data for an update snapshot (full commit workflow in Phase 4).
   */
  async normalizeUpdateAgainstHead(
    resumeId: string,
    userId: string,
    update: UpdateResumeDataInput
  ): Promise<ResumeData> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');

    const current = await this.getResumeById(resumeId, userId);
    if (!current) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
    }
    const merged = normalizeResumeDataForUpdate(update, current.headCommit.snapshot);
    return resumeDataSchema.parse(merged);
  }

  /**
   * Returns full version history DAG metadata (branches + commits with parent edges)
   * for a user-owned resume.
   */
  async getResumeHistory(resumeId: string, userId: string): Promise<ResumeHistoryGraph> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');

    const [record] = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
    }

    const [branchRows, commitRows, parentRows] = await Promise.all([
      this.database
        .select()
        .from(branches)
        .where(eq(branches.resumeId, resumeId))
        .orderBy(desc(branches.isDefault), asc(branches.createdAt)),
      this.database
        .select()
        .from(commits)
        .where(eq(commits.resumeId, resumeId))
        .orderBy(asc(commits.createdAt), asc(commits.id)),
      this.database
        .select()
        .from(commitParents)
        .where(eq(commitParents.resumeId, resumeId))
        .orderBy(asc(commitParents.position)),
    ]);

    const parentsByCommit = new Map<string, string[]>();
    for (const p of parentRows) {
      const existing = parentsByCommit.get(p.commitId);
      if (existing) {
        existing.push(p.parentCommitId);
      } else {
        parentsByCommit.set(p.commitId, [p.parentCommitId]);
      }
    }

    const mappedCommits: CommitSummary[] = commitRows.map((c) => {
      const snap = c.snapshot as ResumeData;
      const skillCount = (snap.skillCategories ?? []).reduce(
        (acc, cat) => acc + (cat.skills?.length ?? 0),
        0
      );
      return {
        id: c.id,
        resumeId: c.resumeId,
        branchId: c.branchId,
        parentCommitIds: parentsByCommit.get(c.id) ?? [],
        message: c.message,
        category: c.category as CommitCategory,
        schemaVersion: c.schemaVersion,
        entityCounts: {
          experience: snap.experience?.length ?? 0,
          projects: snap.projects?.length ?? 0,
          skills: skillCount,
          education: snap.education?.length ?? 0,
        },
        createdAt: c.createdAt,
      };
    });

    const rootCommit = mappedCommits.find((c) => c.parentCommitIds.length === 0) ?? mappedCommits[0];

    return {
      resume: toResumeSummary(record),
      branches: branchRows.map(toBranchEntity),
      commits: mappedCommits,
      rootCommitId: rootCommit ? rootCommit.id : null,
    };
  }

  /**
   * Fetches an immutable commit snapshot scoped strictly to the user-owned resume.
   */
  async getCommitById(
    resumeId: string,
    commitId: string,
    userId: string
  ): Promise<CommitEntity | null> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(commitId, 'commitId');
    assertValidUuid(userId, 'userId');

    const [record] = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) return null;

    const [commitRow] = await this.database
      .select()
      .from(commits)
      .where(and(eq(commits.id, commitId), eq(commits.resumeId, resumeId)))
      .limit(1);

    if (!commitRow) return null;

    const parentRows = await this.database
      .select({ parentCommitId: commitParents.parentCommitId })
      .from(commitParents)
      .where(eq(commitParents.commitId, commitRow.id))
      .orderBy(asc(commitParents.position));

    return toCommitEntity(
      commitRow,
      parentRows.map((p) => p.parentCommitId)
    );
  }

  /**
   * Forks a new branch on a user-owned resume starting from `sourceCommitId`.
   */
  async createBranch(
    resumeId: string,
    userId: string,
    input: CreateBranchInput
  ): Promise<BranchEntity> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');
    assertValidUuid(input.sourceCommitId, 'sourceCommitId');

    try {
      return await this.database.transaction(async (tx) => {
        const [record] = await tx
          .select()
          .from(resumes)
          .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
          .limit(1);

        if (!record) {
          throw new AppError(`Resume not found with id: ${resumeId}`, 404);
        }

        const [sourceCommit] = await tx
          .select({ id: commits.id })
          .from(commits)
          .where(and(eq(commits.id, input.sourceCommitId), eq(commits.resumeId, resumeId)))
          .limit(1);

        if (!sourceCommit) {
          throw new AppError(
            `Source commit not found on this resume: ${input.sourceCommitId}`,
            404,
            undefined,
            'COMMIT_NOT_FOUND'
          );
        }

        const now = new Date();
        const [createdBranch] = await tx
          .insert(branches)
          .values({
            resumeId,
            name: input.name,
            displayName: input.displayName,
            color: input.color ?? '#121212',
            description: input.description ?? '',
            headCommitId: sourceCommit.id,
            isDefault: false,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await tx.update(resumes).set({ updatedAt: now }).where(eq(resumes.id, resumeId));

        return toBranchEntity(createdBranch);
      });
    } catch (error) {
      if (isBranchNameUniqueViolation(error)) {
        throw new AppError(
          `Branch "${input.name}" already exists on this resume`,
          409,
          undefined,
          'BRANCH_ALREADY_EXISTS'
        );
      }
      throw error;
    }
  }

  private async appendCommitWithOptimisticConcurrency(
    resumeId: string,
    branchId: string,
    userId: string,
    params: {
      expectedHeadCommitId: string;
      message: string;
      category: CommitCategory;
      resolveSnapshot: (
        tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
        parentSnapshot: ResumeData
      ) => Promise<ResumeData>;
    }
  ): Promise<CreateCommitResult> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(branchId, 'branchId');
    assertValidUuid(userId, 'userId');
    assertValidUuid(params.expectedHeadCommitId, 'expectedHeadCommitId');

    return this.database.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(resumes)
        .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
        .limit(1);

      if (!record) {
        throw new AppError(`Resume not found with id: ${resumeId}`, 404);
      }

      const [lockedBranch] = await tx
        .select()
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.resumeId, resumeId)))
        .for('update')
        .limit(1);

      if (!lockedBranch) {
        throw new AppError(`Branch not found with id: ${branchId}`, 404, undefined, 'BRANCH_NOT_FOUND');
      }

      if (lockedBranch.headCommitId !== params.expectedHeadCommitId) {
        throw new AppError(
          'Branch head has moved since you loaded it. Refresh to resolve stale head.',
          409,
          {
            expectedHeadCommitId: params.expectedHeadCommitId,
            actualHeadCommitId: lockedBranch.headCommitId,
          },
          'STALE_HEAD'
        );
      }

      const [parentRow] = await tx
        .select()
        .from(commits)
        .where(and(eq(commits.id, params.expectedHeadCommitId), eq(commits.resumeId, resumeId)))
        .limit(1);

      if (!parentRow) {
        throw new AppError('Parent commit not found', 500);
      }

      const nextSnapshot = resumeDataSchema.parse(
        await params.resolveSnapshot(tx, parentRow.snapshot as ResumeData)
      );

      const now = new Date();
      const [insertedCommit] = await tx
        .insert(commits)
        .values({
          resumeId,
          branchId,
          message: params.message,
          category: params.category,
          schemaVersion: nextSnapshot.schemaVersion,
          snapshot: nextSnapshot,
          createdAt: now,
        })
        .returning();

      await tx.insert(commitParents).values({
        resumeId,
        commitId: insertedCommit.id,
        parentCommitId: params.expectedHeadCommitId,
        position: 0,
      });

      const updatedBranches = await tx
        .update(branches)
        .set({ headCommitId: insertedCommit.id, updatedAt: now })
        .where(
          and(
            eq(branches.id, branchId),
            eq(branches.resumeId, resumeId),
            eq(branches.headCommitId, params.expectedHeadCommitId)
          )
        )
        .returning();

      if (updatedBranches.length !== 1) {
        throw new AppError(
          'Branch head was concurrently modified.',
          409,
          { expectedHeadCommitId: params.expectedHeadCommitId },
          'STALE_HEAD'
        );
      }

      await tx.update(resumes).set({ updatedAt: now }).where(eq(resumes.id, resumeId));

      return {
        branch: toBranchEntity(updatedBranches[0]),
        commit: toCommitEntity(insertedCommit, [params.expectedHeadCommitId]),
      };
    });
  }

  /**
   * Creates an immutable single-parent commit on a branch with optimistic stale-head protection.
   */
  async createCommit(
    resumeId: string,
    branchId: string,
    userId: string,
    input: CreateCommitInput
  ): Promise<CreateCommitResult> {
    return this.appendCommitWithOptimisticConcurrency(resumeId, branchId, userId, {
      expectedHeadCommitId: input.expectedHeadCommitId,
      message: input.message,
      category: input.category,
      resolveSnapshot: async (_tx, parentSnapshot) =>
        normalizeResumeDataForUpdate(input.data, parentSnapshot),
    });
  }

  /**
   * Restores a historical commit snapshot as a new forward commit (`category: 'restore'`) on the target branch.
   */
  async restoreCommit(
    resumeId: string,
    branchId: string,
    targetCommitId: string,
    userId: string,
    input: RestoreCommitInput
  ): Promise<CreateCommitResult> {
    assertValidUuid(targetCommitId, 'targetCommitId');

    return this.appendCommitWithOptimisticConcurrency(resumeId, branchId, userId, {
      expectedHeadCommitId: input.expectedHeadCommitId,
      message: input.message ?? `Restored snapshot ${targetCommitId.slice(0, 8)}`,
      category: 'restore',
      resolveSnapshot: async (tx) => {
        const [targetCommit] = await tx
          .select()
          .from(commits)
          .where(and(eq(commits.id, targetCommitId), eq(commits.resumeId, resumeId)))
          .limit(1);

        if (!targetCommit) {
          throw new AppError(
            `Target commit not found on this resume: ${targetCommitId}`,
            404,
            undefined,
            'COMMIT_NOT_FOUND'
          );
        }

        return structuredClone(targetCommit.snapshot as ResumeData);
      },
    });
  }

  /**
   * Computes a structural diff between two immutable commits belonging to the same user-owned resume.
   */
  async diffCommits(
    resumeId: string,
    fromCommitId: string,
    toCommitId: string,
    userId: string,
    diffSvc: DiffService = defaultDiffService
  ): Promise<StructuralDiffResult> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(fromCommitId, 'fromCommitId');
    assertValidUuid(toCommitId, 'toCommitId');
    assertValidUuid(userId, 'userId');

    const [record] = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
    }

    const [fromRow, toRow, branchRows] = await Promise.all([
      this.database
        .select()
        .from(commits)
        .where(and(eq(commits.id, fromCommitId), eq(commits.resumeId, resumeId)))
        .limit(1)
        .then((rows) => rows[0]),
      this.database
        .select()
        .from(commits)
        .where(and(eq(commits.id, toCommitId), eq(commits.resumeId, resumeId)))
        .limit(1)
        .then((rows) => rows[0]),
      this.database.select().from(branches).where(eq(branches.resumeId, resumeId)),
    ]);

    if (!fromRow) {
      throw new AppError(`Source commit not found: ${fromCommitId}`, 404, undefined, 'COMMIT_NOT_FOUND');
    }
    if (!toRow) {
      throw new AppError(`Target commit not found: ${toCommitId}`, 404, undefined, 'COMMIT_NOT_FOUND');
    }

    const branchMap = new Map(branchRows.map((b) => [b.id, b.name]));

    return diffSvc.computeStructuralDiff(fromRow.snapshot as ResumeData, toRow.snapshot as ResumeData, {
      fromCommitId: fromRow.id,
      toCommitId: toRow.id,
      fromBranchName: (fromRow.branchId && branchMap.get(fromRow.branchId)) || 'detached',
      toBranchName: (toRow.branchId && branchMap.get(toRow.branchId)) || 'detached',
    });
  }

  private async loadDagMetadata(
    executor: typeof this.database | Parameters<Parameters<typeof db.transaction>[0]>[0],
    resumeId: string
  ) {
    const [commitRows, parentRows] = await Promise.all([
      executor.select().from(commits).where(eq(commits.resumeId, resumeId)),
      executor
        .select()
        .from(commitParents)
        .where(eq(commitParents.resumeId, resumeId))
        .orderBy(asc(commitParents.position)),
    ]);

    const commitById = new Map(commitRows.map((c) => [c.id, c]));
    const parentsByCommit = new Map<string, string[]>();
    for (const p of parentRows) {
      const existing = parentsByCommit.get(p.commitId);
      if (existing) {
        existing.push(p.parentCommitId);
      } else {
        parentsByCommit.set(p.commitId, [p.parentCommitId]);
      }
    }

    return { commitById, parentsByCommit };
  }

  /**
   * Computes an advisory 3-way merge preview using exact maximal common ancestor (LCA) discovery.
   */
  async previewMerge(
    resumeId: string,
    userId: string,
    sourceBranchId: string,
    targetBranchId: string,
    partialResolutions: MergeResolution[] = [],
    mergeSvc: MergeService = defaultMergeService
  ): Promise<MergePreviewResult> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');
    assertValidUuid(sourceBranchId, 'sourceBranchId');
    assertValidUuid(targetBranchId, 'targetBranchId');
    if (sourceBranchId === targetBranchId) {
      throw new AppError('Source and target branches must be different', 400);
    }

    const [record] = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
    }

    const branchRows = await this.database
      .select()
      .from(branches)
      .where(and(eq(branches.resumeId, resumeId), inArray(branches.id, [sourceBranchId, targetBranchId])));

    const sourceBranch = branchRows.find((b) => b.id === sourceBranchId);
    const targetBranch = branchRows.find((b) => b.id === targetBranchId);
    if (!sourceBranch || !targetBranch || !sourceBranch.headCommitId || !targetBranch.headCommitId) {
      throw new AppError('Source or target branch not found on this resume', 404, undefined, 'BRANCH_NOT_FOUND');
    }

    const { commitById, parentsByCommit } = await this.loadDagMetadata(this.database, resumeId);
    const baseInfo = mergeSvc.findMergeBase(
      sourceBranch.headCommitId,
      targetBranch.headCommitId,
      parentsByCommit
    );

    const baseRow = commitById.get(baseInfo.lcaCommitId);
    const sourceRow = commitById.get(sourceBranch.headCommitId);
    const targetRow = commitById.get(targetBranch.headCommitId);
    if (!baseRow || !sourceRow || !targetRow) {
      throw new AppError('Commit history reference missing', 500);
    }

    const lcaSummary = toCommitSummary(baseRow, parentsByCommit.get(baseRow.id) ?? []);

    if (baseInfo.alreadyUpToDate) {
      return {
        status: 'already_up_to_date',
        isFastForwardEligible: false,
        lcaCommit: lcaSummary,
        sourceBranch: toBranchEntity(sourceBranch),
        targetBranch: toBranchEntity(targetBranch),
        sourceHeadCommitId: sourceBranch.headCommitId,
        targetHeadCommitId: targetBranch.headCommitId,
        autoMergedEntities: [],
        conflicts: [],
      };
    }

    const computed = mergeSvc.computeAndMaterialize(
      baseRow.snapshot as ResumeData,
      sourceRow.snapshot as ResumeData,
      targetRow.snapshot as ResumeData,
      partialResolutions,
      { requireCompleteResolutions: false }
    );

    return {
      status: computed.conflicts.length > 0 ? 'conflicts' : 'clean',
      isFastForwardEligible: baseInfo.isFastForwardEligible,
      lcaCommit: lcaSummary,
      sourceBranch: toBranchEntity(sourceBranch),
      targetBranch: toBranchEntity(targetBranch),
      sourceHeadCommitId: sourceBranch.headCommitId,
      targetHeadCommitId: targetBranch.headCommitId,
      autoMergedEntities: computed.autoMergedEntities,
      conflicts: computed.conflicts,
    };
  }

  /**
   * Executes an atomic 3-way merge creating an explicit 2-parent merge commit on `targetBranch`.
   * Locks both branches in deterministic ascending UUID order to eliminate deadlocks.
   */
  async executeMerge(
    resumeId: string,
    userId: string,
    input: MergeExecuteInput,
    mergeSvc: MergeService = defaultMergeService
  ): Promise<CreateCommitResult> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');
    assertValidUuid(input.sourceBranchId, 'sourceBranchId');
    assertValidUuid(input.targetBranchId, 'targetBranchId');
    assertValidUuid(input.expectedSourceHeadCommitId, 'expectedSourceHeadCommitId');
    assertValidUuid(input.expectedTargetHeadCommitId, 'expectedTargetHeadCommitId');
    if (input.sourceBranchId === input.targetBranchId) {
      throw new AppError('Source and target branches must be different', 400);
    }

    const sortedBranchIds = [input.sourceBranchId, input.targetBranchId].sort();

    return this.database.transaction(async (tx) => {
      const [record] = await tx
        .select()
        .from(resumes)
        .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
        .limit(1);

      if (!record) {
        throw new AppError(`Resume not found with id: ${resumeId}`, 404);
      }

      // Deterministic ascending lock order prevents deadlocks across concurrent A->B & B->A merges
      const lockedBranches = await tx
        .select()
        .from(branches)
        .where(and(eq(branches.resumeId, resumeId), inArray(branches.id, sortedBranchIds)))
        .orderBy(asc(branches.id))
        .for('update');

      const sourceBranch = lockedBranches.find((b) => b.id === input.sourceBranchId);
      const targetBranch = lockedBranches.find((b) => b.id === input.targetBranchId);
      if (!sourceBranch || !targetBranch) {
        throw new AppError('Source or target branch not found on this resume', 404, undefined, 'BRANCH_NOT_FOUND');
      }

      if (
        sourceBranch.headCommitId !== input.expectedSourceHeadCommitId ||
        targetBranch.headCommitId !== input.expectedTargetHeadCommitId
      ) {
        throw new AppError(
          'Source or target branch head has moved since merge preview. Reload heads and recompute.',
          409,
          {
            expectedSourceHeadCommitId: input.expectedSourceHeadCommitId,
            actualSourceHeadCommitId: sourceBranch.headCommitId,
            expectedTargetHeadCommitId: input.expectedTargetHeadCommitId,
            actualTargetHeadCommitId: targetBranch.headCommitId,
          },
          'STALE_HEAD'
        );
      }

      const { commitById, parentsByCommit } = await this.loadDagMetadata(tx, resumeId);
      const baseInfo = mergeSvc.findMergeBase(
        input.expectedSourceHeadCommitId,
        input.expectedTargetHeadCommitId,
        parentsByCommit
      );

      if (baseInfo.alreadyUpToDate) {
        throw new AppError(
          'Target branch is already up to date with source branch',
          409,
          { lcaCommitId: baseInfo.lcaCommitId },
          'ALREADY_UP_TO_DATE'
        );
      }

      const baseRow = commitById.get(baseInfo.lcaCommitId);
      const sourceRow = commitById.get(input.expectedSourceHeadCommitId);
      const targetRow = commitById.get(input.expectedTargetHeadCommitId);
      if (!baseRow || !sourceRow || !targetRow) {
        throw new AppError('Commit history reference missing', 500);
      }

      const materialized = mergeSvc.computeAndMaterialize(
        baseRow.snapshot as ResumeData,
        sourceRow.snapshot as ResumeData,
        targetRow.snapshot as ResumeData,
        input.resolutions,
        { requireCompleteResolutions: true }
      );

      const finalSnapshot = resumeDataSchema.parse(materialized.mergedSnapshot);
      const now = new Date();
      const message =
        input.message?.trim() || `Merge branch '${sourceBranch.name}' into '${targetBranch.name}'`;

      const [insertedCommit] = await tx
        .insert(commits)
        .values({
          resumeId,
          branchId: targetBranch.id,
          message,
          category: 'merge',
          schemaVersion: finalSnapshot.schemaVersion,
          snapshot: finalSnapshot,
          createdAt: now,
        })
        .returning();

      // Convention: position 0 = target HEAD, position 1 = source HEAD
      await tx.insert(commitParents).values([
        {
          resumeId,
          commitId: insertedCommit.id,
          parentCommitId: input.expectedTargetHeadCommitId,
          position: 0,
        },
        {
          resumeId,
          commitId: insertedCommit.id,
          parentCommitId: input.expectedSourceHeadCommitId,
          position: 1,
        },
      ]);

      const updatedTargets = await tx
        .update(branches)
        .set({ headCommitId: insertedCommit.id, updatedAt: now })
        .where(
          and(
            eq(branches.id, targetBranch.id),
            eq(branches.resumeId, resumeId),
            eq(branches.headCommitId, input.expectedTargetHeadCommitId)
          )
        )
        .returning();

      if (updatedTargets.length !== 1) {
        throw new AppError('Target branch head was concurrently modified.', 409, undefined, 'STALE_HEAD');
      }

      await tx.update(resumes).set({ updatedAt: now }).where(eq(resumes.id, resumeId));

      return {
        branch: toBranchEntity(updatedTargets[0]),
        commit: toCommitEntity(insertedCommit, [
          input.expectedTargetHeadCommitId,
          input.expectedSourceHeadCommitId,
        ]),
      };
    });
  }

  private async runDraftRecoveryComputation(
    executor: typeof this.database | Parameters<Parameters<typeof db.transaction>[0]>[0],
    resumeId: string,
    branchId: string,
    userId: string,
    input: {
      baseCommitId: string;
      expectedTargetHeadCommitId: string;
      draftData: UpdateResumeDataInput;
      resolutions: MergeResolution[];
    },
    requireCompleteResolutions: boolean,
    lockTargetBranch: boolean,
    mergeSvc: MergeService
  ) {
    const [record] = await executor
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
    }

    const branchQuery = executor
      .select()
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.resumeId, resumeId)));

    const [branchRow] = lockTargetBranch
      ? await branchQuery.for('update').limit(1)
      : await branchQuery.limit(1);

    if (!branchRow || !branchRow.headCommitId) {
      throw new AppError(`Branch not found with id: ${branchId}`, 404, undefined, 'BRANCH_NOT_FOUND');
    }

    if (branchRow.headCommitId !== input.expectedTargetHeadCommitId) {
      throw new AppError(
        'Target branch head has moved since recovery began. Refresh and recompute.',
        409,
        {
          expectedHeadCommitId: input.expectedTargetHeadCommitId,
          actualHeadCommitId: branchRow.headCommitId,
        },
        'STALE_HEAD'
      );
    }

    const { commitById, parentsByCommit } = await this.loadDagMetadata(executor, resumeId);
    const baseRow = commitById.get(input.baseCommitId);
    if (!baseRow) {
      throw new AppError(
        `Draft base commit not found on this resume: ${input.baseCommitId}`,
        404,
        undefined,
        'COMMIT_NOT_FOUND'
      );
    }

    const targetRow = commitById.get(input.expectedTargetHeadCommitId);
    if (!targetRow) {
      throw new AppError('Target head commit not found', 500);
    }

    if (!mergeSvc.isAncestor(input.baseCommitId, input.expectedTargetHeadCommitId, parentsByCommit)) {
      throw new AppError(
        'Draft base commit is not an ancestor of the target branch head.',
        409,
        {
          baseCommitId: input.baseCommitId,
          targetHeadCommitId: input.expectedTargetHeadCommitId,
        },
        'INVALID_DRAFT_BASE'
      );
    }

    const idFactory = createDeterministicUuidFactory(`${resumeId}:${branchId}:${input.baseCommitId}`);
    const normalizedDraft = normalizeResumeDataForUpdate(
      input.draftData,
      baseRow.snapshot as ResumeData,
      idFactory
    );

    const computed = mergeSvc.computeAndMaterialize(
      baseRow.snapshot as ResumeData,
      normalizedDraft,
      targetRow.snapshot as ResumeData,
      input.resolutions,
      { requireCompleteResolutions }
    );

    return {
      branchRow,
      baseRow,
      parentsByCommit,
      computed,
    };
  }

  /**
   * Computes an advisory 3-way draft recovery preview: Base = T_old, Current = C_merge, Working = preserved draft.
   */
  async previewDraftRecovery(
    resumeId: string,
    branchId: string,
    userId: string,
    input: DraftRecoveryPreviewInput,
    mergeSvc: MergeService = defaultMergeService
  ): Promise<DraftRecoveryPreviewResult> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(branchId, 'branchId');
    assertValidUuid(userId, 'userId');
    assertValidUuid(input.baseCommitId, 'baseCommitId');
    assertValidUuid(input.expectedTargetHeadCommitId, 'expectedTargetHeadCommitId');

    const { branchRow, baseRow, parentsByCommit, computed } =
      await this.runDraftRecoveryComputation(
        this.database,
        resumeId,
        branchId,
        userId,
        {
          baseCommitId: input.baseCommitId,
          expectedTargetHeadCommitId: input.expectedTargetHeadCommitId,
          draftData: input.draftData,
          resolutions: input.partialResolutions ?? [],
        },
        false,
        false,
        mergeSvc
      );

    return {
      status: computed.conflicts.length > 0 ? 'conflicts' : 'clean',
      baseCommit: toCommitSummary(baseRow, parentsByCommit.get(baseRow.id) ?? []),
      targetBranch: toBranchEntity(branchRow),
      targetHeadCommitId: input.expectedTargetHeadCommitId,
      autoMergedEntities: computed.autoMergedEntities,
      conflicts: computed.conflicts,
    };
  }

  /**
   * Executes 3-way draft recovery inside a locked transaction, committing reconciled changes onto C_merge.
   */
  async commitDraftRecovery(
    resumeId: string,
    branchId: string,
    userId: string,
    input: DraftRecoveryCommitInput,
    mergeSvc: MergeService = defaultMergeService
  ): Promise<CreateCommitResult> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(branchId, 'branchId');
    assertValidUuid(userId, 'userId');
    assertValidUuid(input.baseCommitId, 'baseCommitId');
    assertValidUuid(input.expectedTargetHeadCommitId, 'expectedTargetHeadCommitId');

    return this.database.transaction(async (tx) => {
      const { computed } = await this.runDraftRecoveryComputation(
        tx,
        resumeId,
        branchId,
        userId,
        {
          baseCommitId: input.baseCommitId,
          expectedTargetHeadCommitId: input.expectedTargetHeadCommitId,
          draftData: input.draftData,
          resolutions: input.resolutions,
        },
        true,
        true,
        mergeSvc
      );

      const finalSnapshot = resumeDataSchema.parse(computed.mergedSnapshot);
      const now = new Date();

      const [insertedCommit] = await tx
        .insert(commits)
        .values({
          resumeId,
          branchId,
          message: input.message,
          category: input.category,
          schemaVersion: finalSnapshot.schemaVersion,
          snapshot: finalSnapshot,
          createdAt: now,
        })
        .returning();

      await tx.insert(commitParents).values({
        resumeId,
        commitId: insertedCommit.id,
        parentCommitId: input.expectedTargetHeadCommitId,
        position: 0,
      });

      const updatedBranches = await tx
        .update(branches)
        .set({ headCommitId: insertedCommit.id, updatedAt: now })
        .where(
          and(
            eq(branches.id, branchId),
            eq(branches.resumeId, resumeId),
            eq(branches.headCommitId, input.expectedTargetHeadCommitId)
          )
        )
        .returning();

      if (updatedBranches.length !== 1) {
        throw new AppError('Target branch head was concurrently modified.', 409, undefined, 'STALE_HEAD');
      }

      await tx.update(resumes).set({ updatedAt: now }).where(eq(resumes.id, resumeId));

      return {
        branch: toBranchEntity(updatedBranches[0]),
        commit: toCommitEntity(insertedCommit, [input.expectedTargetHeadCommitId]),
      };
    });
  }

  /**
   * Soft-deletes a user-owned resume.
   */
  async softDeleteResume(resumeId: string, userId: string): Promise<boolean> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');

    const result = await this.database
      .update(resumes)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .returning();

    return result.length > 0;
  }
}

export const resumeService = new ResumeService();

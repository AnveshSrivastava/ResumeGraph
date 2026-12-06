import { eq, and, isNull, desc, asc } from 'drizzle-orm';
import { db } from '../config/db';
import { resumes, branches, commits, commitParents } from '../db/schema';
import {
  BranchEntity,
  CommitEntity,
  CreateResumeDataInput,
  ResumeData,
  ResumeSummary,
  ResumeWithGraph,
  UpdateResumeDataInput,
} from '../types/resume';
import {
  assignResumeDataIds,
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
   * Transactionally persists a pre-validated ResumeData snapshot as a new resume,
   * creating the `main` branch and initial root commit atomically.
   */
  async persistNewResumeGraph(
    userId: string,
    title: string,
    data: ResumeData,
    initialCommitMessage = 'Initial commit'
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
  async getResumeById(resumeId: string, userId: string): Promise<ResumeWithGraph | null> {
    assertValidUuid(resumeId, 'resumeId');
    assertValidUuid(userId, 'userId');

    const [record] = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) return null;

    const branchRows = await this.database
      .select()
      .from(branches)
      .where(eq(branches.resumeId, record.id));

    const activeBranchRow =
      branchRows.find((b) => b.id === record.defaultBranchId) ||
      branchRows.find((b) => b.isDefault) ||
      branchRows[0];

    if (!activeBranchRow || !activeBranchRow.headCommitId) {
      throw new AppError('Resume branch state is inconsistent', 500);
    }

    const [headRow] = await this.database
      .select()
      .from(commits)
      .where(eq(commits.id, activeBranchRow.headCommitId))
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
      resume: {
        id: record.id,
        userId: record.userId,
        title: record.title,
        defaultBranchId: record.defaultBranchId,
        deletedAt: record.deletedAt,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      },
      branches: branchRows.map((b) => ({
        id: b.id,
        resumeId: b.resumeId,
        name: b.name,
        displayName: b.displayName,
        color: b.color,
        description: b.description,
        headCommitId: b.headCommitId,
        isDefault: b.isDefault,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
      })),
      activeBranch: {
        id: activeBranchRow.id,
        resumeId: activeBranchRow.resumeId,
        name: activeBranchRow.name,
        displayName: activeBranchRow.displayName,
        color: activeBranchRow.color,
        description: activeBranchRow.description,
        headCommitId: activeBranchRow.headCommitId,
        isDefault: activeBranchRow.isDefault,
        createdAt: activeBranchRow.createdAt,
        updatedAt: activeBranchRow.updatedAt,
      },
      headCommit: {
        id: headRow.id,
        resumeId: headRow.resumeId,
        branchId: headRow.branchId,
        parentCommitIds: parentRows.map((p) => p.parentCommitId),
        message: headRow.message,
        category: headRow.category as CommitEntity['category'],
        schemaVersion: headRow.schemaVersion,
        snapshot: headRow.snapshot as ResumeData,
        createdAt: headRow.createdAt,
      },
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

import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../config/db';
import {
  applicationCreationIdempotency,
  applicationEvents,
  branches,
  commitParents,
  commits,
  jdAnalyses,
  jobApplications,
  resumes,
  type ApplicationEventSelect,
  type ApplicationStatus,
  type JdLinkedContext,
  type JobApplicationSelect,
  type JdAnalysisSelect,
} from '../db/schema';
import { AppError } from '../middlewares/errorHandler';
import { idempotencyKeySchema, uuidParamSchema } from '../schemas/resume.schema';

type DbClient = typeof db;

function assertValidUuid(value: string, label: string): void {
  const parsed = uuidParamSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(`Invalid UUID for ${label}`, 400, undefined, 'VALIDATION_ERROR');
  }
}
import type {
  CreateApplicationInput,
  TransitionApplicationInput,
  UpdateApplicationInput,
} from '../schemas/application.schema';
import type { ResumeData } from '../types/resume';
import { sha256CanonicalJson } from '../utils/canonicalJson';
import { hashCanonicalSnapshot } from './jdAlignment.service';
import { MergeService } from './merge.service';

export interface ApplicationEventDto {
  id: string;
  resumeId: string;
  applicationId: string;
  sequenceNumber: number;
  applicationVersion: number;
  eventType: 'created' | 'stage_transition' | 'stage_correction';
  fromStatus: ApplicationStatus | null;
  toStatus: ApplicationStatus;
  eventDate: string;
  note: string;
  isCorrection: boolean;
  correctsEventId: string | null;
  supersededByEventId: string | null;
  createdAt: string;
}

export interface JobApplicationSummaryDto {
  id: string;
  resumeId: string;
  company: string;
  jobTitle: string;
  location: string | null;
  salaryRange: string | null;
  jobUrl: string | null;
  notes: string;
  status: ApplicationStatus;
  branchId: string | null;
  submittedBranchName: string | null;
  branchDisplayName: string | null;
  isBranchDetached: boolean;
  commitId: string | null;
  commitMessage: string | null;
  commitCategory: string | null;
  commitCreatedAt: string | null;
  jdAnalysisId: string | null;
  jdAlignmentScoreSnapshot: number | null;
  jdEvaluatedSnapshotHash: string | null;
  jdAnalysisAlgorithmVersion: string | null;
  jdAnalyzedAt: string | null;
  jdLinkedAt: string | null;
  jdLinkedContext: JdLinkedContext | null;
  isJdAnalysisDeleted: boolean;
  appliedDate: string | null;
  submittedAt: string | null;
  hasSubmitted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface JobApplicationDetailDto extends JobApplicationSummaryDto {
  events: ApplicationEventDto[];
  effectiveEvents: ApplicationEventDto[];
  effectiveReachedStatuses: ApplicationStatus[];
}

export interface CompatibleJdAnalysisDto {
  id: string;
  resumeId: string;
  targetType: 'commit' | 'draft';
  branchId: string | null;
  commitId: string | null;
  evaluatedSnapshotHash: string;
  evaluatedAt: string;
  algorithmVersion: string;
  company: string;
  jobTitle: string;
  alignmentScore: number | null;
  insufficientRequirements: boolean;
  compatibilityReason: 'exact_commit_match' | 'exact_snapshot_hash_match';
  createdAt: string;
}

export interface JdCompatibilityEvaluation {
  compatible: boolean;
  reason: 'exact_commit_match' | 'exact_snapshot_hash_match' | 'snapshot_hash_mismatch';
}

type DbExecutor = DbClient | Parameters<Parameters<DbClient['transaction']>[0]>[0];

function todayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function isPgUniqueViolation(err: unknown, constraintName?: string): boolean {
  if (!err || typeof err !== 'object') return false;
  const pgErr = err as { code?: unknown; constraint?: unknown };
  if (pgErr.code !== '23505') return false;
  if (!constraintName) return true;
  return pgErr.constraint === constraintName;
}

/**
 * Conservative Phase 8 JD analysis compatibility check:
 * Only exact commit match or exact canonical snapshot hash equality is permitted.
 * No positional draft ID normalization or inferred compatibility is allowed.
 */
export function evaluateJdAnalysisCompatibilityWithCommit(
  commit: { id: string; snapshotHash: string },
  analysis: Pick<JdAnalysisSelect, 'targetType' | 'commitId' | 'evaluatedSnapshotHash'>
): JdCompatibilityEvaluation {
  if (analysis.targetType === 'commit' && analysis.commitId === commit.id) {
    return { compatible: true, reason: 'exact_commit_match' };
  }
  if (analysis.evaluatedSnapshotHash === commit.snapshotHash) {
    return { compatible: true, reason: 'exact_snapshot_hash_match' };
  }
  return { compatible: false, reason: 'snapshot_hash_mismatch' };
}

/**
 * Separates raw append-only event history from effective causal stage history by removing
 * transitions superseded by `stage_correction` events.
 */
export function computeEffectiveStageHistory(rawRows: ApplicationEventSelect[]): {
  events: ApplicationEventDto[];
  effectiveEvents: ApplicationEventDto[];
  effectiveReachedStatuses: ApplicationStatus[];
} {
  const sorted = [...rawRows].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const supersededMap = new Map<string, string>();
  for (const row of sorted) {
    if (row.isCorrection && row.correctsEventId) {
      supersededMap.set(row.correctsEventId, row.id);
    }
  }

  const events: ApplicationEventDto[] = sorted.map((row) => ({
    id: row.id,
    resumeId: row.resumeId,
    applicationId: row.applicationId,
    sequenceNumber: row.sequenceNumber,
    applicationVersion: row.applicationVersion,
    eventType: row.eventType as ApplicationEventDto['eventType'],
    fromStatus: (row.fromStatus as ApplicationStatus | null) ?? null,
    toStatus: row.toStatus as ApplicationStatus,
    eventDate: row.eventDate,
    note: row.note,
    isCorrection: row.isCorrection,
    correctsEventId: row.correctsEventId ?? null,
    supersededByEventId: supersededMap.get(row.id) ?? null,
    createdAt: row.createdAt.toISOString(),
  }));

  const effectiveEvents = events.filter((e) => !e.supersededByEventId);
  const effectiveReachedStatuses: ApplicationStatus[] = [];
  const seen = new Set<ApplicationStatus>();
  for (const ev of effectiveEvents) {
    if (!seen.has(ev.toStatus)) {
      seen.add(ev.toStatus);
      effectiveReachedStatuses.push(ev.toStatus);
    }
  }

  return { events, effectiveEvents, effectiveReachedStatuses };
}

export class ApplicationService {
  private readonly mergeSvc = new MergeService();

  constructor(private readonly database: DbClient = db) {}

  private async verifyOwnedResume(
    executor: DbExecutor,
    userId: string,
    resumeId: string
  ): Promise<void> {
    assertValidUuid(userId, 'userId');
    assertValidUuid(resumeId, 'resumeId');

    const [resume] = await executor
      .select({ id: resumes.id })
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!resume) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404, undefined, 'RESUME_NOT_FOUND');
    }
  }

  private async loadParentsByCommit(
    executor: DbExecutor,
    resumeId: string
  ): Promise<Map<string, string[]>> {
    const rows = await executor
      .select()
      .from(commitParents)
      .where(eq(commitParents.resumeId, resumeId));

    const map = new Map<string, string[]>();
    for (const row of rows) {
      const list = map.get(row.commitId) ?? [];
      list.push(row.parentCommitId);
      map.set(row.commitId, list);
    }
    return map;
  }

  /**
   * Resolves a commit belonging to `resumeId` and validates optional branch ancestry
   * strictly via `commit_parents` DAG traversal (never trusting `commit.branchId`).
   */
  private async resolveProvenanceSelection(
    executor: DbExecutor,
    resumeId: string,
    branchId: string | null | undefined,
    commitId: string | null | undefined,
    options: { requireCommit: boolean }
  ): Promise<{
    branchId: string | null;
    branchName: string | null;
    commitRow: typeof commits.$inferSelect | null;
    commitSnapshotHash: string | null;
  }> {
    if (!commitId) {
      if (options.requireCommit) {
        throw new AppError(
          'Submitting an application requires selecting an immutable resume commit.',
          422,
          undefined,
          'MISSING_SUBMISSION_COMMIT'
        );
      }

      if (branchId) {
        const [branchRow] = await executor
          .select()
          .from(branches)
          .where(and(eq(branches.id, branchId), eq(branches.resumeId, resumeId)))
          .limit(1);
        if (!branchRow) {
          throw new AppError(
            `Branch "${branchId}" not found on resume "${resumeId}"`,
            404,
            undefined,
            'BRANCH_NOT_FOUND'
          );
        }
        return {
          branchId: branchRow.id,
          branchName: branchRow.name,
          commitRow: null,
          commitSnapshotHash: null,
        };
      }

      return {
        branchId: null,
        branchName: null,
        commitRow: null,
        commitSnapshotHash: null,
      };
    }

    const [commitRow] = await executor
      .select()
      .from(commits)
      .where(and(eq(commits.id, commitId), eq(commits.resumeId, resumeId)))
      .limit(1);

    if (!commitRow) {
      throw new AppError(
        `Commit "${commitId}" not found on resume "${resumeId}"`,
        404,
        undefined,
        'COMMIT_NOT_FOUND'
      );
    }

    let resolvedBranchId: string | null = null;
    let resolvedBranchName: string | null = null;

    if (branchId) {
      const [branchRow] = await executor
        .select()
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.resumeId, resumeId)))
        .limit(1);

      if (!branchRow) {
        throw new AppError(
          `Branch "${branchId}" not found on resume "${resumeId}"`,
          404,
          undefined,
          'BRANCH_NOT_FOUND'
        );
      }

      if (!branchRow.headCommitId) {
        throw new AppError(
          `Branch "${branchRow.name}" has no head commit.`,
          422,
          undefined,
          'BRANCH_HAS_NO_HEAD'
        );
      }

      const parentsByCommit = await this.loadParentsByCommit(executor, resumeId);
      const reachable = this.mergeSvc.isAncestor(
        commitRow.id,
        branchRow.headCommitId,
        parentsByCommit
      );
      if (!reachable) {
        throw new AppError(
          `Commit "${commitRow.id}" is not reachable from branch "${branchRow.name}" HEAD.`,
          409,
          { commitId: commitRow.id, branchId: branchRow.id, branchName: branchRow.name },
          'COMMIT_NOT_IN_BRANCH'
        );
      }

      resolvedBranchId = branchRow.id;
      resolvedBranchName = branchRow.name;
    }

    const commitSnapshotHash = hashCanonicalSnapshot(commitRow.snapshot as ResumeData);
    return {
      branchId: resolvedBranchId,
      branchName: resolvedBranchName,
      commitRow,
      commitSnapshotHash,
    };
  }

  private async resolveCompatibleJdAnalysis(
    executor: DbExecutor,
    resumeId: string,
    commitRow: typeof commits.$inferSelect | null,
    commitSnapshotHash: string | null,
    jdAnalysisId: string,
    context: JdLinkedContext,
    linkedAt: Date
  ) {
    if (!commitRow || !commitSnapshotHash) {
      throw new AppError(
        'Select a committed resume snapshot before linking a JD alignment analysis.',
        422,
        undefined,
        'COMMIT_REQUIRED_FOR_JD_ANALYSIS'
      );
    }

    const [analysis] = await executor
      .select()
      .from(jdAnalyses)
      .where(and(eq(jdAnalyses.id, jdAnalysisId), eq(jdAnalyses.resumeId, resumeId)))
      .limit(1);

    if (!analysis) {
      throw new AppError(
        `JD analysis "${jdAnalysisId}" not found on resume "${resumeId}"`,
        404,
        undefined,
        'JD_ANALYSIS_NOT_FOUND'
      );
    }

    const compat = evaluateJdAnalysisCompatibilityWithCommit(
      { id: commitRow.id, snapshotHash: commitSnapshotHash },
      analysis
    );
    if (!compat.compatible) {
      throw new AppError(
        'JD analysis snapshot hash does not match the selected resume commit snapshot.',
        409,
        {
          jdAnalysisId,
          commitId: commitRow.id,
          reason: compat.reason,
        },
        'JD_ANALYSIS_SNAPSHOT_MISMATCH'
      );
    }

    return {
      jdAnalysisId: analysis.id,
      jdAlignmentScoreSnapshot: analysis.alignmentScore ?? null,
      jdEvaluatedSnapshotHash: analysis.evaluatedSnapshotHash,
      jdAnalysisAlgorithmVersion: analysis.algorithmVersion,
      jdAnalyzedAt: analysis.evaluatedAt,
      jdLinkedAt: linkedAt,
      jdLinkedContext: context,
    };
  }

  private async hydrateSummaries(
    executor: DbExecutor,
    resumeId: string,
    rows: JobApplicationSelect[]
  ): Promise<JobApplicationSummaryDto[]> {
    if (rows.length === 0) return [];

    const branchIds = Array.from(
      new Set(rows.map((r) => r.branchId).filter((id): id is string => Boolean(id)))
    );
    const commitIds = Array.from(
      new Set(rows.map((r) => r.commitId).filter((id): id is string => Boolean(id)))
    );

    const branchMap = new Map<string, { name: string; displayName: string }>();
    if (branchIds.length > 0) {
      const bRows = await executor
        .select({
          id: branches.id,
          name: branches.name,
          displayName: branches.displayName,
        })
        .from(branches)
        .where(and(eq(branches.resumeId, resumeId), inArray(branches.id, branchIds)));
      for (const b of bRows) {
        branchMap.set(b.id, { name: b.name, displayName: b.displayName });
      }
    }

    const commitMap = new Map<
      string,
      { message: string; category: string; createdAt: Date }
    >();
    if (commitIds.length > 0) {
      const cRows = await executor
        .select({
          id: commits.id,
          message: commits.message,
          category: commits.category,
          createdAt: commits.createdAt,
        })
        .from(commits)
        .where(and(eq(commits.resumeId, resumeId), inArray(commits.id, commitIds)));
      for (const c of cRows) {
        commitMap.set(c.id, {
          message: c.message,
          category: c.category,
          createdAt: c.createdAt,
        });
      }
    }

    return rows.map((row) => {
      const liveBranch = row.branchId ? branchMap.get(row.branchId) : undefined;
      const liveCommit = row.commitId ? commitMap.get(row.commitId) : undefined;
      const hasSubmitted = row.submittedAt !== null;
      return {
        id: row.id,
        resumeId: row.resumeId,
        company: row.company,
        jobTitle: row.jobTitle,
        location: row.location ?? null,
        salaryRange: row.salaryRange ?? null,
        jobUrl: row.jobUrl ?? null,
        notes: row.notes,
        status: row.status as ApplicationStatus,
        branchId: row.branchId ?? null,
        submittedBranchName: row.submittedBranchName ?? null,
        branchDisplayName: liveBranch?.displayName ?? row.submittedBranchName ?? null,
        isBranchDetached:
          hasSubmitted && row.submittedBranchName !== null && row.branchId === null,
        commitId: row.commitId ?? null,
        commitMessage: liveCommit?.message ?? null,
        commitCategory: liveCommit?.category ?? null,
        commitCreatedAt: liveCommit ? liveCommit.createdAt.toISOString() : null,
        jdAnalysisId: row.jdAnalysisId ?? null,
        jdAlignmentScoreSnapshot: row.jdAlignmentScoreSnapshot ?? null,
        jdEvaluatedSnapshotHash: row.jdEvaluatedSnapshotHash ?? null,
        jdAnalysisAlgorithmVersion: row.jdAnalysisAlgorithmVersion ?? null,
        jdAnalyzedAt: row.jdAnalyzedAt ? row.jdAnalyzedAt.toISOString() : null,
        jdLinkedAt: row.jdLinkedAt ? row.jdLinkedAt.toISOString() : null,
        jdLinkedContext: (row.jdLinkedContext as JdLinkedContext | null) ?? null,
        isJdAnalysisDeleted: row.jdAnalysisId === null && row.jdEvaluatedSnapshotHash !== null,
        appliedDate: row.appliedDate ?? null,
        submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
        hasSubmitted,
        version: row.version,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }

  private async getHydratedDetailInExecutor(
    executor: DbExecutor,
    resumeId: string,
    appRow: JobApplicationSelect
  ): Promise<JobApplicationDetailDto> {
    const [summary] = await this.hydrateSummaries(executor, resumeId, [appRow]);
    const rawEvents = await executor
      .select()
      .from(applicationEvents)
      .where(
        and(
          eq(applicationEvents.applicationId, appRow.id),
          eq(applicationEvents.resumeId, resumeId)
        )
      )
      .orderBy(asc(applicationEvents.sequenceNumber));

    const history = computeEffectiveStageHistory(rawEvents);
    return {
      ...summary,
      events: history.events,
      effectiveEvents: history.effectiveEvents,
      effectiveReachedStatuses: history.effectiveReachedStatuses,
    };
  }

  async listApplications(userId: string, resumeId: string): Promise<JobApplicationSummaryDto[]> {
    await this.verifyOwnedResume(this.database, userId, resumeId);
    const rows = await this.database
      .select()
      .from(jobApplications)
      .where(eq(jobApplications.resumeId, resumeId))
      .orderBy(desc(jobApplications.updatedAt), desc(jobApplications.createdAt));
    return this.hydrateSummaries(this.database, resumeId, rows);
  }

  async getApplicationById(
    userId: string,
    resumeId: string,
    applicationId: string
  ): Promise<JobApplicationDetailDto> {
    assertValidUuid(applicationId, 'applicationId');
    await this.verifyOwnedResume(this.database, userId, resumeId);

    const [row] = await this.database
      .select()
      .from(jobApplications)
      .where(and(eq(jobApplications.id, applicationId), eq(jobApplications.resumeId, resumeId)))
      .limit(1);

    if (!row) {
      throw new AppError(
        `Application not found with id: ${applicationId}`,
        404,
        undefined,
        'APPLICATION_NOT_FOUND'
      );
    }

    return this.getHydratedDetailInExecutor(this.database, resumeId, row);
  }

  async listCompatibleAnalysesForCommit(
    userId: string,
    resumeId: string,
    commitId: string
  ): Promise<CompatibleJdAnalysisDto[]> {
    assertValidUuid(commitId, 'commitId');
    await this.verifyOwnedResume(this.database, userId, resumeId);

    const [commitRow] = await this.database
      .select()
      .from(commits)
      .where(and(eq(commits.id, commitId), eq(commits.resumeId, resumeId)))
      .limit(1);

    if (!commitRow) {
      throw new AppError(
        `Commit "${commitId}" not found on resume "${resumeId}"`,
        404,
        undefined,
        'COMMIT_NOT_FOUND'
      );
    }

    const commitSnapshotHash = hashCanonicalSnapshot(commitRow.snapshot as ResumeData);
    const analyses = await this.database
      .select()
      .from(jdAnalyses)
      .where(eq(jdAnalyses.resumeId, resumeId))
      .orderBy(desc(jdAnalyses.createdAt));

    const results: CompatibleJdAnalysisDto[] = [];
    for (const analysis of analyses) {
      const compat = evaluateJdAnalysisCompatibilityWithCommit(
        { id: commitRow.id, snapshotHash: commitSnapshotHash },
        analysis
      );
      if (!compat.compatible) continue;
      const breakdown = analysis.scoreBreakdown as { insufficientRequirements?: boolean } | null;
      results.push({
        id: analysis.id,
        resumeId: analysis.resumeId,
        targetType: analysis.targetType as 'commit' | 'draft',
        branchId: analysis.branchId ?? null,
        commitId: analysis.commitId ?? null,
        evaluatedSnapshotHash: analysis.evaluatedSnapshotHash,
        evaluatedAt: analysis.evaluatedAt.toISOString(),
        algorithmVersion: analysis.algorithmVersion,
        company: analysis.company,
        jobTitle: analysis.jobTitle,
        alignmentScore: analysis.alignmentScore ?? null,
        insufficientRequirements: Boolean(breakdown?.insufficientRequirements),
        compatibilityReason: compat.reason as 'exact_commit_match' | 'exact_snapshot_hash_match',
        createdAt: analysis.createdAt.toISOString(),
      });
    }
    return results;
  }

  async createApplication(
    userId: string,
    resumeId: string,
    input: CreateApplicationInput
  ): Promise<JobApplicationDetailDto> {
    await this.verifyOwnedResume(this.database, userId, resumeId);
    const isSubmitted = input.status === 'applied';
    const now = new Date();
    const today = todayUtcDate();

    return this.database.transaction(async (tx) => {
      const provenance = await this.resolveProvenanceSelection(
        tx,
        resumeId,
        input.branchId,
        input.commitId,
        { requireCommit: isSubmitted }
      );

      let jdMeta: {
        jdAnalysisId: string | null;
        jdAlignmentScoreSnapshot: number | null;
        jdEvaluatedSnapshotHash: string | null;
        jdAnalysisAlgorithmVersion: string | null;
        jdAnalyzedAt: Date | null;
        jdLinkedAt: Date | null;
        jdLinkedContext: JdLinkedContext | null;
      } = {
        jdAnalysisId: null,
        jdAlignmentScoreSnapshot: null,
        jdEvaluatedSnapshotHash: null,
        jdAnalysisAlgorithmVersion: null,
        jdAnalyzedAt: null,
        jdLinkedAt: null,
        jdLinkedContext: null,
      };

      if (input.jdAnalysisId) {
        jdMeta = await this.resolveCompatibleJdAnalysis(
          tx,
          resumeId,
          provenance.commitRow,
          provenance.commitSnapshotHash,
          input.jdAnalysisId,
          isSubmitted ? 'submission' : 'pre_submission',
          now
        );
      }

      const appliedDate = isSubmitted ? (input.appliedDate ?? today) : null;
      const [insertedApp] = await tx
        .insert(jobApplications)
        .values({
          resumeId,
          company: input.company,
          jobTitle: input.jobTitle,
          location: input.location ?? null,
          salaryRange: input.salaryRange ?? null,
          jobUrl: input.jobUrl ?? null,
          notes: input.notes ?? '',
          status: input.status,
          branchId: provenance.branchId,
          submittedBranchName: isSubmitted ? provenance.branchName : null,
          commitId: provenance.commitRow?.id ?? null,
          ...jdMeta,
          appliedDate,
          submittedAt: isSubmitted ? now : null,
          version: 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.insert(applicationEvents).values({
        resumeId,
        applicationId: insertedApp.id,
        sequenceNumber: 1,
        applicationVersion: 1,
        eventType: 'created',
        fromStatus: null,
        toStatus: input.status,
        eventDate: appliedDate ?? today,
        note: isSubmitted
          ? 'Application submitted with locked resume commit snapshot.'
          : 'Saved opportunity to pipeline.',
        isCorrection: false,
        correctsEventId: null,
        createdAt: now,
      });

      return this.getHydratedDetailInExecutor(tx, resumeId, insertedApp);
    });
  }

  async createApplicationIdempotent(
    userId: string,
    resumeId: string,
    input: CreateApplicationInput,
    rawIdempotencyKey: string
  ): Promise<{ application: JobApplicationDetailDto; replayed: boolean }> {
    await this.verifyOwnedResume(this.database, userId, resumeId);
    const normalizedKey = idempotencyKeySchema.parse(rawIdempotencyKey);
    const requestHash = sha256CanonicalJson({
      resumeId,
      company: input.company,
      jobTitle: input.jobTitle,
      location: input.location ?? null,
      salaryRange: input.salaryRange ?? null,
      jobUrl: input.jobUrl ?? null,
      notes: input.notes ?? '',
      status: input.status,
      branchId: input.branchId ?? null,
      commitId: input.commitId ?? null,
      jdAnalysisId: input.jdAnalysisId ?? null,
      appliedDate: input.appliedDate ?? null,
    });

    const checkExisting = async () => {
      const [record] = await this.database
        .select()
        .from(applicationCreationIdempotency)
        .where(
          and(
            eq(applicationCreationIdempotency.resumeId, resumeId),
            eq(applicationCreationIdempotency.idempotencyKey, normalizedKey)
          )
        )
        .limit(1);

      if (!record) return null;

      if (record.requestHash !== requestHash) {
        throw new AppError(
          'Idempotency-Key has already been used for a different application payload.',
          409,
          undefined,
          'IDEMPOTENCY_KEY_CONFLICT'
        );
      }

      if (!record.applicationId || record.deletedAt !== null) {
        throw new AppError(
          'The application originally created with this Idempotency-Key was deleted and cannot be recreated silently. Generate a new Idempotency-Key to create a new application.',
          410,
          { idempotencyKey: normalizedKey, deletedAt: record.deletedAt?.toISOString() ?? null },
          'IDEMPOTENCY_RESOURCE_DELETED'
        );
      }

      const existingApp = await this.getApplicationById(userId, resumeId, record.applicationId);
      return { application: existingApp, replayed: true };
    };

    const fastHit = await checkExisting();
    if (fastHit) return fastHit;

    try {
      const created = await this.database.transaction(async (tx) => {
        const isSubmitted = input.status === 'applied';
        const now = new Date();
        const today = todayUtcDate();

        const provenance = await this.resolveProvenanceSelection(
          tx,
          resumeId,
          input.branchId,
          input.commitId,
          { requireCommit: isSubmitted }
        );

        let jdMeta: {
          jdAnalysisId: string | null;
          jdAlignmentScoreSnapshot: number | null;
          jdEvaluatedSnapshotHash: string | null;
          jdAnalysisAlgorithmVersion: string | null;
          jdAnalyzedAt: Date | null;
          jdLinkedAt: Date | null;
          jdLinkedContext: JdLinkedContext | null;
        } = {
          jdAnalysisId: null,
          jdAlignmentScoreSnapshot: null,
          jdEvaluatedSnapshotHash: null,
          jdAnalysisAlgorithmVersion: null,
          jdAnalyzedAt: null,
          jdLinkedAt: null,
          jdLinkedContext: null,
        };

        if (input.jdAnalysisId) {
          jdMeta = await this.resolveCompatibleJdAnalysis(
            tx,
            resumeId,
            provenance.commitRow,
            provenance.commitSnapshotHash,
            input.jdAnalysisId,
            isSubmitted ? 'submission' : 'pre_submission',
            now
          );
        }

        const appliedDate = isSubmitted ? (input.appliedDate ?? today) : null;
        const [insertedApp] = await tx
          .insert(jobApplications)
          .values({
            resumeId,
            company: input.company,
            jobTitle: input.jobTitle,
            location: input.location ?? null,
            salaryRange: input.salaryRange ?? null,
            jobUrl: input.jobUrl ?? null,
            notes: input.notes ?? '',
            status: input.status,
            branchId: provenance.branchId,
            submittedBranchName: isSubmitted ? provenance.branchName : null,
            commitId: provenance.commitRow?.id ?? null,
            ...jdMeta,
            appliedDate,
            submittedAt: isSubmitted ? now : null,
            version: 1,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        // Insert idempotency claim strictly inside the same DB transaction so failures roll back everything
        await tx.insert(applicationCreationIdempotency).values({
          resumeId,
          idempotencyKey: normalizedKey,
          requestHash,
          applicationId: insertedApp.id,
          deletedAt: null,
          createdAt: now,
        });

        await tx.insert(applicationEvents).values({
          resumeId,
          applicationId: insertedApp.id,
          sequenceNumber: 1,
          applicationVersion: 1,
          eventType: 'created',
          fromStatus: null,
          toStatus: input.status,
          eventDate: appliedDate ?? today,
          note: isSubmitted
            ? 'Application submitted with locked resume commit snapshot.'
            : 'Saved opportunity to pipeline.',
          isCorrection: false,
          correctsEventId: null,
          createdAt: now,
        });

        return this.getHydratedDetailInExecutor(tx, resumeId, insertedApp);
      });

      return { application: created, replayed: false };
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        const concurrentHit = await checkExisting();
        if (concurrentHit) return concurrentHit;
      }
      throw err;
    }
  }

  async updateApplication(
    userId: string,
    resumeId: string,
    applicationId: string,
    input: UpdateApplicationInput
  ): Promise<JobApplicationDetailDto> {
    assertValidUuid(applicationId, 'applicationId');
    await this.verifyOwnedResume(this.database, userId, resumeId);
    const now = new Date();

    return this.database.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM job_applications WHERE id = ${applicationId} AND resume_id = ${resumeId} FOR UPDATE`
      );
      const locked = await tx
        .select()
        .from(jobApplications)
        .where(and(eq(jobApplications.id, applicationId), eq(jobApplications.resumeId, resumeId)))
        .limit(1);

      const existing = locked[0];
      if (!existing) {
        throw new AppError(
          `Application not found with id: ${applicationId}`,
          404,
          undefined,
          'APPLICATION_NOT_FOUND'
        );
      }

      if (existing.version !== input.expectedVersion) {
        throw new AppError(
          'Application was modified concurrently. Refresh latest state before saving changes.',
          409,
          {
            expectedVersion: input.expectedVersion,
            actualVersion: existing.version,
            currentStatus: existing.status,
          },
          'STALE_APPLICATION_VERSION'
        );
      }

      const isSubmitted = existing.submittedAt !== null;
      if (isSubmitted) {
        if (input.branchId !== undefined || input.commitId !== undefined) {
          throw new AppError(
            'Submitted branch and resume commit provenance are permanently locked after submission.',
            409,
            undefined,
            'SUBMISSION_PROVENANCE_LOCKED'
          );
        }
        if (
          input.jdAnalysisId !== undefined &&
          existing.jdEvaluatedSnapshotHash !== null
        ) {
          throw new AppError(
            'Linked JD analysis attribution cannot be altered or removed once recorded on a submitted application.',
            409,
            undefined,
            'SUBMISSION_PROVENANCE_LOCKED'
          );
        }
      }

      let nextBranchId = existing.branchId;
      let nextCommitId = existing.commitId;
      let resolvedCommitRow: typeof commits.$inferSelect | null = null;
      let resolvedCommitHash: string | null = null;

      if (!isSubmitted) {
        const targetBranchId =
          input.branchId !== undefined ? input.branchId : existing.branchId;
        const targetCommitId =
          input.commitId !== undefined ? input.commitId : existing.commitId;

        if (input.branchId !== undefined || input.commitId !== undefined) {
          const provenance = await this.resolveProvenanceSelection(
            tx,
            resumeId,
            targetBranchId,
            targetCommitId,
            { requireCommit: false }
          );
          nextBranchId = provenance.branchId;
          nextCommitId = provenance.commitRow?.id ?? null;
          resolvedCommitRow = provenance.commitRow;
          resolvedCommitHash = provenance.commitSnapshotHash;
        }
      }

      const ensureCommitLoaded = async () => {
        if (resolvedCommitRow && resolvedCommitHash) {
          return { commitRow: resolvedCommitRow, commitSnapshotHash: resolvedCommitHash };
        }
        if (!nextCommitId) {
          return { commitRow: null, commitSnapshotHash: null };
        }
        const [cRow] = await tx
          .select()
          .from(commits)
          .where(and(eq(commits.id, nextCommitId), eq(commits.resumeId, resumeId)))
          .limit(1);
        if (!cRow) {
          throw new AppError('Commit not found', 404, undefined, 'COMMIT_NOT_FOUND');
        }
        resolvedCommitRow = cRow;
        resolvedCommitHash = hashCanonicalSnapshot(cRow.snapshot as ResumeData);
        return { commitRow: resolvedCommitRow, commitSnapshotHash: resolvedCommitHash };
      };

      let jdPatch: {
        jdAnalysisId?: string | null;
        jdAlignmentScoreSnapshot?: number | null;
        jdEvaluatedSnapshotHash?: string | null;
        jdAnalysisAlgorithmVersion?: string | null;
        jdAnalyzedAt?: Date | null;
        jdLinkedAt?: Date | null;
        jdLinkedContext?: JdLinkedContext | null;
      } = {};

      if (input.jdAnalysisId === null) {
        jdPatch = {
          jdAnalysisId: null,
          jdAlignmentScoreSnapshot: null,
          jdEvaluatedSnapshotHash: null,
          jdAnalysisAlgorithmVersion: null,
          jdAnalyzedAt: null,
          jdLinkedAt: null,
          jdLinkedContext: null,
        };
      } else if (input.jdAnalysisId !== undefined) {
        const loaded = await ensureCommitLoaded();
        jdPatch = await this.resolveCompatibleJdAnalysis(
          tx,
          resumeId,
          loaded.commitRow,
          loaded.commitSnapshotHash,
          input.jdAnalysisId,
          isSubmitted ? 'retrospective' : 'pre_submission',
          now
        );
      } else if (
        !isSubmitted &&
        input.commitId !== undefined &&
        existing.jdEvaluatedSnapshotHash !== null
      ) {
        // Clear stale JD score metadata if commit changed to an incompatible snapshot
        const loaded = await ensureCommitLoaded();
        if (
          !loaded.commitRow ||
          !loaded.commitSnapshotHash ||
          existing.jdEvaluatedSnapshotHash !== loaded.commitSnapshotHash
        ) {
          jdPatch = {
            jdAnalysisId: null,
            jdAlignmentScoreSnapshot: null,
            jdEvaluatedSnapshotHash: null,
            jdAnalysisAlgorithmVersion: null,
            jdAnalyzedAt: null,
            jdLinkedAt: null,
            jdLinkedContext: null,
          };
        }
      }

      const [updated] = await tx
        .update(jobApplications)
        .set({
          ...(input.company !== undefined ? { company: input.company } : {}),
          ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.salaryRange !== undefined ? { salaryRange: input.salaryRange } : {}),
          ...(input.jobUrl !== undefined ? { jobUrl: input.jobUrl } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          branchId: nextBranchId,
          commitId: nextCommitId,
          ...jdPatch,
          version: existing.version + 1,
          updatedAt: now,
        })
        .where(
          and(
            eq(jobApplications.id, applicationId),
            eq(jobApplications.resumeId, resumeId),
            eq(jobApplications.version, input.expectedVersion)
          )
        )
        .returning();

      if (!updated) {
        throw new AppError(
          'Application was modified concurrently.',
          409,
          undefined,
          'STALE_APPLICATION_VERSION'
        );
      }

      return this.getHydratedDetailInExecutor(tx, resumeId, updated);
    });
  }

  async transitionApplication(
    userId: string,
    resumeId: string,
    applicationId: string,
    input: TransitionApplicationInput
  ): Promise<JobApplicationDetailDto> {
    assertValidUuid(applicationId, 'applicationId');
    await this.verifyOwnedResume(this.database, userId, resumeId);
    const now = new Date();
    const today = todayUtcDate();

    return this.database.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM job_applications WHERE id = ${applicationId} AND resume_id = ${resumeId} FOR UPDATE`
      );
      const [existing] = await tx
        .select()
        .from(jobApplications)
        .where(and(eq(jobApplications.id, applicationId), eq(jobApplications.resumeId, resumeId)))
        .limit(1);

      if (!existing) {
        throw new AppError(
          `Application not found with id: ${applicationId}`,
          404,
          undefined,
          'APPLICATION_NOT_FOUND'
        );
      }

      if (existing.version !== input.expectedVersion) {
        throw new AppError(
          'Application was modified concurrently. Refresh latest timeline before transitioning.',
          409,
          {
            expectedVersion: input.expectedVersion,
            actualVersion: existing.version,
            currentStatus: existing.status,
          },
          'STALE_APPLICATION_VERSION'
        );
      }

      const rawEvents = await tx
        .select()
        .from(applicationEvents)
        .where(
          and(
            eq(applicationEvents.applicationId, existing.id),
            eq(applicationEvents.resumeId, resumeId)
          )
        )
        .orderBy(asc(applicationEvents.sequenceNumber));

      const lastEvent = rawEvents[rawEvents.length - 1];
      const nextSequence = (lastEvent?.sequenceNumber ?? 0) + 1;
      const nextVersion = existing.version + 1;
      const isSubmitted = existing.submittedAt !== null;

      if (input.isCorrection) {
        if (!lastEvent || lastEvent.eventType !== 'stage_transition') {
          throw new AppError(
            'Stage corrections can only target the latest uncorrected stage transition event.',
            409,
            undefined,
            'CORRECTION_NOT_LATEST_EVENT'
          );
        }

        if (lastEvent.id !== input.correctsEventId) {
          throw new AppError(
            'Only the latest stage transition event on this application can be corrected.',
            409,
            { latestEventId: lastEvent.id, requestedEventId: input.correctsEventId },
            'CORRECTION_NOT_LATEST_EVENT'
          );
        }

        const alreadyCorrected = rawEvents.some(
          (ev) => ev.correctsEventId === input.correctsEventId
        );
        if (alreadyCorrected) {
          throw new AppError(
            'This transition event has already been corrected.',
            409,
            { correctsEventId: input.correctsEventId },
            'DUPLICATE_CORRECTION'
          );
        }

        if (input.branchId !== undefined || input.commitId !== undefined || input.jdAnalysisId !== undefined) {
          throw new AppError(
            'Submission provenance cannot be changed inside a stage correction.',
            409,
            undefined,
            'SUBMISSION_PROVENANCE_LOCKED'
          );
        }

        if (isSubmitted && input.toStatus === 'saved') {
          throw new AppError(
            'A submitted application cannot be reverted to saved. Delete and recreate the record if submitted by mistake.',
            422,
            undefined,
            'INVALID_STATUS_TRANSITION'
          );
        }
        if (!isSubmitted && input.toStatus !== 'saved' && input.toStatus !== 'withdrawn') {
          throw new AppError(
            'Unsubmitted opportunities may only correct between saved and withdrawn.',
            422,
            undefined,
            'INVALID_STATUS_TRANSITION'
          );
        }
        if (input.toStatus === existing.status) {
          throw new AppError(
            'Correction target status must differ from the current recorded status.',
            422,
            undefined,
            'INVALID_STATUS_TRANSITION'
          );
        }

        const [updated] = await tx
          .update(jobApplications)
          .set({
            status: input.toStatus,
            version: nextVersion,
            updatedAt: now,
          })
          .where(
            and(
              eq(jobApplications.id, existing.id),
              eq(jobApplications.resumeId, resumeId),
              eq(jobApplications.version, input.expectedVersion)
            )
          )
          .returning();

        await tx.insert(applicationEvents).values({
          resumeId,
          applicationId: existing.id,
          sequenceNumber: nextSequence,
          applicationVersion: nextVersion,
          eventType: 'stage_correction',
          fromStatus: existing.status,
          toStatus: input.toStatus,
          eventDate: input.eventDate ?? today,
          note: input.note,
          isCorrection: true,
          correctsEventId: input.correctsEventId!,
          createdAt: now,
        });

        return this.getHydratedDetailInExecutor(tx, resumeId, updated);
      }

      // Normal stage transition (non-correction)
      let updateFields: Partial<typeof jobApplications.$inferInsert> = {
        status: input.toStatus,
        version: nextVersion,
        updatedAt: now,
      };
      let eventDate = input.eventDate ?? today;

      if (!isSubmitted) {
        if (input.toStatus === 'applied') {
          // Submit opportunity: locks commit, branch name, applied date, and submittedAt
          const chosenCommitId =
            input.commitId !== undefined ? input.commitId : existing.commitId;
          const chosenBranchId =
            input.branchId !== undefined ? input.branchId : existing.branchId;

          const provenance = await this.resolveProvenanceSelection(
            tx,
            resumeId,
            chosenBranchId,
            chosenCommitId,
            { requireCommit: true }
          );

          const appliedDate = input.appliedDate ?? input.eventDate ?? today;
          eventDate = appliedDate;

          let jdUpdate: Partial<typeof jobApplications.$inferInsert> = {};
          if (input.jdAnalysisId === null) {
            jdUpdate = {
              jdAnalysisId: null,
              jdAlignmentScoreSnapshot: null,
              jdEvaluatedSnapshotHash: null,
              jdAnalysisAlgorithmVersion: null,
              jdAnalyzedAt: null,
              jdLinkedAt: null,
              jdLinkedContext: null,
            };
          } else if (input.jdAnalysisId !== undefined) {
            jdUpdate = await this.resolveCompatibleJdAnalysis(
              tx,
              resumeId,
              provenance.commitRow,
              provenance.commitSnapshotHash,
              input.jdAnalysisId,
              'submission',
              now
            );
          } else if (existing.jdAnalysisId) {
            jdUpdate = await this.resolveCompatibleJdAnalysis(
              tx,
              resumeId,
              provenance.commitRow,
              provenance.commitSnapshotHash,
              existing.jdAnalysisId,
              'submission',
              now
            );
          } else if (
            existing.jdEvaluatedSnapshotHash &&
            existing.jdEvaluatedSnapshotHash === provenance.commitSnapshotHash
          ) {
            jdUpdate = {
              jdLinkedAt: now,
              jdLinkedContext: 'submission',
            };
          } else if (existing.jdEvaluatedSnapshotHash) {
            jdUpdate = {
              jdAnalysisId: null,
              jdAlignmentScoreSnapshot: null,
              jdEvaluatedSnapshotHash: null,
              jdAnalysisAlgorithmVersion: null,
              jdAnalyzedAt: null,
              jdLinkedAt: null,
              jdLinkedContext: null,
            };
          }

          updateFields = {
            ...updateFields,
            branchId: provenance.branchId,
            submittedBranchName: provenance.branchName,
            commitId: provenance.commitRow!.id,
            appliedDate,
            submittedAt: now,
            ...jdUpdate,
          };
        } else if (input.toStatus === 'withdrawn' || input.toStatus === 'saved') {
          if (input.toStatus === existing.status) {
            throw new AppError(
              `Application is already in status "${input.toStatus}".`,
              422,
              undefined,
              'INVALID_STATUS_TRANSITION'
            );
          }
          if (input.appliedDate !== undefined) {
            throw new AppError(
              'appliedDate cannot be set on an unsubmitted opportunity.',
              422,
              undefined,
              'INVALID_STATUS_TRANSITION'
            );
          }
        } else {
          throw new AppError(
            `Cannot move an unsubmitted opportunity directly to "${input.toStatus}". Submit the application to "applied" with a committed resume snapshot first.`,
            422,
            undefined,
            'INVALID_STATUS_TRANSITION'
          );
        }
      } else {
        // Already submitted
        if (input.toStatus === 'saved') {
          throw new AppError(
            'A submitted application cannot revert to saved.',
            422,
            undefined,
            'INVALID_STATUS_TRANSITION'
          );
        }
        if (input.branchId !== undefined || input.commitId !== undefined || input.jdAnalysisId !== undefined) {
          throw new AppError(
            'Submitted branch, commit, and JD provenance cannot be changed inside a stage transition.',
            409,
            undefined,
            'SUBMISSION_PROVENANCE_LOCKED'
          );
        }
      }

      const [updated] = await tx
        .update(jobApplications)
        .set(updateFields)
        .where(
          and(
            eq(jobApplications.id, existing.id),
            eq(jobApplications.resumeId, resumeId),
            eq(jobApplications.version, input.expectedVersion)
          )
        )
        .returning();

      if (!updated) {
        throw new AppError(
          'Application was modified concurrently.',
          409,
          undefined,
          'STALE_APPLICATION_VERSION'
        );
      }

      await tx.insert(applicationEvents).values({
        resumeId,
        applicationId: existing.id,
        sequenceNumber: nextSequence,
        applicationVersion: nextVersion,
        eventType: 'stage_transition',
        fromStatus: existing.status,
        toStatus: input.toStatus,
        eventDate,
        note: input.note,
        isCorrection: false,
        correctsEventId: null,
        createdAt: now,
      });

      return this.getHydratedDetailInExecutor(tx, resumeId, updated);
    });
  }

  async deleteApplication(
    userId: string,
    resumeId: string,
    applicationId: string,
    expectedVersion: number
  ): Promise<void> {
    assertValidUuid(applicationId, 'applicationId');
    await this.verifyOwnedResume(this.database, userId, resumeId);
    const now = new Date();

    await this.database.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM job_applications WHERE id = ${applicationId} AND resume_id = ${resumeId} FOR UPDATE`
      );
      const [existing] = await tx
        .select()
        .from(jobApplications)
        .where(and(eq(jobApplications.id, applicationId), eq(jobApplications.resumeId, resumeId)))
        .limit(1);

      if (!existing) {
        throw new AppError(
          `Application not found with id: ${applicationId}`,
          404,
          undefined,
          'APPLICATION_NOT_FOUND'
        );
      }

      if (existing.version !== expectedVersion) {
        throw new AppError(
          'Application was modified concurrently. Refresh before deleting.',
          409,
          {
            expectedVersion,
            actualVersion: existing.version,
            currentStatus: existing.status,
          },
          'STALE_APPLICATION_VERSION'
        );
      }

      // Preserve idempotency tombstone before deleting application so old creation keys cannot recreate it
      await tx
        .update(applicationCreationIdempotency)
        .set({ applicationId: null, deletedAt: now })
        .where(
          and(
            eq(applicationCreationIdempotency.resumeId, resumeId),
            eq(applicationCreationIdempotency.applicationId, applicationId)
          )
        );

      await tx
        .delete(jobApplications)
        .where(
          and(
            eq(jobApplications.id, applicationId),
            eq(jobApplications.resumeId, resumeId),
            eq(jobApplications.version, expectedVersion)
          )
        );
    });
  }
}

export const applicationService = new ApplicationService();

import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../config/db';
import { branches, commits, jdAnalyses, JdAnalysisSelect, resumes } from '../db/schema';

type DbClient = typeof db;
import {
  CreateJdAnalysisRequest,
  JdScoreBreakdown,
  PersistedJdSuggestion,
  RequirementMatchBreakdown,
  StructuredJdRequirement,
} from '../schemas/jdAnalysis.schema';
import { ResumeData } from '../types/resume';
import { AppError } from '../middlewares/errorHandler';
import { FallbackReason, JdAlignmentService } from './jdAlignment.service';

export interface JdAnalysisSummaryDto {
  id: string;
  resumeId: string;
  targetType: 'commit' | 'draft';
  branchId: string | null;
  commitId: string | null;
  draftBaseCommitId: string | null;
  evaluatedSnapshotHash: string;
  evaluatedAt: string;
  algorithmVersion: string;
  providerName: string;
  modelId: string;
  fallbackReason: FallbackReason | null;
  company: string;
  jobTitle: string;
  alignmentScore: number | null;
  createdAt: string;
}

export interface JdAnalysisDetailDto extends JdAnalysisSummaryDto {
  rawText: string;
  evaluatedSnapshot: ResumeData | null;
  entityIdMap?: Record<string, string>;
  requirements: StructuredJdRequirement[];
  scoreBreakdown: JdScoreBreakdown;
  matchingBreakdown: RequirementMatchBreakdown[];
  suggestions: PersistedJdSuggestion[];
}

export class JdAnalysisService {
  constructor(
    private readonly database: DbClient = db,
    private readonly alignmentService: JdAlignmentService = new JdAlignmentService()
  ) {}

  private async verifyOwnedResume(userId: string, resumeId: string) {
    const [record] = await this.database
      .select()
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt)))
      .limit(1);

    if (!record) {
      throw new AppError(`Resume not found with id: ${resumeId}`, 404);
    }
    return record;
  }

  private mapRowToDetail(
    row: typeof jdAnalyses.$inferSelect,
    entityIdMap?: Record<string, string>
  ): JdAnalysisDetailDto {
    return {
      id: row.id,
      resumeId: row.resumeId,
      targetType: row.targetType as 'commit' | 'draft',
      branchId: row.branchId,
      commitId: row.commitId,
      draftBaseCommitId: row.draftBaseCommitId,
      evaluatedSnapshotHash: row.evaluatedSnapshotHash,
      evaluatedAt: row.evaluatedAt.toISOString(),
      algorithmVersion: row.algorithmVersion,
      providerName: row.providerName,
      modelId: row.modelId,
      fallbackReason: (row.fallbackReason as FallbackReason | null) ?? null,
      company: row.company,
      jobTitle: row.jobTitle,
      rawText: row.rawText,
      evaluatedSnapshot: row.evaluatedSnapshot ?? null,
      ...(entityIdMap && Object.keys(entityIdMap).length > 0 ? { entityIdMap } : {}),
      requirements: row.requirements as StructuredJdRequirement[],
      alignmentScore: row.alignmentScore ?? null,
      scoreBreakdown: row.scoreBreakdown as JdScoreBreakdown,
      matchingBreakdown: row.matchingBreakdown as RequirementMatchBreakdown[],
      suggestions: row.suggestions as PersistedJdSuggestion[],
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createAnalysis(
    userId: string,
    resumeId: string,
    input: CreateJdAnalysisRequest
  ): Promise<JdAnalysisDetailDto> {
    await this.verifyOwnedResume(userId, resumeId);

    // Optional same-resume branch validation
    if (input.branchId) {
      const [br] = await this.database
        .select()
        .from(branches)
        .where(and(eq(branches.id, input.branchId), eq(branches.resumeId, resumeId)))
        .limit(1);
      if (!br) {
        throw new AppError(
          `Branch "${input.branchId}" does not belong to resume "${resumeId}"`,
          404,
          undefined,
          'BRANCH_NOT_FOUND'
        );
      }
    }

    let snapshotToEvaluate: ResumeData;
    let commitId: string | null = null;
    let draftBaseCommitId: string | null = null;
    let persistedDraftSnapshot: ResumeData | null = null;

    if (input.targetType === 'commit') {
      const [commitRow] = await this.database
        .select()
        .from(commits)
        .where(and(eq(commits.id, input.commitId), eq(commits.resumeId, resumeId)))
        .limit(1);
      if (!commitRow) {
        throw new AppError(
          `Commit "${input.commitId}" not found on resume "${resumeId}"`,
          404,
          undefined,
          'COMMIT_NOT_FOUND'
        );
      }
      commitId = commitRow.id;
      snapshotToEvaluate = commitRow.snapshot as ResumeData;
    } else {
      if (input.draftBaseCommitId) {
        const [baseCommitRow] = await this.database
          .select()
          .from(commits)
          .where(and(eq(commits.id, input.draftBaseCommitId), eq(commits.resumeId, resumeId)))
          .limit(1);
        if (!baseCommitRow) {
          throw new AppError(
            `Draft base commit "${input.draftBaseCommitId}" not found on resume "${resumeId}"`,
            404,
            undefined,
            'INVALID_DRAFT_BASE'
          );
        }
        draftBaseCommitId = baseCommitRow.id;
      }
      snapshotToEvaluate = input.draftSnapshot as ResumeData;
      persistedDraftSnapshot = snapshotToEvaluate;
    }

    const evaluation = await this.alignmentService.evaluateAlignment({
      company: input.company,
      jobTitle: input.jobTitle,
      jdText: input.jdText,
      snapshot: snapshotToEvaluate,
    });

    const [inserted] = await this.database
      .insert(jdAnalyses)
      .values({
        resumeId,
        targetType: input.targetType,
        branchId: input.branchId ?? null,
        commitId,
        draftBaseCommitId,
        evaluatedSnapshot: persistedDraftSnapshot,
        evaluatedSnapshotHash: evaluation.evaluatedSnapshotHash,
        evaluatedAt: evaluation.evaluatedAt,
        algorithmVersion: evaluation.algorithmVersion,
        providerName: evaluation.providerName,
        modelId: evaluation.modelId,
        fallbackReason: evaluation.fallbackReason,
        company: input.company,
        jobTitle: input.jobTitle,
        rawText: input.jdText,
        requirements: evaluation.requirements,
        alignmentScore: evaluation.alignmentScore,
        scoreBreakdown: evaluation.scoreBreakdown,
        matchingBreakdown: evaluation.matchingBreakdown,
        suggestions: evaluation.suggestions,
      })
      .returning();

    return this.mapRowToDetail(
      inserted,
      input.targetType === 'draft' ? input.entityIdMap : undefined
    );
  }

  async listAnalyses(userId: string, resumeId: string): Promise<JdAnalysisSummaryDto[]> {
    await this.verifyOwnedResume(userId, resumeId);

    const rows = await this.database
      .select()
      .from(jdAnalyses)
      .innerJoin(resumes, eq(jdAnalyses.resumeId, resumes.id))
      .where(
        and(eq(resumes.id, resumeId), eq(resumes.userId, userId), isNull(resumes.deletedAt))
      )
      .orderBy(desc(jdAnalyses.createdAt))
      .limit(50);

    return rows.map((row: { jd_analyses: JdAnalysisSelect }) => {
      const r = row.jd_analyses;
      return {
      id: r.id,
      resumeId: r.resumeId,
      targetType: r.targetType as 'commit' | 'draft',
      branchId: r.branchId,
      commitId: r.commitId,
      draftBaseCommitId: r.draftBaseCommitId,
      evaluatedSnapshotHash: r.evaluatedSnapshotHash,
      evaluatedAt: r.evaluatedAt.toISOString(),
      algorithmVersion: r.algorithmVersion,
      providerName: r.providerName,
      modelId: r.modelId,
      fallbackReason: (r.fallbackReason as FallbackReason | null) ?? null,
      company: r.company,
      jobTitle: r.jobTitle,
        alignmentScore: r.alignmentScore ?? null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async getAnalysisById(
    userId: string,
    resumeId: string,
    analysisId: string
  ): Promise<JdAnalysisDetailDto> {
    const [row] = await this.database
      .select()
      .from(jdAnalyses)
      .innerJoin(resumes, eq(jdAnalyses.resumeId, resumes.id))
      .where(
        and(
          eq(jdAnalyses.id, analysisId),
          eq(jdAnalyses.resumeId, resumeId),
          eq(resumes.userId, userId),
          isNull(resumes.deletedAt)
        )
      )
      .limit(1);

    if (!row) {
      throw new AppError(`JD analysis not found with id: ${analysisId}`, 404);
    }

    return this.mapRowToDetail(row.jd_analyses);
  }

  async deleteAnalysis(userId: string, resumeId: string, analysisId: string): Promise<void> {
    await this.verifyOwnedResume(userId, resumeId);

    const deleted = await this.database
      .delete(jdAnalyses)
      .where(and(eq(jdAnalyses.id, analysisId), eq(jdAnalyses.resumeId, resumeId)))
      .returning({ id: jdAnalyses.id });

    if (deleted.length === 0) {
      throw new AppError(`JD analysis not found with id: ${analysisId}`, 404);
    }
  }
}

export const jdAnalysisService = new JdAnalysisService();

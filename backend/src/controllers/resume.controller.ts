import { Request, Response, NextFunction } from 'express';
import { ResumeService, resumeService } from '../services/resume.service';
import { documentExtractionService } from '../services/extraction/document.service';
import { resumeStructurer } from '../services/ai/resume.structurer';
import { ResumeIngestionService, resumeIngestionService } from '../services/resume-ingestion.service';
import { JdAnalysisService, jdAnalysisService } from '../services/jdAnalysis.service';
import { createJdAnalysisRequestSchema } from '../schemas/jdAnalysis.schema';
import {
  createResumeRequestSchema,
  idempotencyKeySchema,
  structureResumeRequestSchema,
  uuidParamSchema,
} from '../schemas/resume.schema';
import {
  createBranchRequestSchema,
  createCommitRequestSchema,
  diffCommitsQuerySchema,
  draftRecoveryCommitRequestSchema,
  draftRecoveryPreviewRequestSchema,
  getResumeQuerySchema,
  mergeExecuteRequestSchema,
  mergePreviewRequestSchema,
  restoreCommitRequestSchema,
} from '../schemas/versionControl.schema';
import { AppError } from '../middlewares/errorHandler';

/**
 * Retrieves the authenticated user ID attached by server-side authentication middleware.
 * Never trusts client-supplied headers such as `x-user-id`.
 */
function requireAuthenticatedUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError('Authentication required', 401);
  }
  return uuidParamSchema.parse(req.user.id);
}

export function createResumeController(
  resSvc: ResumeService = resumeService,
  ingestionSvc: ResumeIngestionService = resumeIngestionService,
  jdSvc: JdAnalysisService = jdAnalysisService
) {
  return {
    ingestResumeHandler: async (
      req: Request,
      _res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        requireAuthenticatedUserId(req);
        throw new AppError(
          'Legacy immediate-persistence /api/resumes/ingest has been retired. Use POST /api/resumes/import/preview followed by POST /api/resumes after explicit user review.',
          410,
          undefined,
          'LEGACY_ENDPOINT_RETIRED'
        );
      } catch (error) {
        next(error);
      }
    },

    previewImportHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        requireAuthenticatedUserId(req);

        if (!req.file) {
          throw new AppError(
            'No resume file provided. Please attach a file under field name "resume"',
            400
          );
        }

        const parsed = await ingestionSvc.parseResumeUpload(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );

        res.status(200).json({
          success: true,
          data: parsed,
        });
      } catch (error) {
        next(error);
      } finally {
        if (req.file) {
          req.file.buffer = Buffer.alloc(0);
        }
      }
    },

    structureResumeHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        requireAuthenticatedUserId(req);
        const validated = structureResumeRequestSchema.parse(req.body);
        const structuredData = await resumeStructurer.structureResumeText(validated.text);

        res.status(200).json({
          success: true,
          data: structuredData,
        });
      } catch (error) {
        next(error);
      }
    },

    uploadResumeHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        requireAuthenticatedUserId(req);
        if (!req.file) {
          throw new AppError('No resume file uploaded', 400);
        }

        const extracted = await documentExtractionService.extractDocumentText(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );

        res.status(200).json({
          success: true,
          data: extracted,
        });
      } catch (error) {
        next(error);
      } finally {
        if (req.file) {
          req.file.buffer = Buffer.alloc(0);
        }
      }
    },

    createResumeHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const validated = createResumeRequestSchema.parse(req.body);
        const rawIdempotencyHeader = req.header('Idempotency-Key');

        if (rawIdempotencyHeader !== undefined) {
          const parsedKey = idempotencyKeySchema.safeParse(rawIdempotencyHeader);
          if (!parsedKey.success) {
            throw new AppError(
              parsedKey.error.issues[0]?.message ?? 'Invalid Idempotency-Key header',
              400,
              parsedKey.error.issues,
              'INVALID_IDEMPOTENCY_KEY'
            );
          }

          const { graph, replayed } = await resSvc.createResumeIdempotent(
            userId,
            validated.title,
            validated.data,
            validated.initialCommitMessage,
            parsedKey.data
          );

          if (replayed) {
            res.setHeader('Idempotent-Replay', 'true');
          }
          res.status(replayed ? 200 : 201).json({
            success: true,
            data: graph,
            ...(replayed ? { replayed: true } : {}),
          });
          return;
        }

        const result = await resSvc.createResume(
          userId,
          validated.title,
          validated.data,
          validated.initialCommitMessage
        );

        res.status(201).json({
          success: true,
          data: result,
        });
      } catch (error) {
        next(error);
      }
    },

    getResumeByIdHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const query = getResumeQuerySchema.parse(req.query);
        const result = await resSvc.getResumeById(resumeId, userId, query.branchId);

        if (!result) {
          throw new AppError(`Resume not found with id: ${resumeId}`, 404);
        }

        res.status(200).json({
          success: true,
          data: result,
        });
      } catch (error) {
        next(error);
      }
    },

    getResumeHistoryHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const history = await resSvc.getResumeHistory(resumeId, userId);

        res.status(200).json({
          success: true,
          data: history,
        });
      } catch (error) {
        next(error);
      }
    },

    getCommitByIdHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const commitId = uuidParamSchema.parse(req.params.commitId);
        const commit = await resSvc.getCommitById(resumeId, commitId, userId);

        if (!commit) {
          throw new AppError(`Commit not found with id: ${commitId}`, 404, undefined, 'COMMIT_NOT_FOUND');
        }

        res.status(200).json({
          success: true,
          data: commit,
        });
      } catch (error) {
        next(error);
      }
    },

    createBranchHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const validated = createBranchRequestSchema.parse(req.body);
        const branch = await resSvc.createBranch(resumeId, userId, validated);

        res.status(201).json({
          success: true,
          data: branch,
        });
      } catch (error) {
        next(error);
      }
    },

    createCommitHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const branchId = uuidParamSchema.parse(req.params.branchId);
        const validated = createCommitRequestSchema.parse(req.body);
        const result = await resSvc.createCommit(resumeId, branchId, userId, validated);

        res.status(201).json({
          success: true,
          data: result,
        });
      } catch (error) {
        next(error);
      }
    },

    restoreCommitHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const branchId = uuidParamSchema.parse(req.params.branchId);
        const commitId = uuidParamSchema.parse(req.params.commitId);
        const validated = restoreCommitRequestSchema.parse(req.body);
        const result = await resSvc.restoreCommit(
          resumeId,
          branchId,
          commitId,
          userId,
          validated
        );

        res.status(201).json({
          success: true,
          data: result,
        });
      } catch (error) {
        next(error);
      }
    },

    diffCommitsHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const query = diffCommitsQuerySchema.parse(req.query);
        const diff = await resSvc.diffCommits(resumeId, query.from, query.to, userId);

        res.status(200).json({
          success: true,
          data: diff,
        });
      } catch (error) {
        next(error);
      }
    },

    previewMergeHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const validated = mergePreviewRequestSchema.parse(req.body);
        const preview = await resSvc.previewMerge(
          resumeId,
          userId,
          validated.sourceBranchId,
          validated.targetBranchId,
          validated.partialResolutions ?? []
        );

        res.status(200).json({
          success: true,
          data: preview,
        });
      } catch (error) {
        next(error);
      }
    },

    executeMergeHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const validated = mergeExecuteRequestSchema.parse(req.body);
        const result = await resSvc.executeMerge(resumeId, userId, validated);

        res.status(201).json({
          success: true,
          data: result,
        });
      } catch (error) {
        next(error);
      }
    },

    previewDraftRecoveryHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const branchId = uuidParamSchema.parse(req.params.branchId);
        const validated = draftRecoveryPreviewRequestSchema.parse(req.body);
        const preview = await resSvc.previewDraftRecovery(resumeId, branchId, userId, validated);

        res.status(200).json({
          success: true,
          data: preview,
        });
      } catch (error) {
        next(error);
      }
    },

    commitDraftRecoveryHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const branchId = uuidParamSchema.parse(req.params.branchId);
        const validated = draftRecoveryCommitRequestSchema.parse(req.body);
        const result = await resSvc.commitDraftRecovery(resumeId, branchId, userId, validated);

        res.status(201).json({
          success: true,
          data: result,
        });
      } catch (error) {
        next(error);
      }
    },

    listResumesHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const results = await resSvc.listResumes(userId);

        res.status(200).json({
          success: true,
          data: results,
        });
      } catch (error) {
        next(error);
      }
    },

    deleteResumeHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const deleted = await resSvc.softDeleteResume(resumeId, userId);

        if (!deleted) {
          throw new AppError(`Resume not found with id: ${resumeId}`, 404);
        }

        res.status(200).json({
          success: true,
          message: 'Resume successfully deleted',
        });
      } catch (error) {
        next(error);
      }
    },

    createJdAnalysisHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const validated = createJdAnalysisRequestSchema.parse(req.body);
        const created = await jdSvc.createAnalysis(userId, resumeId, validated);

        res.status(201).json({
          success: true,
          data: created,
        });
      } catch (error) {
        next(error);
      }
    },

    listJdAnalysesHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const list = await jdSvc.listAnalyses(userId, resumeId);

        res.status(200).json({
          success: true,
          data: list,
        });
      } catch (error) {
        next(error);
      }
    },

    getJdAnalysisByIdHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const analysisId = uuidParamSchema.parse(req.params.analysisId);
        const detail = await jdSvc.getAnalysisById(userId, resumeId, analysisId);

        res.status(200).json({
          success: true,
          data: detail,
        });
      } catch (error) {
        next(error);
      }
    },

    deleteJdAnalysisHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const analysisId = uuidParamSchema.parse(req.params.analysisId);
        await jdSvc.deleteAnalysis(userId, resumeId, analysisId);

        res.status(200).json({
          success: true,
          message: 'JD analysis deleted',
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

const defaultController = createResumeController();

export const ingestResumeHandler = defaultController.ingestResumeHandler;
export const previewImportHandler = defaultController.previewImportHandler;
export const structureResumeHandler = defaultController.structureResumeHandler;
export const uploadResumeHandler = defaultController.uploadResumeHandler;
export const createResumeHandler = defaultController.createResumeHandler;
export const getResumeByIdHandler = defaultController.getResumeByIdHandler;
export const listResumesHandler = defaultController.listResumesHandler;
export const deleteResumeHandler = defaultController.deleteResumeHandler;

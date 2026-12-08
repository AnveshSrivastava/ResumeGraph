import { Request, Response, NextFunction } from 'express';
import { AppError } from '../middlewares/errorHandler';
import { idempotencyKeySchema, uuidParamSchema } from '../schemas/resume.schema';
import {
  compatibleAnalysesQuerySchema,
  createApplicationRequestSchema,
  expectedVersionParamSchema,
  transitionApplicationRequestSchema,
  updateApplicationRequestSchema,
} from '../schemas/application.schema';
import { ApplicationService, applicationService } from '../services/application.service';

function requireAuthenticatedUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError('Authentication required', 401);
  }
  return uuidParamSchema.parse(req.user.id);
}

export function createApplicationController(appSvc: ApplicationService = applicationService) {
  return {
    listApplicationsHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const list = await appSvc.listApplications(userId, resumeId);
        res.status(200).json({ success: true, data: list });
      } catch (error) {
        next(error);
      }
    },

    listCompatibleAnalysesHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const query = compatibleAnalysesQuerySchema.parse(req.query);
        const list = await appSvc.listCompatibleAnalysesForCommit(
          userId,
          resumeId,
          query.commitId
        );
        res.status(200).json({ success: true, data: list });
      } catch (error) {
        next(error);
      }
    },

    createApplicationHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const validated = createApplicationRequestSchema.parse(req.body);
        const rawIdempotencyHeader = req.get('Idempotency-Key');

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

          const { application, replayed } = await appSvc.createApplicationIdempotent(
            userId,
            resumeId,
            validated,
            parsedKey.data
          );

          if (replayed) {
            res.setHeader('Idempotent-Replay', 'true');
          }
          res.status(replayed ? 200 : 201).json({
            success: true,
            data: application,
            ...(replayed ? { replayed: true } : {}),
          });
          return;
        }

        const created = await appSvc.createApplication(userId, resumeId, validated);
        res.status(201).json({ success: true, data: created });
      } catch (error) {
        next(error);
      }
    },

    getApplicationByIdHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const applicationId = uuidParamSchema.parse(req.params.applicationId);
        const detail = await appSvc.getApplicationById(userId, resumeId, applicationId);
        res.status(200).json({ success: true, data: detail });
      } catch (error) {
        next(error);
      }
    },

    updateApplicationHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const applicationId = uuidParamSchema.parse(req.params.applicationId);
        const validated = updateApplicationRequestSchema.parse(req.body);
        const updated = await appSvc.updateApplication(
          userId,
          resumeId,
          applicationId,
          validated
        );
        res.status(200).json({ success: true, data: updated });
      } catch (error) {
        next(error);
      }
    },

    transitionApplicationHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const applicationId = uuidParamSchema.parse(req.params.applicationId);
        const validated = transitionApplicationRequestSchema.parse(req.body);
        const updated = await appSvc.transitionApplication(
          userId,
          resumeId,
          applicationId,
          validated
        );
        res.status(200).json({ success: true, data: updated });
      } catch (error) {
        next(error);
      }
    },

    deleteApplicationHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const applicationId = uuidParamSchema.parse(req.params.applicationId);
        const rawExpectedVersion =
          req.query.expectedVersion !== undefined
            ? req.query.expectedVersion
            : (req.body as { expectedVersion?: unknown } | undefined)?.expectedVersion;
        const expectedVersion = expectedVersionParamSchema.parse(rawExpectedVersion);

        await appSvc.deleteApplication(userId, resumeId, applicationId, expectedVersion);
        res.status(200).json({ success: true, message: 'Application deleted' });
      } catch (error) {
        next(error);
      }
    },
  };
}

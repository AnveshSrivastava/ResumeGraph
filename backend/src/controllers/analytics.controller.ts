import { Request, Response, NextFunction } from 'express';
import { AppError } from '../middlewares/errorHandler';
import { uuidParamSchema } from '../schemas/resume.schema';
import { AnalyticsService, analyticsService } from '../services/analytics.service';

function requireAuthenticatedUserId(req: Request): string {
  if (!req.user?.id) {
    throw new AppError('Authentication required', 401);
  }
  return uuidParamSchema.parse(req.user.id);
}

export function createAnalyticsController(analyticsSvc: AnalyticsService = analyticsService) {
  return {
    getResumeAnalyticsHandler: async (
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> => {
      try {
        const userId = requireAuthenticatedUserId(req);
        const resumeId = uuidParamSchema.parse(req.params.id);
        const report = await analyticsSvc.getResumeAnalytics(userId, resumeId);
        res.status(200).json({ success: true, data: report });
      } catch (error) {
        next(error);
      }
    },
  };
}

import { Router } from 'express';
import { createResumeController } from '../controllers/resume.controller';
import { createApplicationController } from '../controllers/application.controller';
import { createAnalyticsController } from '../controllers/analytics.controller';
import { uploadResumeMiddleware } from '../middlewares/upload.middleware';
import { createRequireAuth } from '../middlewares/auth.middleware';
import { createRequireCsrfAndOrigin } from '../middlewares/csrf.middleware';
import { Env, env } from '../config/env';
import { SessionService, sessionService } from '../services/auth/session.service';
import { ResumeService, resumeService } from '../services/resume.service';
import { ResumeIngestionService, resumeIngestionService } from '../services/resume-ingestion.service';
import { JdAnalysisService, jdAnalysisService } from '../services/jdAnalysis.service';
import { ApplicationService, applicationService } from '../services/application.service';
import { AnalyticsService, analyticsService } from '../services/analytics.service';
import { createAiRateLimiter } from '../middlewares/rateLimit.middleware';

export interface ResumeRouterDeps {
  sessionService?: SessionService;
  resumeService?: ResumeService;
  resumeIngestionService?: ResumeIngestionService;
  jdAnalysisService?: JdAnalysisService;
  applicationService?: ApplicationService;
  analyticsService?: AnalyticsService;
  aiRateLimitWindowMs?: number;
  aiRateLimitMax?: number;
}

export function createResumeRouter(
  envConfig: Env = env,
  deps: ResumeRouterDeps = {}
): Router {
  const resumeRouter = Router();
  const sessions = deps.sessionService ?? sessionService;
  const controller = createResumeController(
    deps.resumeService ?? resumeService,
    deps.resumeIngestionService ?? resumeIngestionService,
    deps.jdAnalysisService ?? jdAnalysisService
  );
  const appController = createApplicationController(deps.applicationService ?? applicationService);
  const analyticsController = createAnalyticsController(deps.analyticsService ?? analyticsService);
  const aiRateLimiter = createAiRateLimiter({
    windowMs: deps.aiRateLimitWindowMs ?? envConfig.AI_RATE_LIMIT_WINDOW_MS,
    max: deps.aiRateLimitMax ?? envConfig.AI_RATE_LIMIT_MAX,
  });
  const requireAuth = createRequireAuth(envConfig, sessions);
  const requireCsrfAndOrigin = createRequireCsrfAndOrigin(envConfig, sessions);

  // Enforce session authentication and CSRF/Origin protection BEFORE Multer buffering or handlers
  resumeRouter.use('/resumes', requireAuth, requireCsrfAndOrigin);

  // Legacy immediate-persistence ingestion retired permanently (returns 410 LEGACY_ENDPOINT_RETIRED)
  resumeRouter.post('/resumes/ingest', controller.ingestResumeHandler);

  // Ephemeral Extraction + AI Structuring Review Preview (Auth -> CSRF -> AI RateLimit -> Multer -> Parse)
  resumeRouter.post(
    '/resumes/import/preview',
    aiRateLimiter,
    uploadResumeMiddleware,
    controller.previewImportHandler
  );

  // Upload & extract raw text from PDF / DOCX
  resumeRouter.post('/resumes/upload', uploadResumeMiddleware, controller.uploadResumeHandler);

  // AI Structuring from raw text
  resumeRouter.post('/resumes/structure', aiRateLimiter, controller.structureResumeHandler);

  // CRUD operations
  resumeRouter.post('/resumes', controller.createResumeHandler);
  resumeRouter.get('/resumes', controller.listResumesHandler);
  resumeRouter.get('/resumes/:id/history', controller.getResumeHistoryHandler);
  resumeRouter.get('/resumes/:id/diff', controller.diffCommitsHandler);
  resumeRouter.get('/resumes/:id/commits/:commitId', controller.getCommitByIdHandler);
  resumeRouter.post('/resumes/:id/branches', controller.createBranchHandler);
  resumeRouter.post('/resumes/:id/branches/:branchId/commits', controller.createCommitHandler);
  resumeRouter.post(
    '/resumes/:id/branches/:branchId/restore/:commitId',
    controller.restoreCommitHandler
  );
  resumeRouter.post(
    '/resumes/:id/branches/:branchId/draft-recovery/preview',
    controller.previewDraftRecoveryHandler
  );
  resumeRouter.post(
    '/resumes/:id/branches/:branchId/draft-recovery/commit',
    controller.commitDraftRecoveryHandler
  );
  resumeRouter.post('/resumes/:id/merge/preview', controller.previewMergeHandler);
  resumeRouter.post('/resumes/:id/merge', controller.executeMergeHandler);
  resumeRouter.get('/resumes/:id/jd-analyses', controller.listJdAnalysesHandler);
  resumeRouter.post('/resumes/:id/jd-analyses', aiRateLimiter, controller.createJdAnalysisHandler);
  resumeRouter.get('/resumes/:id/jd-analyses/:analysisId', controller.getJdAnalysisByIdHandler);
  resumeRouter.delete('/resumes/:id/jd-analyses/:analysisId', controller.deleteJdAnalysisHandler);

  // Phase 8: Application Pipeline Ledger
  resumeRouter.get(
    '/resumes/:id/applications/compatible-analyses',
    appController.listCompatibleAnalysesHandler
  );
  resumeRouter.get('/resumes/:id/applications', appController.listApplicationsHandler);
  resumeRouter.post('/resumes/:id/applications', appController.createApplicationHandler);
  resumeRouter.get(
    '/resumes/:id/applications/:applicationId',
    appController.getApplicationByIdHandler
  );
  resumeRouter.patch(
    '/resumes/:id/applications/:applicationId',
    appController.updateApplicationHandler
  );
  resumeRouter.post(
    '/resumes/:id/applications/:applicationId/transitions',
    appController.transitionApplicationHandler
  );
  resumeRouter.delete(
    '/resumes/:id/applications/:applicationId',
    appController.deleteApplicationHandler
  );

  // Phase 9: Read-only Empirical Resume & Application Analytics
  resumeRouter.get('/resumes/:id/analytics', analyticsController.getResumeAnalyticsHandler);

  resumeRouter.get('/resumes/:id', controller.getResumeByIdHandler);
  resumeRouter.delete('/resumes/:id', controller.deleteResumeHandler);

  return resumeRouter;
}

export const resumeRouter = createResumeRouter();

import { Router } from 'express';
import { Env, env } from '../config/env';
import { createHealthRouter } from './health.router';
import { createAuthRouter, AuthRouterDeps } from './auth.router';
import { createResumeRouter, ResumeRouterDeps } from './resume.router';

export type ApiRouterDeps = AuthRouterDeps & ResumeRouterDeps;

export function createApiRouter(envConfig: Env = env, deps: ApiRouterDeps = {}): Router {
  const router = Router();

  router.use(createHealthRouter(envConfig));
  router.all('/gemini/*', (_req, res) => {
    res.status(410).json({
      success: false,
      error: {
        code: 'LEGACY_ENDPOINT_RETIRED',
        message:
          'Unauthenticated /api/gemini/* endpoints have been retired. Use authenticated /api/resumes/:id/jd-analyses on the ResumeFlow backend.',
      },
    });
  });
  router.use(createAuthRouter(envConfig, deps));
  router.use(createResumeRouter(envConfig, deps));

  return router;
}

export const apiRouter = createApiRouter();

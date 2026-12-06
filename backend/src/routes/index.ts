import { Router } from 'express';
import { Env, env } from '../config/env';
import { healthRouter } from './health.router';
import { createAuthRouter, AuthRouterDeps } from './auth.router';
import { createResumeRouter, ResumeRouterDeps } from './resume.router';

export type ApiRouterDeps = AuthRouterDeps & ResumeRouterDeps;

export function createApiRouter(envConfig: Env = env, deps: ApiRouterDeps = {}): Router {
  const router = Router();

  router.use(healthRouter);
  router.use(createAuthRouter(envConfig, deps));
  router.use(createResumeRouter(envConfig, deps));

  return router;
}

export const apiRouter = createApiRouter();

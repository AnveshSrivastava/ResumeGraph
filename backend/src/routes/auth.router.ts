import { Router } from 'express';
import { Env, env } from '../config/env';
import { createAuthController } from '../controllers/auth.controller';
import { createRequireAuth } from '../middlewares/auth.middleware';
import {
  createRequireBrowserOrigin,
  createRequireCsrfAndOrigin,
} from '../middlewares/csrf.middleware';
import { AuthRateLimitOptions, createAuthRateLimiters } from '../middlewares/rateLimit.middleware';
import { AuthService, authService } from '../services/auth/auth.service';
import { SessionService, sessionService } from '../services/auth/session.service';

export interface AuthRouterDeps {
  authService?: AuthService;
  sessionService?: SessionService;
  rateLimitOptions?: AuthRateLimitOptions;
}

export function createAuthRouter(envConfig: Env = env, deps: AuthRouterDeps = {}): Router {
  const authRouter = Router();
  const authSvc = deps.authService ?? authService;
  const sessionSvc = deps.sessionService ?? sessionService;

  const controller = createAuthController(envConfig, authSvc, sessionSvc);
  const requireAuth = createRequireAuth(envConfig, sessionSvc);
  const requireBrowserOrigin = createRequireBrowserOrigin(envConfig);
  const requireCsrfAndOrigin = createRequireCsrfAndOrigin(envConfig, sessionSvc);
  const { loginRateLimiter, registerRateLimiter } = createAuthRateLimiters(deps.rateLimitOptions);

  authRouter.post(
    '/auth/register',
    registerRateLimiter,
    requireBrowserOrigin,
    controller.registerHandler
  );
  authRouter.post('/auth/login', loginRateLimiter, requireBrowserOrigin, controller.loginHandler);
  authRouter.get('/auth/me', requireAuth, controller.meHandler);
  authRouter.post('/auth/logout', requireAuth, requireCsrfAndOrigin, controller.logoutHandler);
  authRouter.post(
    '/auth/logout-all',
    requireAuth,
    requireCsrfAndOrigin,
    controller.logoutAllHandler
  );

  return authRouter;
}

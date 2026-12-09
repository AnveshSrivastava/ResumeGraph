import { Request, Response, NextFunction, RequestHandler } from 'express';
import { Env, env } from '../config/env';
import { SessionService, sessionService } from '../services/auth/session.service';
import { AppError } from './errorHandler';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Validates Origin/Referer against the explicit CORS_ORIGINS allowlist whenever either
 * header is present on an unsafe request. Independent of CORS response header handling.
 */
export function assertAllowedBrowserOrigin(req: Request, envConfig: Env): void {
  const originHeader = req.get('origin');
  if (originHeader !== undefined) {
    if (originHeader === 'null' || !envConfig.CORS_ORIGINS.includes(originHeader)) {
      throw new AppError('Request origin is not allowed', 403, undefined, 'ORIGIN_FORBIDDEN');
    }
    return;
  }

  const refererHeader = req.get('referer');
  if (refererHeader !== undefined) {
    let refererOrigin: string;
    try {
      refererOrigin = new URL(refererHeader).origin;
    } catch {
      throw new AppError('Invalid request referer', 403, undefined, 'ORIGIN_FORBIDDEN');
    }

    if (!envConfig.CORS_ORIGINS.includes(refererOrigin)) {
      throw new AppError('Request referer origin is not allowed', 403, undefined, 'ORIGIN_FORBIDDEN');
    }
  }
}

/**
 * Enforces explicit Origin/Referer validation on public browser-originated unsafe requests
 * such as registration and login where a session does not yet exist.
 */
export function createRequireBrowserOrigin(envConfig: Env = env): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (SAFE_METHODS.has(req.method.toUpperCase())) {
        next();
        return;
      }

      assertAllowedBrowserOrigin(req, envConfig);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Enforces Origin/Referer allowlisting when present AND mandatory session-bound CSRF token
 * validation on every authenticated unsafe request (even when Origin/Referer is absent).
 */
export function createRequireCsrfAndOrigin(
  envConfig: Env = env,
  sessions: SessionService = sessionService
): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (SAFE_METHODS.has(req.method.toUpperCase())) {
        next();
        return;
      }

      assertAllowedBrowserOrigin(req, envConfig);

      if (!req.session?.csrfToken) {
        throw new AppError('Authentication required', 401, undefined, 'UNAUTHORIZED');
      }

      const suppliedCsrfToken = req.get(envConfig.CSRF_HEADER_NAME);
      if (!sessions.verifyCsrfToken(req.session.csrfToken, suppliedCsrfToken)) {
        throw new AppError('Invalid or missing CSRF token', 403, undefined, 'CSRF_INVALID');
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

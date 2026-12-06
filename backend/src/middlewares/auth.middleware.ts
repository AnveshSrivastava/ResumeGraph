import { Request, Response, NextFunction, RequestHandler } from 'express';
import { Env, env } from '../config/env';
import { SessionService, sessionService } from '../services/auth/session.service';
import { AppError } from './errorHandler';
import { clearSessionCookie, setSessionCookie } from './cookie';

/**
 * Authenticates requests strictly from the server-issued HttpOnly session cookie validated
 * against PostgreSQL. Never trusts `x-user-id` or other client-supplied identity headers.
 */
export function createRequireAuth(
  envConfig: Env = env,
  sessions: SessionService = sessionService
): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Explicitly clear any pre-existing identity fields before session verification
      req.user = undefined;
      req.session = undefined;

      const rawToken = req.cookies?.[envConfig.COOKIE_NAME];
      if (!rawToken || typeof rawToken !== 'string') {
        throw new AppError('Authentication required', 401, undefined, 'UNAUTHORIZED');
      }

      const validated = await sessions.validateSession(rawToken);
      if (!validated) {
        clearSessionCookie(res, envConfig);
        throw new AppError('Authentication required', 401, undefined, 'UNAUTHORIZED');
      }

      req.user = validated.user;
      req.session = validated.session;

      if (validated.slid) {
        setSessionCookie(res, envConfig, rawToken, validated.session.expiresAt);
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

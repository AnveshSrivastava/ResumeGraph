import { Request, Response, NextFunction } from 'express';
import { Env, env } from '../config/env';
import { AuthService, authService } from '../services/auth/auth.service';
import { SessionService, sessionService } from '../services/auth/session.service';
import { clearSessionCookie, setSessionCookie } from '../middlewares/cookie';
import { AppError } from '../middlewares/errorHandler';

export function createAuthController(
  envConfig: Env = env,
  authSvc: AuthService = authService,
  sessionSvc: SessionService = sessionService
) {
  return {
    registerHandler: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await authSvc.register(req.body);
        setSessionCookie(res, envConfig, result.sessionToken, result.expiresAt);

        res.status(201).json({
          success: true,
          data: {
            user: {
              id: result.user.id,
              email: result.user.email,
              fullName: result.user.fullName,
              createdAt: result.user.createdAt,
            },
            csrfToken: result.csrfToken,
            expiresAt: result.expiresAt,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    loginHandler: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const rawPreviousToken = req.cookies?.[envConfig.COOKIE_NAME];
        const previousToken = typeof rawPreviousToken === 'string' ? rawPreviousToken : undefined;

        const result = await authSvc.login(req.body, previousToken);
        setSessionCookie(res, envConfig, result.sessionToken, result.expiresAt);

        res.status(200).json({
          success: true,
          data: {
            user: {
              id: result.user.id,
              email: result.user.email,
              fullName: result.user.fullName,
              createdAt: result.user.createdAt,
            },
            csrfToken: result.csrfToken,
            expiresAt: result.expiresAt,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    meHandler: (req: Request, res: Response, next: NextFunction): void => {
      try {
        if (!req.user || !req.session) {
          throw new AppError('Authentication required', 401, undefined, 'UNAUTHORIZED');
        }

        res.status(200).json({
          success: true,
          data: {
            user: req.user,
            csrfToken: req.session.csrfToken,
            expiresAt: req.session.expiresAt,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    logoutHandler: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const rawToken = req.cookies?.[envConfig.COOKIE_NAME];
        if (typeof rawToken === 'string') {
          await sessionSvc.revokeSession(rawToken);
        }
        clearSessionCookie(res, envConfig);

        res.status(200).json({
          success: true,
          message: 'Logged out successfully',
        });
      } catch (error) {
        next(error);
      }
    },

    logoutAllHandler: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.user) {
          throw new AppError('Authentication required', 401, undefined, 'UNAUTHORIZED');
        }

        const revokedCount = await sessionSvc.revokeAllUserSessions(req.user.id);
        clearSessionCookie(res, envConfig);

        res.status(200).json({
          success: true,
          message: 'All sessions revoked',
          data: {
            revokedCount,
          },
        });
      } catch (error) {
        next(error);
      }
    },
  };
}

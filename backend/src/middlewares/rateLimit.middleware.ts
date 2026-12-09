import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from './errorHandler';

export interface AuthRateLimitOptions {
  windowMs?: number;
  loginMax?: number;
  registerMax?: number;
}

export interface AuthRateLimiters {
  loginRateLimiter: RequestHandler;
  registerRateLimiter: RequestHandler;
}

/**
 * Creates isolated in-memory rate limiters keyed strictly on Express-resolved `req.ip`
 * (governed by `trust proxy` policy so spoofed forwarded headers cannot bypass limits).
 */
export function createAuthRateLimiters(options: AuthRateLimitOptions = {}): AuthRateLimiters {
  const windowMs = options.windowMs ?? 15 * 60 * 1000;
  const loginMax = options.loginMax ?? 10;
  const registerMax = options.registerMax ?? 10;

  const createLimiter = (max: number, message: string): RequestHandler =>
    rateLimit({
      windowMs,
      limit: max,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req: Request) => ipKeyGenerator(req.ip || 'unknown'),
      // Express trust proxy defaults to false; ignore spoofed X-Forwarded-For / Forwarded headers safely
      validate: {
        xForwardedForHeader: false,
        forwardedHeader: false,
      },
      handler: (_req: Request, _res: Response, next: NextFunction) => {
        next(new AppError(message, 429, undefined, 'RATE_LIMIT_EXCEEDED'));
      },
    });

  return {
    loginRateLimiter: createLimiter(loginMax, 'Too many login attempts, please try again later'),
    registerRateLimiter: createLimiter(
      registerMax,
      'Too many registration attempts, please try again later'
    ),
  };
}

export interface AiRateLimitOptions {
  windowMs?: number;
  max?: number;
}

/**
 * Per-user (fallback IP) rate limiter guarding AI-backed JD alignment endpoints.
 */
export function createAiRateLimiter(options: AiRateLimitOptions = {}): RequestHandler {
  const windowMs = options.windowMs ?? 10 * 60 * 1000;
  const max = options.max ?? 15;

  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req: Request) =>
      req.user?.id ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip || 'unknown')}`,
    validate: {
      xForwardedForHeader: false,
      forwardedHeader: false,
    },
    handler: (_req: Request, _res: Response, next: NextFunction) => {
      next(
        new AppError(
          'Too many JD alignment requests, please try again shortly.',
          429,
          undefined,
          'RATE_LIMIT_EXCEEDED'
        )
      );
    },
  });
}

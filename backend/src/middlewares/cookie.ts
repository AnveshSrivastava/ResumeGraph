import { CookieOptions, Response } from 'express';
import { Env } from '../config/env';

export function buildClearCookieOptions(envConfig: Env): CookieOptions {
  return {
    httpOnly: true,
    sameSite: envConfig.COOKIE_SAME_SITE,
    secure: envConfig.COOKIE_SECURE,
    path: '/',
    ...(envConfig.COOKIE_DOMAIN ? { domain: envConfig.COOKIE_DOMAIN } : {}),
  };
}

export function buildSessionCookieOptions(envConfig: Env, expiresAt: Date): CookieOptions {
  return {
    ...buildClearCookieOptions(envConfig),
    expires: expiresAt,
  };
}

export function setSessionCookie(
  res: Response,
  envConfig: Env,
  rawToken: string,
  expiresAt: Date
): void {
  res.cookie(envConfig.COOKIE_NAME, rawToken, buildSessionCookieOptions(envConfig, expiresAt));
}

export function clearSessionCookie(res: Response, envConfig: Env): void {
  res.clearCookie(envConfig.COOKIE_NAME, buildClearCookieOptions(envConfig));
}

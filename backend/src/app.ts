import fs from 'node:fs';
import path from 'node:path';
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env, Env } from './config/env';
import { createApiRouter, ApiRouterDeps } from './routes/index';
import { createHealthRouter } from './routes/health.router';
import { notFoundHandler } from './middlewares/notFoundHandler';
import { errorHandler } from './middlewares/errorHandler';

export interface AppBuildOptions extends ApiRouterDeps {
  frontendDistDir?: string;
  serveFrontendDist?: boolean;
}

export function resolveFrontendDistDir(envConfig: Env, explicitDir?: string): string {
  if (explicitDir) {
    return path.resolve(explicitDir);
  }
  if (envConfig.FRONTEND_DIST_DIR) {
    return path.resolve(envConfig.FRONTEND_DIST_DIR);
  }
  return path.resolve(__dirname, '../../dist');
}

/**
 * Builds a strict Content-Security-Policy compatible with Vite static bundles,
 * Google Fonts, HTML5 Canvas animations, print styles, and client-side file downloads,
 * with zero 'unsafe-eval', zero wildcard scripts, and no unnecessary external connections.
 * `'unsafe-inline'` in `style-src` supports React inline style props (progress bar widths) and print styling.
 */
export function buildContentSecurityPolicy(envConfig: Env): string {
  const connectSources =
    envConfig.NODE_ENV === 'production'
      ? ["'self'"]
      : ["'self'", ...envConfig.CORS_ORIGINS];

  return [
    "default-src 'self'",
    "script-src 'self'",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    `connect-src ${connectSources.join(' ')}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

export function createApp(envConfig: Env = env, deps: AppBuildOptions = {}): Express {
  const app = express();
  const cspHeader = buildContentSecurityPolicy(envConfig);

  // Disable framework fingerprint and configure explicit trusted proxies (defaults to false)
  app.disable('x-powered-by');
  app.set('trust proxy', envConfig.TRUST_PROXY_VALUE);

  // Apply security headers and CSP uniformly to both API responses and frontend HTML/static assets
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', cspHeader);
    if (envConfig.NODE_ENV === 'production' && req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // CORS allowlisting with credentials (never wildcard '*'; unlisted origins receive no CORS headers)
  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        if (!requestOrigin) {
          callback(null, false);
          return;
        }
        callback(null, envConfig.CORS_ORIGINS.includes(requestOrigin));
      },
      credentials: true,
    })
  );

  // Cookie and body parsers
  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Infrastructure health check and /api REST endpoints
  app.use(createHealthRouter(envConfig));
  app.use('/api', createApiRouter(envConfig, deps));

  // Any unknown /api/* route MUST return JSON 404 rather than falling through to SPA HTML
  app.use('/api', notFoundHandler);

  // Single-server production topology: serve built Vite frontend dist/ assets when enabled
  const shouldServeFrontend = deps.serveFrontendDist ?? envConfig.SERVE_FRONTEND_DIST;
  if (shouldServeFrontend) {
    const distDir = resolveFrontendDistDir(envConfig, deps.frontendDistDir);
    const indexHtmlPath = path.join(distDir, 'index.html');

    if (fs.existsSync(indexHtmlPath)) {
      app.use(
        express.static(distDir, {
          index: false,
          etag: true,
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else {
              res.setHeader('Cache-Control', 'no-store');
            }
          },
        })
      );

      // SPA fallback strictly for browser document GET/HEAD requests that do not target missing asset files
      app.get('*', (req: Request, res: Response, next: NextFunction) => {
        if (req.path === '/health' || req.path.startsWith('/api/') || req.path === '/api') {
          next();
          return;
        }
        if (req.path.startsWith('/assets/') || path.extname(req.path) !== '') {
          next();
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(indexHtmlPath);
      });
    } else if (envConfig.NODE_ENV === 'production') {
      console.warn(`⚠️ Built frontend index.html not found at ${indexHtmlPath}. Run root "npm run build" before starting production server.`);
    }
  }

  // 404 handler
  app.use(notFoundHandler);

  // Global error handler
  app.use(errorHandler);

  return app;
}

import express, { Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env, Env } from './config/env';
import { createApiRouter, ApiRouterDeps } from './routes/index';
import { healthRouter } from './routes/health.router';
import { notFoundHandler } from './middlewares/notFoundHandler';
import { errorHandler } from './middlewares/errorHandler';

export function createApp(envConfig: Env = env, deps: ApiRouterDeps = {}): Express {
  const app = express();

  // Disable framework fingerprint and configure explicit trusted proxies (defaults to false)
  app.disable('x-powered-by');
  app.set('trust proxy', envConfig.TRUST_PROXY_VALUE);

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // CORS allowlisting with credentials (never wildcard '*'; unlisted origins simply receive no CORS headers)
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

  // API Routes
  app.use('/api', createApiRouter(envConfig, deps));
  app.use(healthRouter); // Expose /health directly at root level for infrastructure checks

  // 404 handler
  app.use(notFoundHandler);

  // Global error handler
  app.use(errorHandler);

  return app;
}

import { Request, Response, NextFunction } from 'express';
import { checkDatabaseConnection } from '../config/db';
import { env, Env } from '../config/env';

export function createHealthHandler(envConfig: Env = env) {
  return async function getHealth(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const dbStatus = await checkDatabaseConnection();
      const exposeDbError = envConfig.NODE_ENV !== 'production';

      res.status(200).json({
        status: 'ok',
        service: 'resumegraph-backend',
        environment: envConfig.NODE_ENV,
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        database: {
          connected: dbStatus.connected,
          ...(exposeDbError && dbStatus.error ? { error: dbStatus.error } : {}),
        },
      });
    } catch (error) {
      next(error);
    }
  };
}

export const getHealth = createHealthHandler();

import { Router } from 'express';
import { Env, env } from '../config/env';
import { createHealthHandler } from '../controllers/health.controller';

export function createHealthRouter(envConfig: Env = env): Router {
  const router = Router();
  router.get('/health', createHealthHandler(envConfig));
  return router;
}

const healthRouter = createHealthRouter();

export { healthRouter };

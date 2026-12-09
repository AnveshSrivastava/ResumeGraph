import fs from 'node:fs';
import path from 'node:path';
import { createApp, resolveFrontendDistDir } from './app';
import { env } from './config/env';
import { pool, checkDatabaseConnection } from './config/db';

const app = createApp();

const server = app.listen(env.PORT, async () => {
  console.log(`🚀 ResumeGraph Server running on http://localhost:${env.PORT}`);
  console.log(`📡 Environment: ${env.NODE_ENV}`);
  if (env.SERVE_FRONTEND_DIST) {
    const distDir = resolveFrontendDistDir(env);
    const hasIndex = fs.existsSync(path.join(distDir, 'index.html'));
    console.log(
      hasIndex
        ? `🖥️ Serving built frontend assets from ${distDir}`
        : `⚠️ Frontend dist missing at ${distDir} — API-only until built`
    );
  }

  const dbStatus = await checkDatabaseConnection();
  if (dbStatus.connected) {
    console.log('✅ PostgreSQL connected successfully');
  } else {
    console.warn(`⚠️ PostgreSQL connection not ready: ${dbStatus.error}`);
  }
});

// Graceful shutdown handling
const handleShutdown = async (signal: string) => {
  console.log(`\n🛑 Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    console.log('🔒 HTTP server closed');
    try {
      await pool.end();
      console.log('🔒 Database pool drained');
    } catch (err) {
      console.error('Error draining database pool:', err);
    }
    process.exit(0);
  });

  // Force close after 10s if graceful shutdown hangs
  setTimeout(() => {
    console.error('❌ Forced shutdown due to timeout');
    process.exit(1);
  }, 10000).unref();
};

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));

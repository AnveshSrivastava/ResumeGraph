import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// Legacy unauthenticated Gemini endpoints permanently retired (use authenticated /api/resumes/:id/jd-analyses)
app.all('/api/gemini/*', (_req, res) => {
  res.status(410).json({
    success: false,
    error: {
      code: 'LEGACY_ENDPOINT_RETIRED',
      message:
        'Unauthenticated /api/gemini/* endpoints have been retired. Use authenticated /api/resumes/:id/jd-analyses on the ResumeFlow backend.',
    },
  });
});

// Setup Vite middleware or static serving
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ResumeFlow Server running on http://localhost:${PORT}`);
  });
}

startServer();

import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createApp } from './app';
import { parseEnv } from './config/env';
import * as dbModule from './config/db';
import { sessionService } from './services/auth/session.service';

describe('Application Foundation & Security Safeguard Tests', () => {
  const app = createApp();

  it('GET /health should return 200 OK with system status', async () => {
    vi.spyOn(dbModule, 'checkDatabaseConnection').mockResolvedValueOnce({
      connected: true,
    });

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'resumegraph-backend',
      database: {
        connected: true,
      },
    });
    expect(response.body.timestamp).toBeDefined();
    expect(response.body.uptime).toBeTypeOf('number');
  });

  it('GET /api/health should also return 200 OK under /api prefix', async () => {
    vi.spyOn(dbModule, 'checkDatabaseConnection').mockResolvedValueOnce({
      connected: false,
      error: 'Mock DB offline',
    });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.database.connected).toBe(false);
    expect(response.body.database.error).toBe('Mock DB offline');
  });

  it('GET /unknown-route should return 404 NOT_FOUND', async () => {
    const response = await request(app).get('/unknown-route');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /unknown-route',
      },
    });
  });

  it('disables X-Powered-By and sets baseline security headers', async () => {
    vi.spyOn(dbModule, 'checkDatabaseConnection').mockResolvedValueOnce({ connected: true });

    const response = await request(app).get('/health');

    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });

  it('allows configured CORS origins with credentials and does not reject or emit wildcard for unlisted origins', async () => {
    vi.spyOn(dbModule, 'checkDatabaseConnection').mockResolvedValue({ connected: true });

    const allowedRes = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173');

    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowedRes.headers['access-control-allow-credentials']).toBe('true');

    // Unlisted origin is not granted CORS headers, yet request itself is NOT blocked/errored by CORS
    const unlistedRes = await request(app)
      .get('/health')
      .set('Origin', 'https://untrusted.example.com');

    expect(unlistedRes.status).toBe(200);
    expect(unlistedRes.headers['access-control-allow-origin']).toBeUndefined();
    expect(unlistedRes.headers['access-control-allow-origin']).not.toBe('*');
  });

  it('defaults trust proxy to false so untrusted X-Forwarded-* headers cannot spoof req.ip or req.secure', async () => {
    expect(app.get('trust proxy')).toBe(false);

    const trustProxyFn = app.get('trust proxy fn') as (addr: string, idx: number) => boolean;
    expect(trustProxyFn('127.0.0.1', 0)).toBe(false);
    expect(trustProxyFn('10.0.0.1', 0)).toBe(false);

    // Probe Express IP resolution using the same TRUST_PROXY_VALUE as createApp()
    const probeApp = express();
    probeApp.set('trust proxy', app.get('trust proxy'));
    probeApp.get('/ip-probe', (req, res) => {
      res.json({ ip: req.ip, secure: req.secure, protocol: req.protocol });
    });

    const spoofedRes = await request(probeApp)
      .get('/ip-probe')
      .set('X-Forwarded-For', '203.0.113.50')
      .set('X-Forwarded-Proto', 'https');

    expect(spoofedRes.status).toBe(200);
    expect(spoofedRes.body.ip).not.toBe('203.0.113.50');
    expect(spoofedRes.body.secure).toBe(false);
    expect(spoofedRes.body.protocol).toBe('http');

    // When explicitly configured with a trusted hop, createApp applies that exact setting
    const proxiedEnv = parseEnv({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://app.resumeflow.io',
      TRUST_PROXY: '1',
    });
    const proxiedApp = createApp(proxiedEnv);
    expect(proxiedApp.get('trust proxy')).toBe(1);
  });

  it('does not query sessionService on public /health or /api/health routes', async () => {
    vi.spyOn(dbModule, 'checkDatabaseConnection').mockResolvedValue({ connected: true });
    const sessionSpy = vi.spyOn(sessionService, 'validateSession');

    const res1 = await request(app).get('/health').set('Cookie', 'rf_sid=some-token');
    const res2 = await request(app).get('/api/health').set('Cookie', 'rf_sid=some-token');

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(sessionSpy).not.toHaveBeenCalled();
  });
});

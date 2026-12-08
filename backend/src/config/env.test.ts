import { describe, it, expect } from 'vitest';
import { parseEnv } from './env';

describe('Environment Validation & Security Configuration', () => {
  it('parses development configuration with safe defaults', () => {
    const cfg = parseEnv({ NODE_ENV: 'development' });

    expect(cfg.NODE_ENV).toBe('development');
    expect(cfg.PORT).toBe(4000);
    expect(cfg.CORS_ORIGINS).toEqual(['http://localhost:5173', 'http://localhost:3000']);
    expect(cfg.TRUST_PROXY_VALUE).toBe(false);
    expect(cfg.COOKIE_NAME).toBe('rf_sid');
    expect(cfg.COOKIE_SAME_SITE).toBe('lax');
    expect(cfg.COOKIE_SECURE).toBe(false);
    expect(cfg.COOKIE_DOMAIN).toBeUndefined();
    expect(cfg.CSRF_HEADER_NAME).toBe('x-csrf-token');
    expect(cfg.SESSION_IDLE_TTL_HOURS).toBe(168);
    expect(cfg.SESSION_ABSOLUTE_TTL_DAYS).toBe(30);
    expect(cfg.GEMINI_API_KEY).toBe('');
    expect(cfg.GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
    expect(cfg.AI_REQUEST_TIMEOUT_MS).toBe(20000);
    expect(cfg.AI_RATE_LIMIT_MAX).toBe(15);
    expect(cfg.SERVE_FRONTEND_DIST).toBe(false);
  });

  it('requires explicit CORS_ORIGIN in production and defaults COOKIE_SECURE to true', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(
      /CORS_ORIGIN must be explicitly configured in production/
    );

    const prod = parseEnv({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://app.resumeflow.io, https://admin.resumeflow.io/',
      TRUST_PROXY: '1',
      COOKIE_DOMAIN: '.resumeflow.io',
      CSRF_HEADER_NAME: 'X-CSRF-Token',
    });

    expect(prod.CORS_ORIGINS).toEqual([
      'https://app.resumeflow.io',
      'https://admin.resumeflow.io',
    ]);
    expect(prod.TRUST_PROXY_VALUE).toBe(1);
    expect(prod.COOKIE_SECURE).toBe(true);
    expect(prod.SERVE_FRONTEND_DIST).toBe(true);
    expect(prod.COOKIE_DOMAIN).toBe('.resumeflow.io');
    expect(prod.CSRF_HEADER_NAME).toBe('x-csrf-token');
  });

  it('rejects wildcard or malformed CORS_ORIGIN values', () => {
    expect(() =>
      parseEnv({ NODE_ENV: 'development', CORS_ORIGIN: '*' })
    ).toThrow(/wildcard "\*"/);

    expect(() =>
      parseEnv({ NODE_ENV: 'production', CORS_ORIGIN: 'https://app.example.com,*' })
    ).toThrow(/wildcard "\*"/);

    expect(() =>
      parseEnv({ NODE_ENV: 'production', CORS_ORIGIN: 'https://app.example.com/subpath' })
    ).toThrow(/without path, query, or hash/);

    expect(() =>
      parseEnv({ NODE_ENV: 'development', CORS_ORIGIN: 'ftp://example.com' })
    ).toThrow(/Unsupported CORS_ORIGIN protocol/);
  });

  it('enforces safe TRUST_PROXY values and rejects blanket "true"', () => {
    expect(parseEnv({ NODE_ENV: 'development', TRUST_PROXY: 'false' }).TRUST_PROXY_VALUE).toBe(false);
    expect(parseEnv({ NODE_ENV: 'development', TRUST_PROXY: '0' }).TRUST_PROXY_VALUE).toBe(false);
    expect(
      parseEnv({ NODE_ENV: 'production', CORS_ORIGIN: 'https://app.example.com', TRUST_PROXY: 'loopback,10.0.0.0/8' })
        .TRUST_PROXY_VALUE
    ).toEqual(['loopback', '10.0.0.0/8']);

    expect(() =>
      parseEnv({ NODE_ENV: 'production', CORS_ORIGIN: 'https://app.example.com', TRUST_PROXY: 'true' })
    ).toThrow(/TRUST_PROXY cannot be "true"/);

    expect(() =>
      parseEnv({ NODE_ENV: 'development', TRUST_PROXY: '*' })
    ).toThrow(/TRUST_PROXY cannot be "true" or "\*"/);

    expect(() =>
      parseEnv({ NODE_ENV: 'development', TRUST_PROXY: 'not-an-ip' })
    ).toThrow(/Invalid TRUST_PROXY entry/);
  });

  it('rejects incompatible cookie and session TTL configurations', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        COOKIE_SAME_SITE: 'none',
        COOKIE_SECURE: 'false',
      })
    ).toThrow(/COOKIE_SECURE must be true when COOKIE_SAME_SITE is "none"/);

    expect(
      parseEnv({
        NODE_ENV: 'production',
        CORS_ORIGIN: 'https://app.example.com',
        COOKIE_SAME_SITE: 'none',
      }).COOKIE_SECURE
    ).toBe(true);

    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        SESSION_IDLE_TTL_HOURS: '1000',
        SESSION_ABSOLUTE_TTL_DAYS: '30',
      })
    ).toThrow(/SESSION_IDLE_TTL_HOURS cannot exceed SESSION_ABSOLUTE_TTL_DAYS/);
  });
});

import dotenv from 'dotenv';
import net from 'node:net';
import { z } from 'zod';

dotenv.config();

const DEFAULT_DEV_CORS_ORIGINS = 'http://localhost:5173,http://localhost:3000';
const TRUSTED_PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isValidIpOrCidr(token: string): boolean {
  const slashIdx = token.indexOf('/');
  if (slashIdx === -1) {
    return net.isIP(token) !== 0;
  }

  const ipPart = token.slice(0, slashIdx);
  const prefixPart = token.slice(slashIdx + 1);
  if (!/^\d+$/.test(prefixPart)) return false;

  const ipVersion = net.isIP(ipPart);
  const prefix = Number.parseInt(prefixPart, 10);
  if (ipVersion === 4) return prefix >= 0 && prefix <= 32;
  if (ipVersion === 6) return prefix >= 0 && prefix <= 128;
  return false;
}

export type TrustProxySetting = boolean | number | string[];

export function parseTrustProxy(raw: string | undefined): TrustProxySetting {
  const value = raw?.trim();
  if (!value || value.toLowerCase() === 'false' || value === '0') {
    return false;
  }

  if (value.toLowerCase() === 'true' || value === '*') {
    throw new Error(
      'TRUST_PROXY cannot be "true" or "*". Specify "false", a hop count (e.g. "1"), or explicit trusted proxy IPs/CIDRs/presets.'
    );
  }

  if (/^\d+$/.test(value)) {
    const hops = Number.parseInt(value, 10);
    if (hops < 1 || hops > 10) {
      throw new Error('TRUST_PROXY numeric hop count must be between 1 and 10');
    }
    return hops;
  }

  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    return false;
  }

  for (const entry of entries) {
    if (!TRUSTED_PROXY_PRESETS.has(entry) && !isValidIpOrCidr(entry)) {
      throw new Error(`Invalid TRUST_PROXY entry "${entry}". Expected IP, CIDR, or preset.`);
    }
  }

  return entries;
}

export function parseCorsOrigins(raw: string | undefined, nodeEnv: string): string[] {
  const effectiveRaw = raw?.trim();
  if (!effectiveRaw) {
    if (nodeEnv === 'production') {
      throw new Error('CORS_ORIGIN must be explicitly configured in production');
    }
    return DEFAULT_DEV_CORS_ORIGINS.split(',');
  }

  const parts = effectiveRaw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new Error('CORS_ORIGIN must include at least one valid origin');
  }

  const normalized: string[] = [];
  for (const part of parts) {
    if (part === '*' || part.includes('*')) {
      throw new Error(
        'CORS_ORIGIN cannot contain wildcard "*" when credentialed cookies are enabled'
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(part);
    } catch {
      throw new Error(`Invalid CORS_ORIGIN URL "${part}"`);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported CORS_ORIGIN protocol in "${part}". Use http: or https:.`);
    }

    if (parsed.origin !== part && `${parsed.origin}/` !== part) {
      throw new Error(`CORS_ORIGIN entry "${part}" must be an origin without path, query, or hash`);
    }

    if (!normalized.includes(parsed.origin)) {
      normalized.push(parsed.origin);
    }
  }

  return normalized;
}

const booleanStringSchema = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true');

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().optional(),
  TRUST_PROXY: z.string().optional(),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://postgres:postgres@localhost:5432/resumegraph'),
  TEST_DATABASE_URL: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  ANTHROPIC_MODEL: z.string().trim().min(1).default('claude-haiku-4-5'),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(20000),
  AI_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(600000),
  AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(200).default(15),
  COOKIE_NAME: z.string().trim().min(1).max(64).default('rf_sid'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_SECURE: booleanStringSchema.optional(),
  COOKIE_DOMAIN: z
    .string()
    .trim()
    .transform((v) => (v.length === 0 ? undefined : v))
    .optional(),
  CSRF_HEADER_NAME: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .transform((v) => v.toLowerCase())
    .default('x-csrf-token'),
  SESSION_IDLE_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 365).default(168),
  SESSION_ABSOLUTE_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SERVE_FRONTEND: booleanStringSchema.optional(),
  FRONTEND_DIST_DIR: z
    .string()
    .trim()
    .transform((v) => (v.length === 0 ? undefined : v))
    .optional(),
});

export interface Env {
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  CORS_ORIGIN?: string;
  CORS_ORIGINS: string[];
  TRUST_PROXY_VALUE: TrustProxySetting;
  DATABASE_URL: string;
  TEST_DATABASE_URL?: string;
  ANTHROPIC_API_KEY: string;
  ANTHROPIC_MODEL: string;
  AI_REQUEST_TIMEOUT_MS: number;
  AI_RATE_LIMIT_WINDOW_MS: number;
  AI_RATE_LIMIT_MAX: number;
  COOKIE_NAME: string;
  COOKIE_SAME_SITE: 'lax' | 'strict' | 'none';
  COOKIE_SECURE: boolean;
  COOKIE_DOMAIN?: string;
  CSRF_HEADER_NAME: string;
  SESSION_IDLE_TTL_HOURS: number;
  SESSION_ABSOLUTE_TTL_DAYS: number;
  SERVE_FRONTEND_DIST: boolean;
  FRONTEND_DIST_DIR?: string;
}

export function parseEnv(rawProcessEnv: Record<string, string | undefined> = process.env): Env {
  const result = rawEnvSchema.safeParse(rawProcessEnv);
  if (!result.success) {
    console.error('❌ Invalid environment variables:', result.error.format());
    throw new Error('Invalid environment variables configuration');
  }

  const data = result.data;
  const corsOrigins = parseCorsOrigins(data.CORS_ORIGIN, data.NODE_ENV);
  const trustProxyValue = parseTrustProxy(data.TRUST_PROXY);
  const cookieSecure = data.COOKIE_SECURE ?? data.NODE_ENV === 'production';
  const serveFrontendDist = data.SERVE_FRONTEND ?? data.NODE_ENV === 'production';

  if (data.COOKIE_SAME_SITE === 'none' && !cookieSecure) {
    throw new Error('COOKIE_SECURE must be true when COOKIE_SAME_SITE is "none"');
  }

  if (data.SESSION_IDLE_TTL_HOURS > data.SESSION_ABSOLUTE_TTL_DAYS * 24) {
    throw new Error('SESSION_IDLE_TTL_HOURS cannot exceed SESSION_ABSOLUTE_TTL_DAYS * 24');
  }

  return {
    NODE_ENV: data.NODE_ENV,
    PORT: data.PORT,
    CORS_ORIGIN: data.CORS_ORIGIN,
    CORS_ORIGINS: corsOrigins,
    TRUST_PROXY_VALUE: trustProxyValue,
    DATABASE_URL: data.DATABASE_URL,
    TEST_DATABASE_URL: data.TEST_DATABASE_URL,
    ANTHROPIC_API_KEY: data.ANTHROPIC_API_KEY,
    ANTHROPIC_MODEL: data.ANTHROPIC_MODEL,
    AI_REQUEST_TIMEOUT_MS: data.AI_REQUEST_TIMEOUT_MS,
    AI_RATE_LIMIT_WINDOW_MS: data.AI_RATE_LIMIT_WINDOW_MS,
    AI_RATE_LIMIT_MAX: data.AI_RATE_LIMIT_MAX,
    COOKIE_NAME: data.COOKIE_NAME,
    COOKIE_SAME_SITE: data.COOKIE_SAME_SITE,
    COOKIE_SECURE: cookieSecure,
    COOKIE_DOMAIN: data.COOKIE_DOMAIN,
    CSRF_HEADER_NAME: data.CSRF_HEADER_NAME,
    SESSION_IDLE_TTL_HOURS: data.SESSION_IDLE_TTL_HOURS,
    SESSION_ABSOLUTE_TTL_DAYS: data.SESSION_ABSOLUTE_TTL_DAYS,
    SERVE_FRONTEND_DIST: serveFrontendDist,
    FRONTEND_DIST_DIR: data.FRONTEND_DIST_DIR,
  };
}

export const env = parseEnv(process.env);

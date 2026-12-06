import { describe, it, expect } from 'vitest';
import {
  loginRequestSchema,
  PASSWORD_MAX_BYTES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  registerRequestSchema,
} from './auth.schema';

describe('Auth Validation Schemas', () => {
  it('normalizes email and preserves exact password without trimming on registration', () => {
    const rawPassword = '  My-Secret_Pass!12  ';
    const parsed = registerRequestSchema.parse({
      email: '  Alice.Dev+Tag@Example.COM  ',
      fullName: '  Alice Engineer  ',
      password: rawPassword,
    });

    expect(parsed.email).toBe('alice.dev+tag@example.com');
    expect(parsed.fullName).toBe('Alice Engineer');
    expect(parsed.password).toBe(rawPassword);
    expect(parsed.password.length).toBe(rawPassword.length);
  });

  it('enforces minimum and maximum character and UTF-8 byte limits on passwords', () => {
    expect(() =>
      registerRequestSchema.parse({
        email: 'user@example.com',
        fullName: 'User',
        password: 'a'.repeat(PASSWORD_MIN_LENGTH - 1),
      })
    ).toThrow();

    expect(() =>
      registerRequestSchema.parse({
        email: 'user@example.com',
        fullName: 'User',
        password: 'a'.repeat(PASSWORD_MAX_LENGTH + 1),
      })
    ).toThrow();

    // 40 4-byte emoji chars = 80 UTF-16 code units (< 128 chars), but 160 UTF-8 bytes (> 128 bytes)
    const multiBytePassword = '🔐'.repeat(40);
    expect(multiBytePassword.length).toBeLessThan(PASSWORD_MAX_LENGTH);
    expect(Buffer.byteLength(multiBytePassword, 'utf8')).toBeGreaterThan(PASSWORD_MAX_BYTES);

    expect(() =>
      registerRequestSchema.parse({
        email: 'user@example.com',
        fullName: 'User',
        password: multiBytePassword,
      })
    ).toThrow(/UTF-8 bytes/);

    expect(() =>
      registerRequestSchema.parse({
        email: 'user@example.com',
        fullName: 'User',
        password: ' '.repeat(14),
      })
    ).toThrow(/solely of whitespace/);
  });

  it('rejects oversized login passwords without trimming valid inputs', () => {
    const okLogin = loginRequestSchema.parse({
      email: '  BOB@EXAMPLE.COM ',
      password: '  pass  ',
    });
    expect(okLogin.email).toBe('bob@example.com');
    expect(okLogin.password).toBe('  pass  ');

    const overByteLogin = '🔐'.repeat(40);
    expect(() =>
      loginRequestSchema.parse({
        email: 'bob@example.com',
        password: overByteLogin,
      })
    ).toThrow(/UTF-8 bytes/);
  });

  it('strictly rejects unknown fields and invalid email formats', () => {
    expect(
      registerRequestSchema.safeParse({
        email: 'not-an-email',
        fullName: 'Alice',
        password: 'valid-long-password',
      }).success
    ).toBe(false);

    expect(
      registerRequestSchema.safeParse({
        email: 'alice@example.com',
        fullName: 'Alice',
        password: 'valid-long-password',
        role: 'admin',
      }).success
    ).toBe(false);

    expect(
      loginRequestSchema.safeParse({
        email: 'alice@example.com',
        password: 'valid-long-password',
        userId: '11111111-1111-4111-8111-111111111111',
      }).success
    ).toBe(false);
  });
});

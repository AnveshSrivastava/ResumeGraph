import { describe, it, expect, vi, afterEach } from 'vitest';
import argon2 from 'argon2';
import { ARGON2ID_OPTIONS, PasswordService } from './password.service';

describe('PasswordService (Argon2id)', () => {
  const service = new PasswordService();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hashes with Argon2id, uses unique salts, and verifies matching/non-matching passwords cleanly', async () => {
    const hash1 = await service.hashPassword('  Correct-Horse-Battery-Staple  ');
    const hash2 = await service.hashPassword('  Correct-Horse-Battery-Staple  ');

    expect(hash1.startsWith('$argon2id$')).toBe(true);
    expect(hash1).toContain(`m=${ARGON2ID_OPTIONS.memoryCost},t=${ARGON2ID_OPTIONS.timeCost},p=${ARGON2ID_OPTIONS.parallelism}`);
    expect(hash1).not.toBe(hash2);

    // Preserves exact whitespace
    expect(await service.verifyPassword(hash1, '  Correct-Horse-Battery-Staple  ')).toBe(true);
    expect(await service.verifyPassword(hash1, 'Correct-Horse-Battery-Staple')).toBe(false);
    expect(await service.verifyPassword(hash1, 'wrong-password')).toBe(false);
  });

  it('safely rejects malformed hashes and over-byte passwords without throwing unhandled errors', async () => {
    await expect(service.hashPassword('')).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.hashPassword('🔐'.repeat(40))).rejects.toMatchObject({ statusCode: 400 });

    expect(await service.verifyPassword('not-a-valid-hash', 'valid-password-123')).toBe(false);
    expect(await service.verifyPassword('$argon2i$invalid', 'valid-password-123')).toBe(false);
    expect(await service.verifyPassword('$argon2id$v=19$m=19456,t=2,p=1$bad$bad', '')).toBe(false);
  });

  it('reuses a single pre-generated dummy hash rather than hashing on every dummy verification', async () => {
    const hashSpy = vi.spyOn(argon2, 'hash');
    const verifySpy = vi.spyOn(argon2, 'verify');

    expect(await service.verifyDummy('candidate-1-secret')).toBe(false);
    expect(await service.verifyDummy('candidate-2-secret')).toBe(false);
    expect(await service.verifyDummy('candidate-3-secret')).toBe(false);

    expect(hashSpy).not.toHaveBeenCalled();
    expect(verifySpy).toHaveBeenCalledTimes(3);
  });
});

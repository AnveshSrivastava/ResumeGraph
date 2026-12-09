import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { AppError } from '../../middlewares/errorHandler';
import { PASSWORD_MAX_BYTES, PASSWORD_MAX_LENGTH } from '../../schemas/auth.schema';

export const ARGON2ID_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB (OWASP baseline)
  timeCost: 2,
  parallelism: 1,
} as const;

// Generated once per process to equalize unknown-email login timing without per-request hashing.
const dummyHashPromise: Promise<string> = argon2.hash(
  randomBytes(32).toString('hex'),
  ARGON2ID_OPTIONS
);

export class PasswordService {
  /**
   * Hashes a raw password using Argon2id without trimming or modifying characters.
   */
  async hashPassword(password: string): Promise<string> {
    if (
      typeof password !== 'string' ||
      password.length === 0 ||
      password.length > PASSWORD_MAX_LENGTH ||
      Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES
    ) {
      throw new AppError(
        `Password must be 1..${PASSWORD_MAX_LENGTH} characters and at most ${PASSWORD_MAX_BYTES} UTF-8 bytes`,
        400,
        undefined,
        'VALIDATION_ERROR'
      );
    }

    return argon2.hash(password, ARGON2ID_OPTIONS);
  }

  /**
   * Verifies a password against an Argon2id hash using constant-time comparison inside argon2.
   */
  async verifyPassword(storedHash: string, candidatePassword: string): Promise<boolean> {
    if (
      typeof storedHash !== 'string' ||
      !storedHash.startsWith('$argon2id$') ||
      typeof candidatePassword !== 'string' ||
      candidatePassword.length === 0 ||
      candidatePassword.length > PASSWORD_MAX_LENGTH ||
      Buffer.byteLength(candidatePassword, 'utf8') > PASSWORD_MAX_BYTES
    ) {
      return false;
    }

    try {
      return await argon2.verify(storedHash, candidatePassword);
    } catch {
      return false;
    }
  }

  /**
   * Performs a constant-cost Argon2id verify against the pre-generated dummy hash.
   */
  async verifyDummy(candidatePassword: string): Promise<boolean> {
    const dummyHash = await dummyHashPromise;
    await this.verifyPassword(dummyHash, candidatePassword);
    return false;
  }
}

export const passwordService = new PasswordService();

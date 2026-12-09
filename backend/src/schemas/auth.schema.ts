import { z } from 'zod';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_MAX_BYTES = 128;

export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Please provide a valid email address')
  .max(255, 'Email must not exceed 255 characters');

/**
 * Passwords are NEVER trimmed or silently altered.
 * Enforces both character limits and UTF-8 byte limits to prevent Argon2id DoS.
 */
export const registerPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX_BYTES, {
    message: `Password must not exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes`,
  })
  .refine((value) => value.trim().length > 0, {
    message: 'Password cannot consist solely of whitespace',
  });

/**
 * Login preserves exact password input without trimming while bounding size to avoid KDF DoS.
 */
export const loginPasswordSchema = z
  .string()
  .min(1, 'Password is required')
  .max(PASSWORD_MAX_LENGTH, `Password must not exceed ${PASSWORD_MAX_LENGTH} characters`)
  .refine((value) => Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX_BYTES, {
    message: `Password must not exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes`,
  });

export const registerRequestSchema = z
  .object({
    email: normalizedEmailSchema,
    fullName: z
      .string()
      .trim()
      .min(1, 'Full name is required')
      .max(255, 'Full name must not exceed 255 characters'),
    password: registerPasswordSchema,
  })
  .strict();

export const loginRequestSchema = z
  .object({
    email: normalizedEmailSchema,
    password: loginPasswordSchema,
  })
  .strict();

export type RegisterInput = z.infer<typeof registerRequestSchema>;
export type LoginInput = z.infer<typeof loginRequestSchema>;

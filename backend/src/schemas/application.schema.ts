import { z } from 'zod';
import { APPLICATION_STATUSES } from '../db/schema/applications';

export const MAX_COMPANY_LEN = 255;
export const MAX_JOB_TITLE_LEN = 255;
export const MAX_LOCATION_LEN = 255;
export const MAX_SALARY_RANGE_LEN = 128;
export const MAX_JOB_URL_LEN = 2048;
export const MAX_APPLICATION_NOTES_LEN = 10_000;
export const MAX_EVENT_NOTE_LEN = 2_000;
export const MIN_CORRECTION_NOTE_LEN = 3;

export const applicationStatusSchema = z.enum(APPLICATION_STATUSES);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a string is a real Gregorian calendar date in YYYY-MM-DD format
 * (e.g. rejects '2026-02-30' or '2025-02-29').
 */
export function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Validates that a job URL is a well-formed HTTP or HTTPS URL within length limits.
 */
export function isSafeHttpJobUrl(value: string): boolean {
  if (value.length > MAX_JOB_URL_LEN) return false;
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export const calendarDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, 'Date must be a valid calendar date in YYYY-MM-DD format');

function optionalNullableTrimmedString(maxLen: number, label: string) {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    })
    .refine(
      (val) => val === undefined || val === null || val.length <= maxLen,
      `${label} must not exceed ${maxLen} characters`
    );
}

export const optionalNullableJobUrlSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine(
    (val) => val === undefined || val === null || isSafeHttpJobUrl(val),
    `Job URL must be a valid http:// or https:// URL (${MAX_JOB_URL_LEN} chars max)`
  );

export const createApplicationRequestSchema = z
  .object({
    company: z
      .string()
      .trim()
      .min(1, 'Company name is required')
      .max(MAX_COMPANY_LEN, `Company name must not exceed ${MAX_COMPANY_LEN} characters`),
    jobTitle: z
      .string()
      .trim()
      .min(1, 'Job title is required')
      .max(MAX_JOB_TITLE_LEN, `Job title must not exceed ${MAX_JOB_TITLE_LEN} characters`),
    location: optionalNullableTrimmedString(MAX_LOCATION_LEN, 'Location'),
    salaryRange: optionalNullableTrimmedString(MAX_SALARY_RANGE_LEN, 'Salary range'),
    jobUrl: optionalNullableJobUrlSchema,
    notes: z
      .string()
      .trim()
      .max(
        MAX_APPLICATION_NOTES_LEN,
        `Notes must not exceed ${MAX_APPLICATION_NOTES_LEN} characters`
      )
      .optional()
      .default(''),
    status: z.enum(['saved', 'applied']).optional().default('saved'),
    branchId: z.string().uuid('Invalid branchId UUID').nullable().optional(),
    commitId: z.string().uuid('Invalid commitId UUID').nullable().optional(),
    jdAnalysisId: z.string().uuid('Invalid jdAnalysisId UUID').nullable().optional(),
    appliedDate: calendarDateSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.status === 'saved' && val.appliedDate !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['appliedDate'],
        message: 'appliedDate cannot be set on an unsubmitted saved opportunity',
      });
    }
  });

export type CreateApplicationInput = z.infer<typeof createApplicationRequestSchema>;

export const updateApplicationRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1, 'expectedVersion must be >= 1'),
    company: z
      .string()
      .trim()
      .min(1, 'Company name cannot be empty')
      .max(MAX_COMPANY_LEN, `Company name must not exceed ${MAX_COMPANY_LEN} characters`)
      .optional(),
    jobTitle: z
      .string()
      .trim()
      .min(1, 'Job title cannot be empty')
      .max(MAX_JOB_TITLE_LEN, `Job title must not exceed ${MAX_JOB_TITLE_LEN} characters`)
      .optional(),
    location: optionalNullableTrimmedString(MAX_LOCATION_LEN, 'Location'),
    salaryRange: optionalNullableTrimmedString(MAX_SALARY_RANGE_LEN, 'Salary range'),
    jobUrl: optionalNullableJobUrlSchema,
    notes: z
      .string()
      .trim()
      .max(
        MAX_APPLICATION_NOTES_LEN,
        `Notes must not exceed ${MAX_APPLICATION_NOTES_LEN} characters`
      )
      .optional(),
    branchId: z.string().uuid('Invalid branchId UUID').nullable().optional(),
    commitId: z.string().uuid('Invalid commitId UUID').nullable().optional(),
    jdAnalysisId: z.string().uuid('Invalid jdAnalysisId UUID').nullable().optional(),
  })
  .strict();

export type UpdateApplicationInput = z.infer<typeof updateApplicationRequestSchema>;

export const transitionApplicationRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1, 'expectedVersion must be >= 1'),
    toStatus: applicationStatusSchema,
    eventDate: calendarDateSchema.optional(),
    appliedDate: calendarDateSchema.optional(),
    note: z
      .string()
      .trim()
      .max(MAX_EVENT_NOTE_LEN, `Event note must not exceed ${MAX_EVENT_NOTE_LEN} characters`)
      .optional()
      .default(''),
    isCorrection: z.boolean().optional().default(false),
    correctsEventId: z.string().uuid('Invalid correctsEventId UUID').nullable().optional(),
    branchId: z.string().uuid('Invalid branchId UUID').nullable().optional(),
    commitId: z.string().uuid('Invalid commitId UUID').nullable().optional(),
    jdAnalysisId: z.string().uuid('Invalid jdAnalysisId UUID').nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.isCorrection) {
      if (!val.correctsEventId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['correctsEventId'],
          message: 'correctsEventId is required when recording a stage correction',
        });
      }
      if (val.note.trim().length < MIN_CORRECTION_NOTE_LEN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['note'],
          message: `A correction reason note of at least ${MIN_CORRECTION_NOTE_LEN} characters is required`,
        });
      }
    } else if (val.correctsEventId !== undefined && val.correctsEventId !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correctsEventId'],
        message: 'correctsEventId is only permitted when isCorrection is true',
      });
    }
  });

export type TransitionApplicationInput = z.infer<typeof transitionApplicationRequestSchema>;

export const expectedVersionParamSchema = z.coerce
  .number()
  .int('expectedVersion must be an integer')
  .min(1, 'expectedVersion must be >= 1');

export const compatibleAnalysesQuerySchema = z.object({
  commitId: z.string().uuid('Invalid commitId UUID'),
});

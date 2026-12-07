import { z } from 'zod';
import { updateResumeDataInputSchema, uuidParamSchema } from './resume.schema';

export const BRANCH_NAME_REGEX = /^[a-z0-9][a-z0-9-_]{0,99}$/;
export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export const commitCategoryCreateSchema = z.enum(['feat', 'fix', 'refactor', 'ai-opt']);

export const createBranchRequestSchema = z
  .object({
    name: z
      .string()
      .trim()
      .regex(
        BRANCH_NAME_REGEX,
        'Branch slug must start with lowercase letter/digit and use only a-z, 0-9, -, _'
      ),
    displayName: z.string().trim().min(1, 'Display name is required').max(255),
    sourceCommitId: uuidParamSchema,
    color: z
      .string()
      .trim()
      .regex(HEX_COLOR_REGEX, 'Color must be a 6-digit hex code like #121212')
      .default('#121212'),
    description: z.string().trim().max(1000).default(''),
  })
  .strict();

export const createCommitRequestSchema = z
  .object({
    expectedHeadCommitId: uuidParamSchema,
    message: z.string().trim().min(1, 'Commit message is required').max(500),
    category: commitCategoryCreateSchema.default('feat'),
    data: updateResumeDataInputSchema,
  })
  .strict();

export const restoreCommitRequestSchema = z
  .object({
    expectedHeadCommitId: uuidParamSchema,
    message: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const getResumeQuerySchema = z
  .object({
    branchId: uuidParamSchema.optional(),
  })
  .strict();

export const diffCommitsQuerySchema = z
  .object({
    from: uuidParamSchema,
    to: uuidParamSchema,
  })
  .strict();

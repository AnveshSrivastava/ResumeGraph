import { z } from 'zod';
import { resumeDataSchema } from './resume.schema';

export const JD_ANALYSIS_ALGORITHM_VERSION = 'jd-alignment-v1' as const;

export const MAX_JD_TEXT_LENGTH = 30000;
export const MIN_JD_TEXT_LENGTH = 20;
export const MAX_COMPANY_LENGTH = 255;
export const MAX_JOB_TITLE_LENGTH = 255;
export const MAX_EXTRACTED_REQUIREMENTS = 40;
export const MAX_SUGGESTIONS = 15;

export const jdRequirementPrioritySchema = z.enum(['required', 'preferred']);
export const jdRequirementOperatorSchema = z.enum(['SINGLE', 'AND', 'OR']);
export const jdRequirementKindSchema = z.enum(['positive', 'negative']);
export const jdRequirementCategorySchema = z.enum([
  'technical_skill',
  'domain',
  'experience_duration',
  'qualification',
  'responsibility',
]);

export const structuredJdRequirementSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    text: z.string().trim().min(1).max(400),
    priority: jdRequirementPrioritySchema,
    kind: jdRequirementKindSchema.default('positive'),
    operator: jdRequirementOperatorSchema.default('SINGLE'),
    terms: z.array(z.string().trim().min(1).max(160)).min(1).max(8),
    minYears: z.number().min(0).max(50).nullable().optional(),
    category: jdRequirementCategorySchema.default('technical_skill'),
  })
  .strict();

export type StructuredJdRequirement = z.infer<typeof structuredJdRequirementSchema>;

export const providerEvidenceRefSchema = z
  .object({
    sectionKey: z.enum(['summary', 'experience', 'projects', 'education', 'certifications', 'skills']),
    entityId: z.string().trim().min(1).max(160),
    quote: z.string().trim().min(1).max(500),
  })
  .strict();

export const providerRawSuggestionSchema = z
  .object({
    kind: z.enum(['rephrase', 'grammar', 'emphasis', 'reorder_bullets', 'missing_skill', 'missing_qualification', 'missing_experience']),
    sectionKey: z.enum(['summary', 'experience', 'projects']).nullable().optional(),
    entityId: z.string().trim().min(1).max(160).nullable().optional(),
    fieldPath: z.string().trim().min(1).max(120).nullable().optional(),
    expectedOriginalValue: z.union([z.string(), z.array(z.string())]).nullable().optional(),
    proposedValue: z.union([z.string(), z.array(z.string())]).nullable().optional(),
    supportingEvidence: z.array(providerEvidenceRefSchema).max(5).default([]),
    rationale: z.string().trim().min(1).max(800),
    addressedRequirements: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  })
  .strict();

export const providerJdExtractionPayloadSchema = z
  .object({
    requirements: z.array(structuredJdRequirementSchema).max(MAX_EXTRACTED_REQUIREMENTS),
    keyTechnologies: z.array(z.string().trim().min(1).max(100)).max(40).default([]),
    experienceLevel: z.string().trim().max(120).default('Unspecified'),
    suggestions: z.array(providerRawSuggestionSchema).max(MAX_SUGGESTIONS).default([]),
  })
  .strict();

export type ProviderJdExtractionPayload = z.infer<typeof providerJdExtractionPayloadSchema>;

export const persistedJdSuggestionSchema = z
  .object({
    id: z.string().min(1),
    applicability: z.enum(['applicable', 'informational_gap']),
    kind: z.enum([
      'rephrase',
      'grammar',
      'emphasis',
      'reorder_bullets',
      'missing_skill',
      'missing_qualification',
      'missing_experience',
    ]),
    sectionKey: z.enum(['summary', 'experience', 'projects']).nullable(),
    entityId: z.string().nullable(),
    fieldPath: z.string().nullable(),
    expectedOriginalValue: z.union([z.string(), z.array(z.string())]).nullable(),
    proposedValue: z.union([z.string(), z.array(z.string())]).nullable(),
    supportingEvidence: z.array(providerEvidenceRefSchema),
    rationale: z.string(),
    addressedRequirements: z.array(z.string()),
    groundingStatus: z.enum(['verified_quote', 'rejected_to_informational', 'informational_only']),
    groundingNote: z.string().optional(),
  })
  .strict();

export type PersistedJdSuggestion = z.infer<typeof persistedJdSuggestionSchema>;

export const requirementMatchBreakdownSchema = z
  .object({
    requirementId: z.string(),
    text: z.string(),
    priority: jdRequirementPrioritySchema,
    kind: jdRequirementKindSchema,
    operator: jdRequirementOperatorSchema,
    category: jdRequirementCategorySchema,
    weight: z.number(),
    status: z.enum(['matched', 'partial', 'missing']),
    strength: z.enum(['demonstrated', 'mentioned_only', 'not_found', 'negative_clear', 'negative_violated']),
    credit: z.number(),
    matchedTerms: z.array(z.string()),
    missingTerms: z.array(z.string()),
    evidenceSources: z.array(z.string()),
    estimatedRelevantExperienceYears: z.number().nullable().optional(),
    requiredYears: z.number().nullable().optional(),
    durationNote: z.string().optional(),
  })
  .strict();

export type RequirementMatchBreakdown = z.infer<typeof requirementMatchBreakdownSchema>;

export const jdScoreBreakdownSchema = z
  .object({
    algorithmVersion: z.string(),
    disclaimer: z.string(),
    insufficientRequirements: z.boolean(),
    requiredWeight: z.literal(2),
    preferredWeight: z.literal(1),
    requiredTotal: z.number().int().nonnegative(),
    requiredMatched: z.number().int().nonnegative(),
    requiredPartial: z.number().int().nonnegative(),
    preferredTotal: z.number().int().nonnegative(),
    preferredMatched: z.number().int().nonnegative(),
    preferredPartial: z.number().int().nonnegative(),
    demonstratedCount: z.number().int().nonnegative(),
    mentionedOnlyCount: z.number().int().nonnegative(),
    weightedNumerator: z.number(),
    weightedDenominator: z.number(),
    overallScore: z.number().int().min(0).max(100).nullable(),
  })
  .strict();

export type JdScoreBreakdown = z.infer<typeof jdScoreBreakdownSchema>;

const baseCreateAnalysisFields = {
  company: z.string().trim().min(1, 'Company name is required').max(MAX_COMPANY_LENGTH),
  jobTitle: z.string().trim().min(1, 'Job title is required').max(MAX_JOB_TITLE_LENGTH),
  jdText: z
    .string()
    .trim()
    .min(MIN_JD_TEXT_LENGTH, `Job description must be at least ${MIN_JD_TEXT_LENGTH} characters`)
    .max(MAX_JD_TEXT_LENGTH, `Job description must not exceed ${MAX_JD_TEXT_LENGTH} characters`),
  branchId: z.string().uuid().optional(),
};

export const createCommitJdAnalysisRequestSchema = z
  .object({
    ...baseCreateAnalysisFields,
    targetType: z.literal('commit'),
    commitId: z.string().uuid(),
  })
  .strict();

export const createDraftJdAnalysisRequestSchema = z
  .object({
    ...baseCreateAnalysisFields,
    targetType: z.literal('draft'),
    draftBaseCommitId: z.string().uuid().nullable().optional(),
    draftSnapshot: resumeDataSchema,
    entityIdMap: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export const createJdAnalysisRequestSchema = z.discriminatedUnion('targetType', [
  createCommitJdAnalysisRequestSchema,
  createDraftJdAnalysisRequestSchema,
]);

export type CreateJdAnalysisRequest = z.infer<typeof createJdAnalysisRequestSchema>;

import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import {
  CORE_SECTION_KEYS,
  CreateResumeDataInput,
  CustomSection,
  ResumeData,
  SkillCategory,
  SkillItem,
  UpdateResumeDataInput,
} from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

const CUSTOM_SECTION_PREFIX = 'custom:';
const CUSTOM_INDEX_PREFIX = 'custom-index:';

export function customSectionRef(id: string): string {
  return `${CUSTOM_SECTION_PREFIX}${id}`;
}

export function isCoreSectionKey(key: string): boolean {
  return (CORE_SECTION_KEYS as readonly string[]).includes(key);
}

function parseCustomIndexPlaceholder(ref: string): number | null {
  if (!ref.startsWith(CUSTOM_INDEX_PREFIX)) return null;
  const rawIdx = ref.slice(CUSTOM_INDEX_PREFIX.length);
  if (!/^\d+$/.test(rawIdx)) return Number.NaN;
  return Number.parseInt(rawIdx, 10);
}

// ============================================================================
// STORED CONTRACT SCHEMAS (Requires valid, non-empty entity IDs)
// ============================================================================

export const storedIdSchema = z
  .string()
  .min(1, 'Entity ID must be a non-empty string');

export const uuidParamSchema = z
  .string()
  .uuid('Invalid UUID parameter');

export const skillLevelSchema = z.enum(['Expert', 'Proficient', 'Familiar']);

export const personalInfoSchema = z.object({
  fullName: z.string().min(1, 'Full name is required'),
  headline: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  location: z.string().optional(),
});

export const MAX_RESUME_URL_LEN = 2048;

const EXPLICIT_URI_SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const ALLOWED_EXPLICIT_URI_SCHEMES = new Set(['http', 'https', 'mailto']);

/**
 * Rejects dangerous URI schemes (javascript:, data:, vbscript:, file:, blob:) before persistence
 * while permitting valid http(s)/mailto URLs and bare host/path links.
 */
export function isSafeResumeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_RESUME_URL_LEN) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  const compact = trimmed.replace(/[\s]+/g, '');
  const schemeMatch = compact.match(EXPLICIT_URI_SCHEME_RE);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    return ALLOWED_EXPLICIT_URI_SCHEMES.has(scheme);
  }
  return true;
}

export const safeRequiredResumeUrlSchema = z
  .string()
  .min(1, 'URL is required')
  .max(MAX_RESUME_URL_LEN, `URL must not exceed ${MAX_RESUME_URL_LEN} characters`)
  .refine(isSafeResumeUrl, 'URL must use http:, https:, mailto:, or a safe web address');

export const safeOptionalResumeUrlSchema = z
  .string()
  .max(MAX_RESUME_URL_LEN, `URL must not exceed ${MAX_RESUME_URL_LEN} characters`)
  .refine(
    (val) => val.trim() === '' || isSafeResumeUrl(val),
    'URL must use http:, https:, mailto:, or a safe web address'
  )
  .optional();

export const storedLinkItemSchema = z.object({
  id: storedIdSchema,
  label: z.string().min(1, 'Link label is required').max(128),
  url: safeRequiredResumeUrlSchema,
});

export const storedExperienceItemSchema = z.object({
  id: storedIdSchema,
  company: z.string().min(1, 'Company is required'),
  position: z.string().min(1, 'Position is required'),
  location: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isCurrent: z.boolean().default(false),
  description: z.string().optional(),
  highlights: z.array(z.string()).default([]),
  technologies: z.array(z.string()).default([]),
});

export const storedEducationItemSchema = z.object({
  id: storedIdSchema,
  institution: z.string().min(1, 'Institution is required'),
  degree: z.string().optional(),
  fieldOfStudy: z.string().optional(),
  location: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isCurrent: z.boolean().default(false),
  grade: z.string().optional(),
  description: z.string().optional(),
  honors: z.array(z.string()).default([]),
  coursework: z.array(z.string()).default([]),
});

export const storedProjectItemSchema = z.object({
  id: storedIdSchema,
  name: z.string().min(1, 'Project name is required'),
  tagline: z.string().optional(),
  role: z.string().optional(),
  url: safeOptionalResumeUrlSchema,
  githubUrl: safeOptionalResumeUrlSchema,
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isCurrent: z.boolean().default(false),
  description: z.string().optional(),
  highlights: z.array(z.string()).max(50).default([]),
  technologies: z.array(z.string()).max(100).default([]),
  metrics: z.array(z.string()).max(50).default([]),
});

export const storedSkillItemSchema = z.object({
  id: storedIdSchema,
  name: z.string().min(1, 'Skill name is required'),
  level: skillLevelSchema.optional(),
});

export const storedSkillCategorySchema = z.object({
  id: storedIdSchema,
  category: z.string().min(1, 'Category name is required'),
  skills: z.array(storedSkillItemSchema).max(100).default([]),
});

export const storedCertificationItemSchema = z.object({
  id: storedIdSchema,
  name: z.string().min(1, 'Certification name is required'),
  issuer: z.string().optional(),
  issueDate: z.string().optional(),
  expiryDate: z.string().optional(),
  url: safeOptionalResumeUrlSchema,
  credentialId: z.string().optional(),
});

export const storedAchievementItemSchema = z.object({
  id: storedIdSchema,
  title: z.string().min(1, 'Achievement title is required'),
  issuer: z.string().optional(),
  date: z.string().optional(),
  description: z.string().optional(),
  metric: z.string().optional(),
});

export const storedPublicationItemSchema = z.object({
  id: storedIdSchema,
  title: z.string().min(1, 'Publication title is required'),
  publisher: z.string().optional(),
  date: z.string().optional(),
  url: safeOptionalResumeUrlSchema,
  authors: z.array(z.string()).max(50).default([]),
});

export const storedCustomEntryItemSchema = z.object({
  id: storedIdSchema,
  title: z.string().min(1, 'Entry title is required'),
  subtitle: z.string().optional(),
  description: z.string().optional(),
  date: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isCurrent: z.boolean().optional(),
  location: z.string().optional(),
  highlights: z.array(z.string()).default([]),
  technologies: z.array(z.string()).default([]),
  links: z.array(storedLinkItemSchema).default([]),
});

export const storedCustomSectionSchema = z.object({
  id: storedIdSchema,
  title: z.string().min(1, 'Custom section title is required'),
  entries: z.array(storedCustomEntryItemSchema).default([]),
});

function validateSectionOrderingAndVisibility(
  data: {
    customSections: { id: string }[];
    sectionOrder: string[];
    visibleSections: Record<string, boolean>;
  },
  ctx: z.RefinementCtx
): void {
  const customRefs = data.customSections.map((s) => customSectionRef(s.id));
  const customRefSet = new Set(customRefs);

  if (customRefSet.size !== data.customSections.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['customSections'],
      message: 'Custom sections must have unique IDs',
    });
  }

  const seenOrder = new Set<string>();
  data.sectionOrder.forEach((entry, idx) => {
    if (entry.startsWith(CUSTOM_INDEX_PREFIX)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sectionOrder', idx],
        message: `Unresolved section placeholder "${entry}" is not allowed in stored ResumeData`,
      });
      return;
    }

    if (seenOrder.has(entry)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sectionOrder', idx],
        message: `Duplicate sectionOrder entry "${entry}"`,
      });
    }
    seenOrder.add(entry);

    if (!isCoreSectionKey(entry) && !customRefSet.has(entry)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sectionOrder', idx],
        message: `Invalid sectionOrder reference "${entry}"`,
      });
    }
  });

  // Require sectionOrder to include every existing core and custom section exactly once
  for (const coreKey of CORE_SECTION_KEYS) {
    if (!seenOrder.has(coreKey)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sectionOrder'],
        message: `sectionOrder is missing required core section "${coreKey}"`,
      });
    }
  }
  for (const ref of customRefs) {
    if (!seenOrder.has(ref)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sectionOrder'],
        message: `sectionOrder is missing custom section "${ref}"`,
      });
    }
  }

  for (const key of Object.keys(data.visibleSections)) {
    if (key.startsWith(CUSTOM_INDEX_PREFIX)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['visibleSections', key],
        message: `Unresolved placeholder "${key}" is not allowed in stored visibleSections`,
      });
      continue;
    }
    if (!isCoreSectionKey(key) && !customRefSet.has(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['visibleSections', key],
        message: `Invalid visibleSections key "${key}"`,
      });
    }
  }
}

export const resumeDataSchema = z
  .object({
    schemaVersion: z.literal(2).default(2),
    personalInfo: personalInfoSchema,
    summary: z.string().default(''),
    links: z.array(storedLinkItemSchema).default([]),
    experience: z.array(storedExperienceItemSchema).default([]),
    education: z.array(storedEducationItemSchema).default([]),
    projects: z.array(storedProjectItemSchema).default([]),
    skillCategories: z.array(storedSkillCategorySchema).default([]),
    certifications: z.array(storedCertificationItemSchema).default([]),
    achievements: z.array(storedAchievementItemSchema).default([]),
    publications: z.array(storedPublicationItemSchema).default([]),
    customSections: z.array(storedCustomSectionSchema).default([]),
    sectionOrder: z.array(z.string()).default([...CORE_SECTION_KEYS]),
    visibleSections: z.record(z.string(), z.boolean()).default({}),
  })
  .superRefine(validateSectionOrderingAndVisibility);

// ============================================================================
// CLIENT CREATE INPUT SCHEMAS (IDs are strictly rejected)
// ============================================================================

export const createLinkInputSchema = storedLinkItemSchema.omit({ id: true }).strict();
export const createExperienceInputSchema = storedExperienceItemSchema
  .omit({ id: true })
  .extend({
    isCurrent: z.boolean().optional(),
    highlights: z.array(z.string()).optional(),
    technologies: z.array(z.string()).optional(),
  })
  .strict();
export const createEducationInputSchema = storedEducationItemSchema
  .omit({ id: true })
  .extend({
    isCurrent: z.boolean().optional(),
    honors: z.array(z.string()).optional(),
    coursework: z.array(z.string()).optional(),
  })
  .strict();
export const createProjectInputSchema = storedProjectItemSchema
  .omit({ id: true })
  .extend({
    isCurrent: z.boolean().optional(),
    highlights: z.array(z.string()).optional(),
    technologies: z.array(z.string()).optional(),
    metrics: z.array(z.string()).optional(),
  })
  .strict();
export const createSkillItemInputSchema = storedSkillItemSchema.omit({ id: true }).strict();
export const createSkillCategoryInputSchema = z
  .object({
    category: z.string().min(1, 'Category name is required'),
    skills: z.array(createSkillItemInputSchema).optional(),
  })
  .strict();
export const createCertificationInputSchema = storedCertificationItemSchema.omit({ id: true }).strict();
export const createAchievementInputSchema = storedAchievementItemSchema.omit({ id: true }).strict();
export const createPublicationInputSchema = storedPublicationItemSchema
  .omit({ id: true })
  .extend({
    authors: z.array(z.string()).optional(),
  })
  .strict();
export const createCustomEntryInputSchema = storedCustomEntryItemSchema
  .omit({ id: true, links: true })
  .extend({
    highlights: z.array(z.string()).optional(),
    technologies: z.array(z.string()).optional(),
    links: z.array(createLinkInputSchema).optional(),
  })
  .strict();
export const createCustomSectionInputSchema = z
  .object({
    title: z.string().min(1, 'Custom section title is required'),
    entries: z.array(createCustomEntryInputSchema).optional(),
  })
  .strict();

export const createResumeDataInputSchema = z
  .object({
    personalInfo: personalInfoSchema.strict(),
    summary: z.string().optional(),
    links: z.array(createLinkInputSchema).optional(),
    experience: z.array(createExperienceInputSchema).optional(),
    education: z.array(createEducationInputSchema).optional(),
    projects: z.array(createProjectInputSchema).optional(),
    skillCategories: z.array(createSkillCategoryInputSchema).optional(),
    certifications: z.array(createCertificationInputSchema).optional(),
    achievements: z.array(createAchievementInputSchema).optional(),
    publications: z.array(createPublicationInputSchema).optional(),
    customSections: z.array(createCustomSectionInputSchema).optional(),
    sectionOrder: z.array(z.string()).optional(),
    visibleSections: z.record(z.string(), z.boolean()).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const customCount = data.customSections?.length ?? 0;

    const isValidCreateRef = (key: string): boolean => {
      if (isCoreSectionKey(key)) return true;
      const idx = parseCustomIndexPlaceholder(key);
      return idx !== null && !Number.isNaN(idx) && idx >= 0 && idx < customCount;
    };

    if (data.sectionOrder) {
      const seen = new Set<string>();
      data.sectionOrder.forEach((entry, idx) => {
        if (seen.has(entry)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sectionOrder', idx],
            message: `Duplicate sectionOrder entry "${entry}"`,
          });
        }
        seen.add(entry);
        if (!isValidCreateRef(entry)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sectionOrder', idx],
            message: `Invalid create sectionOrder reference "${entry}"`,
          });
        }
      });

      for (const coreKey of CORE_SECTION_KEYS) {
        if (!seen.has(coreKey)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sectionOrder'],
            message: `sectionOrder is missing required core section "${coreKey}"`,
          });
        }
      }
      for (let i = 0; i < customCount; i++) {
        const ref = `${CUSTOM_INDEX_PREFIX}${i}`;
        if (!seen.has(ref)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sectionOrder'],
            message: `sectionOrder is missing custom section placeholder "${ref}"`,
          });
        }
      }
    }

    if (data.visibleSections) {
      for (const key of Object.keys(data.visibleSections)) {
        if (!isValidCreateRef(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['visibleSections', key],
            message: `Invalid create visibleSections key "${key}"`,
          });
        }
      }
    }
  });

export const createResumeRequestSchema = z
  .object({
    title: z.string().min(1, 'Resume title is required').max(255),
    data: createResumeDataInputSchema,
    initialCommitMessage: z.string().min(1).max(500).optional(),
  })
  .strict();

// ============================================================================
// CLIENT UPDATE INPUT SCHEMAS (IDs optional per entity)
// ============================================================================

export const updateLinkInputSchema = storedLinkItemSchema
  .omit({ id: true })
  .partial()
  .extend({ id: z.string().optional() })
  .strict();

export const updateExperienceInputSchema = storedExperienceItemSchema
  .omit({ id: true })
  .partial()
  .extend({ id: z.string().optional() })
  .strict();

export const updateEducationInputSchema = storedEducationItemSchema
  .omit({ id: true })
  .partial()
  .extend({ id: z.string().optional() })
  .strict();

export const updateProjectInputSchema = storedProjectItemSchema
  .omit({ id: true })
  .partial()
  .extend({ id: z.string().optional() })
  .strict();

export const updateSkillItemInputSchema = storedSkillItemSchema
  .omit({ id: true })
  .partial()
  .extend({
    id: z.string().optional(),
    level: z.union([skillLevelSchema, z.null()]).optional(),
  })
  .strict();

export const updateSkillCategoryInputSchema = z
  .object({
    id: z.string().optional(),
    category: z.string().min(1).optional(),
    skills: z.array(updateSkillItemInputSchema).optional(),
  })
  .strict();

export const updateCertificationInputSchema = storedCertificationItemSchema
  .omit({ id: true })
  .partial()
  .extend({ id: z.string().optional() })
  .strict();

export const updateAchievementInputSchema = storedAchievementItemSchema
  .omit({ id: true })
  .partial()
  .extend({ id: z.string().optional() })
  .strict();

export const updatePublicationInputSchema = storedPublicationItemSchema
  .omit({ id: true })
  .partial()
  .extend({ id: z.string().optional() })
  .strict();

export const updateCustomEntryInputSchema = storedCustomEntryItemSchema
  .omit({ id: true, links: true })
  .partial()
  .extend({
    id: z.string().optional(),
    links: z.array(updateLinkInputSchema).optional(),
  })
  .strict();

export const updateCustomSectionInputSchema = z
  .object({
    id: z.string().optional(),
    title: z.string().min(1).optional(),
    entries: z.array(updateCustomEntryInputSchema).optional(),
  })
  .strict();

export const updateResumeDataInputSchema = z
  .object({
    personalInfo: personalInfoSchema.partial().strict().optional(),
    summary: z.string().optional(),
    links: z.array(updateLinkInputSchema).optional(),
    experience: z.array(updateExperienceInputSchema).optional(),
    education: z.array(updateEducationInputSchema).optional(),
    projects: z.array(updateProjectInputSchema).optional(),
    skillCategories: z.array(updateSkillCategoryInputSchema).optional(),
    certifications: z.array(updateCertificationInputSchema).optional(),
    achievements: z.array(updateAchievementInputSchema).optional(),
    publications: z.array(updatePublicationInputSchema).optional(),
    customSections: z.array(updateCustomSectionInputSchema).optional(),
    sectionOrder: z.array(z.string()).optional(),
    visibleSections: z.record(z.string(), z.boolean()).optional(),
  })
  .strict();

export const MAX_AI_INPUT_TEXT_CHARS = 60_000;

export const structureResumeRequestSchema = z
  .object({
    text: z
      .string()
      .min(1, 'Resume text is required')
      .max(
        MAX_AI_INPUT_TEXT_CHARS,
        `Resume text exceeds maximum allowed length of ${MAX_AI_INPUT_TEXT_CHARS} characters`
      ),
  })
  .strict();

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency-Key must be at least 8 characters')
  .max(128, 'Idempotency-Key must not exceed 128 characters')
  .regex(/^[A-Za-z0-9._:-]+$/, 'Idempotency-Key contains invalid characters');

// ============================================================================
// BACKEND-OWNED ID GENERATION & NORMALIZATION HELPERS
// ============================================================================

export function buildDefaultVisibleSections(customSections: CustomSection[]): Record<string, boolean> {
  const visibility: Record<string, boolean> = {};
  for (const key of CORE_SECTION_KEYS) {
    visibility[key] = true;
  }
  for (const cs of customSections) {
    visibility[customSectionRef(cs.id)] = true;
  }
  return visibility;
}

export function buildDefaultSectionOrder(customSections: CustomSection[]): string[] {
  return [...CORE_SECTION_KEYS, ...customSections.map((cs) => customSectionRef(cs.id))];
}

function resolveSectionPlaceholder(
  key: string,
  newCustomIdsByIndex: string[]
): string {
  const idx = parseCustomIndexPlaceholder(key);
  if (idx === null) return key;
  if (Number.isNaN(idx) || idx < 0 || idx >= newCustomIdsByIndex.length) {
    throw new AppError(
      `Invalid section placeholder "${key}": index out of bounds for newly added custom sections`,
      400
    );
  }
  return customSectionRef(newCustomIdsByIndex[idx]);
}

/**
 * Assigns backend UUIDs to all repeatable sections and entries in a newly created ResumeData structure.
 * Resolves any `custom-index:<n>` placeholders before validating canonical ResumeData.
 */
export function assignResumeDataIds(input: CreateResumeDataInput): ResumeData {
  const customSections: CustomSection[] = (input.customSections ?? []).map((cs) => {
    const validatedCs = createCustomSectionInputSchema.parse(cs);
    return {
      id: randomUUID(),
      title: validatedCs.title,
      entries: (validatedCs.entries ?? []).map((entry) => ({
        ...entry,
        id: randomUUID(),
        highlights: entry.highlights ?? [],
        technologies: entry.technologies ?? [],
        links: (entry.links ?? []).map((l) => ({
          ...l,
          id: randomUUID(),
        })),
      })),
    };
  });

  const newCustomIds = customSections.map((cs) => cs.id);

  const skillCategories: SkillCategory[] = (input.skillCategories ?? []).map((cat) => {
    const validatedCat = createSkillCategoryInputSchema.parse(cat);
    return {
      id: randomUUID(),
      category: validatedCat.category,
      skills: (validatedCat.skills ?? []).map((s) => ({
        id: randomUUID(),
        name: s.name,
        ...(s.level !== undefined ? { level: s.level } : {}),
      })),
    };
  });

  const sectionOrder = input.sectionOrder
    ? input.sectionOrder.map((entry) => resolveSectionPlaceholder(entry, newCustomIds))
    : buildDefaultSectionOrder(customSections);

  const resolvedVisibleInput: Record<string, boolean> = {};
  if (input.visibleSections) {
    for (const [k, v] of Object.entries(input.visibleSections)) {
      resolvedVisibleInput[resolveSectionPlaceholder(k, newCustomIds)] = v;
    }
  }

  const visibleSections = {
    ...buildDefaultVisibleSections(customSections),
    ...resolvedVisibleInput,
  };

  return resumeDataSchema.parse({
    schemaVersion: 2,
    personalInfo: { ...input.personalInfo },
    summary: input.summary ?? '',
    links: (input.links ?? []).map((item) => ({
      ...item,
      id: randomUUID(),
    })),
    experience: (input.experience ?? []).map((item) => ({
      ...item,
      id: randomUUID(),
      isCurrent: item.isCurrent ?? false,
      highlights: item.highlights ?? [],
      technologies: item.technologies ?? [],
    })),
    education: (input.education ?? []).map((item) => ({
      ...item,
      id: randomUUID(),
      isCurrent: item.isCurrent ?? false,
      honors: item.honors ?? [],
      coursework: item.coursework ?? [],
    })),
    projects: (input.projects ?? []).map((item) => ({
      ...item,
      id: randomUUID(),
      isCurrent: item.isCurrent ?? false,
      highlights: item.highlights ?? [],
      technologies: item.technologies ?? [],
      metrics: item.metrics ?? [],
    })),
    skillCategories,
    certifications: (input.certifications ?? []).map((item) => ({
      ...item,
      id: randomUUID(),
    })),
    achievements: (input.achievements ?? []).map((item) => ({
      ...item,
      id: randomUUID(),
    })),
    publications: (input.publications ?? []).map((item) => ({
      ...item,
      id: randomUUID(),
      authors: item.authors ?? [],
    })),
    customSections,
    sectionOrder,
    visibleSections,
  });
}

export type EntityIdFactory = (pathKey: string) => string;

/**
 * Generates deterministic RFC-4122-shaped UUIDs seeded by `(resumeId, branchId, baseCommitId)`
 * and collection path so draft-recovery preview and commit assign identical IDs to unsaved additions.
 */
export function createDeterministicUuidFactory(seed: string): EntityIdFactory {
  return (pathKey: string): string => {
    const hash = createHash('sha256').update(`${seed}:${pathKey}`).digest();
    const bytes = Buffer.from(hash.subarray(0, 16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  };
}

function mapCollectionById<T extends { id?: string }, R extends { id: string }>(
  updatedItems: T[] | undefined,
  existingItems: R[],
  updateItem: (existing: R, item: Omit<T, 'id'>, index: number) => R,
  createItem: (item: Omit<T, 'id'>, index: number) => R
): R[] {
  if (!updatedItems) return existingItems;
  return updatedItems.map((item, idx) => {
    if (item.id) {
      const found = existingItems.find((e) => e.id === item.id);
      if (!found) {
        throw new AppError(
          `Entity with id "${item.id}" does not exist in the resume. Omit the id to add a new entity.`,
          400
        );
      }
      const { id: _providedId, ...rest } = item;
      return updateItem(found, rest as Omit<T, 'id'>, idx);
    }
    const { id: _omittedId, ...rest } = item;
    return createItem(rest as Omit<T, 'id'>, idx);
  });
}

/**
 * Merges client updates into an existing ResumeData snapshot while strictly preserving
 * existing backend UUIDs, rejecting missing required fields on newly added items,
 * resolving any `custom-index:<n>` placeholders for newly created custom sections,
 * and validating complete sectionOrder integrity.
 */
export function normalizeResumeDataForUpdate(
  update: UpdateResumeDataInput,
  existing: ResumeData,
  idFactory: EntityIdFactory = () => randomUUID()
): ResumeData {
  const newlyCreatedCustomIds: string[] = [];

  const customSections = mapCollectionById(
    update.customSections,
    existing.customSections,
    (foundSection, item, csIdx) => ({
      id: foundSection.id,
      title: item.title ?? foundSection.title,
      entries: mapCollectionById(
        item.entries,
        foundSection.entries,
        (foundEntry, entryUpdate, eIdx) => ({
          ...foundEntry,
          ...entryUpdate,
          id: foundEntry.id,
          highlights: entryUpdate.highlights ?? foundEntry.highlights,
          technologies: entryUpdate.technologies ?? foundEntry.technologies,
          links: mapCollectionById(
            entryUpdate.links,
            foundEntry.links,
            (foundLink, linkUpdate) => ({ ...foundLink, ...linkUpdate, id: foundLink.id }),
            (newLink, lIdx) => {
              const validated = createLinkInputSchema.parse(newLink);
              return {
                id: idFactory(`customSections[${csIdx}].entries[${eIdx}].links[${lIdx}]`),
                ...validated,
              };
            }
          ),
        }),
        (newEntry, eIdx) => {
          const validated = createCustomEntryInputSchema.parse(newEntry);
          return {
            id: idFactory(`customSections[${csIdx}].entries[${eIdx}]`),
            title: validated.title,
            subtitle: validated.subtitle,
            description: validated.description,
            date: validated.date,
            startDate: validated.startDate,
            endDate: validated.endDate,
            isCurrent: validated.isCurrent,
            location: validated.location,
            highlights: validated.highlights ?? [],
            technologies: validated.technologies ?? [],
            links: (validated.links ?? []).map((l, lIdx) => ({
              id: idFactory(`customSections[${csIdx}].entries[${eIdx}].links[${lIdx}]`),
              ...l,
            })),
          };
        }
      ),
    }),
    (newSection, csIdx) => {
      const validated = createCustomSectionInputSchema.parse(newSection);
      const id = idFactory(`customSections[${csIdx}]`);
      newlyCreatedCustomIds.push(id);
      return {
        id,
        title: validated.title,
        entries: (validated.entries ?? []).map((entry, eIdx) => ({
          id: idFactory(`customSections[${csIdx}].entries[${eIdx}]`),
          title: entry.title,
          subtitle: entry.subtitle,
          description: entry.description,
          date: entry.date,
          startDate: entry.startDate,
          endDate: entry.endDate,
          isCurrent: entry.isCurrent,
          location: entry.location,
          highlights: entry.highlights ?? [],
          technologies: entry.technologies ?? [],
          links: (entry.links ?? []).map((l, lIdx) => ({
            id: idFactory(`customSections[${csIdx}].entries[${eIdx}].links[${lIdx}]`),
            ...l,
          })),
        })),
      };
    }
  );

  const skillCategories = mapCollectionById(
    update.skillCategories,
    existing.skillCategories,
    (foundCat, catUpdate, catIdx) => ({
      id: foundCat.id,
      category: catUpdate.category ?? foundCat.category,
      skills: mapCollectionById(
        catUpdate.skills,
        foundCat.skills,
        (foundSkill, skillUpdate) => {
          const nextSkill: SkillItem = {
            id: foundSkill.id,
            name: skillUpdate.name ?? foundSkill.name,
          };
          const resolvedLevel =
            skillUpdate.level === null ? undefined : (skillUpdate.level ?? foundSkill.level);
          if (resolvedLevel !== undefined) {
            nextSkill.level = resolvedLevel;
          }
          return nextSkill;
        },
        (newSkill, sIdx) => {
          const validated = createSkillItemInputSchema.parse(newSkill);
          return {
            id: idFactory(`skillCategories[${catIdx}].skills[${sIdx}]`),
            name: validated.name,
            ...(validated.level !== undefined ? { level: validated.level } : {}),
          };
        }
      ),
    }),
    (newCat, catIdx) => {
      const validated = createSkillCategoryInputSchema.parse(newCat);
      return {
        id: idFactory(`skillCategories[${catIdx}]`),
        category: validated.category,
        skills: (validated.skills ?? []).map((s, sIdx) => ({
          id: idFactory(`skillCategories[${catIdx}].skills[${sIdx}]`),
          name: s.name,
          ...(s.level !== undefined ? { level: s.level } : {}),
        })),
      };
    }
  );

  const validCustomRefs = new Set(customSections.map((cs) => customSectionRef(cs.id)));

  // Assign custom-section IDs before validating sectionOrder references
  let sectionOrder: string[];
  if (update.sectionOrder) {
    sectionOrder = update.sectionOrder.map((entry) =>
      resolveSectionPlaceholder(entry, newlyCreatedCustomIds)
    );
  } else {
    // Preserve existing section ordering, prune deleted custom sections, and append newly added ones
    const preserved = existing.sectionOrder.filter(
      (key) => isCoreSectionKey(key) || validCustomRefs.has(key)
    );
    const missingCore = CORE_SECTION_KEYS.filter((k) => !preserved.includes(k));
    const addedCustomRefs = customSections
      .map((cs) => customSectionRef(cs.id))
      .filter((ref) => !preserved.includes(ref));
    sectionOrder = [...preserved, ...missingCore, ...addedCustomRefs];
  }

  // Keep visibleSections independent of sectionOrder
  const visibleSections: Record<string, boolean> = {};
  if (update.visibleSections) {
    for (const [k, v] of Object.entries(update.visibleSections)) {
      visibleSections[resolveSectionPlaceholder(k, newlyCreatedCustomIds)] = v;
    }
  } else {
    for (const [k, v] of Object.entries(existing.visibleSections)) {
      if (isCoreSectionKey(k) || validCustomRefs.has(k)) {
        visibleSections[k] = v;
      }
    }
    for (const ref of validCustomRefs) {
      if (visibleSections[ref] === undefined) {
        visibleSections[ref] = true;
      }
    }
  }

  return resumeDataSchema.parse({
    schemaVersion: 2,
    personalInfo: update.personalInfo
      ? { ...existing.personalInfo, ...update.personalInfo }
      : existing.personalInfo,
    summary: update.summary !== undefined ? update.summary : existing.summary,
    links: mapCollectionById(
      update.links,
      existing.links,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item, idx) => {
        const validated = createLinkInputSchema.parse(item);
        return { id: idFactory(`links[${idx}]`), ...validated };
      }
    ),
    experience: mapCollectionById(
      update.experience,
      existing.experience,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item, idx) => {
        const validated = createExperienceInputSchema.parse(item);
        return {
          id: idFactory(`experience[${idx}]`),
          company: validated.company,
          position: validated.position,
          location: validated.location,
          startDate: validated.startDate,
          endDate: validated.endDate,
          isCurrent: validated.isCurrent ?? false,
          description: validated.description,
          highlights: validated.highlights ?? [],
          technologies: validated.technologies ?? [],
        };
      }
    ),
    education: mapCollectionById(
      update.education,
      existing.education,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item, idx) => {
        const validated = createEducationInputSchema.parse(item);
        return {
          id: idFactory(`education[${idx}]`),
          institution: validated.institution,
          degree: validated.degree,
          fieldOfStudy: validated.fieldOfStudy,
          location: validated.location,
          startDate: validated.startDate,
          endDate: validated.endDate,
          isCurrent: validated.isCurrent ?? false,
          grade: validated.grade,
          description: validated.description,
          honors: validated.honors ?? [],
          coursework: validated.coursework ?? [],
        };
      }
    ),
    projects: mapCollectionById(
      update.projects,
      existing.projects,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item, idx) => {
        const validated = createProjectInputSchema.parse(item);
        return {
          id: idFactory(`projects[${idx}]`),
          name: validated.name,
          tagline: validated.tagline,
          role: validated.role,
          url: validated.url,
          githubUrl: validated.githubUrl,
          startDate: validated.startDate,
          endDate: validated.endDate,
          isCurrent: validated.isCurrent ?? false,
          description: validated.description,
          highlights: validated.highlights ?? [],
          technologies: validated.technologies ?? [],
          metrics: validated.metrics ?? [],
        };
      }
    ),
    skillCategories,
    certifications: mapCollectionById(
      update.certifications,
      existing.certifications,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item, idx) => {
        const validated = createCertificationInputSchema.parse(item);
        return { id: idFactory(`certifications[${idx}]`), ...validated };
      }
    ),
    achievements: mapCollectionById(
      update.achievements,
      existing.achievements,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item, idx) => {
        const validated = createAchievementInputSchema.parse(item);
        return { id: idFactory(`achievements[${idx}]`), ...validated };
      }
    ),
    publications: mapCollectionById(
      update.publications,
      existing.publications,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item, idx) => {
        const validated = createPublicationInputSchema.parse(item);
        return {
          id: idFactory(`publications[${idx}]`),
          title: validated.title,
          publisher: validated.publisher,
          date: validated.date,
          url: validated.url,
          authors: validated.authors ?? [],
        };
      }
    ),
    customSections,
    sectionOrder,
    visibleSections,
  });
}

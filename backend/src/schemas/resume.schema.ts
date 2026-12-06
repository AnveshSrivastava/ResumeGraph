import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import {
  CORE_SECTION_KEYS,
  CreateResumeDataInput,
  CustomSection,
  ResumeData,
  SkillCategory,
  UpdateResumeDataInput,
} from '../types/resume';
import { AppError } from '../middlewares/errorHandler';

const CUSTOM_SECTION_PREFIX = 'custom:';

export function customSectionRef(id: string): string {
  return `${CUSTOM_SECTION_PREFIX}${id}`;
}

export function isCoreSectionKey(key: string): boolean {
  return (CORE_SECTION_KEYS as readonly string[]).includes(key);
}

// ============================================================================
// STORED CONTRACT SCHEMAS (Requires valid, non-empty entity IDs)
// ============================================================================

export const storedIdSchema = z
  .string()
  .min(1, 'Entity ID must be a non-empty string');

export const skillLevelSchema = z.enum(['Expert', 'Proficient', 'Familiar']);

export const personalInfoSchema = z.object({
  fullName: z.string().min(1, 'Full name is required'),
  headline: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  location: z.string().optional(),
});

export const storedLinkItemSchema = z.object({
  id: storedIdSchema,
  label: z.string().min(1, 'Link label is required'),
  url: z.string().min(1, 'URL is required'),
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
  url: z.string().optional(),
  githubUrl: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isCurrent: z.boolean().default(false),
  description: z.string().optional(),
  highlights: z.array(z.string()).default([]),
  technologies: z.array(z.string()).default([]),
  metrics: z.array(z.string()).default([]),
});

export const storedSkillItemSchema = z.object({
  id: storedIdSchema,
  name: z.string().min(1, 'Skill name is required'),
  level: skillLevelSchema.optional(),
});

export const storedSkillCategorySchema = z.object({
  id: storedIdSchema,
  category: z.string().min(1, 'Category name is required'),
  skills: z.array(storedSkillItemSchema).default([]),
});

export const storedCertificationItemSchema = z.object({
  id: storedIdSchema,
  name: z.string().min(1, 'Certification name is required'),
  issuer: z.string().optional(),
  issueDate: z.string().optional(),
  expiryDate: z.string().optional(),
  url: z.string().optional(),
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
  url: z.string().optional(),
  authors: z.array(z.string()).default([]),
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
  const customIds = new Set(data.customSections.map((s) => customSectionRef(s.id)));

  // Reject duplicate custom section IDs
  if (customIds.size !== data.customSections.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['customSections'],
      message: 'Custom sections must have unique IDs',
    });
  }

  const seenOrder = new Set<string>();
  data.sectionOrder.forEach((entry, idx) => {
    if (seenOrder.has(entry)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sectionOrder', idx],
        message: `Duplicate sectionOrder entry "${entry}"`,
      });
    }
    seenOrder.add(entry);

    if (!isCoreSectionKey(entry) && !customIds.has(entry)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sectionOrder', idx],
        message: `Invalid sectionOrder reference "${entry}"`,
      });
    }
  });

  for (const key of Object.keys(data.visibleSections)) {
    if (!isCoreSectionKey(key) && !customIds.has(key)) {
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
    skills: z.array(storedSkillCategorySchema).default([]),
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
    skills: z.array(createSkillCategoryInputSchema).optional(),
    certifications: z.array(createCertificationInputSchema).optional(),
    achievements: z.array(createAchievementInputSchema).optional(),
    publications: z.array(createPublicationInputSchema).optional(),
    customSections: z.array(createCustomSectionInputSchema).optional(),
    sectionOrder: z.array(z.string()).optional(),
    visibleSections: z.record(z.string(), z.boolean()).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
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
        if (!isCoreSectionKey(entry)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['sectionOrder', idx],
            message: `Create input sectionOrder may only reference core section keys; invalid entry "${entry}"`,
          });
        }
      });
    }
    if (data.visibleSections) {
      for (const key of Object.keys(data.visibleSections)) {
        if (!isCoreSectionKey(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['visibleSections', key],
            message: `Create input visibleSections may only reference core section keys; invalid key "${key}"`,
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
  .extend({ id: z.string().optional() })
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
    skills: z.array(updateSkillCategoryInputSchema).optional(),
    certifications: z.array(updateCertificationInputSchema).optional(),
    achievements: z.array(updateAchievementInputSchema).optional(),
    publications: z.array(updatePublicationInputSchema).optional(),
    customSections: z.array(updateCustomSectionInputSchema).optional(),
    sectionOrder: z.array(z.string()).optional(),
    visibleSections: z.record(z.string(), z.boolean()).optional(),
  })
  .strict();

export const structureResumeRequestSchema = z
  .object({
    text: z.string().min(1, 'Resume text is required'),
  })
  .strict();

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

/**
 * Assigns backend UUIDs to all repeatable sections and entries in a newly created ResumeData structure.
 */
export function assignResumeDataIds(input: CreateResumeDataInput): ResumeData {
  const customSections: CustomSection[] = (input.customSections ?? []).map((cs) => ({
    id: randomUUID(),
    title: cs.title,
    entries: (cs.entries ?? []).map((entry) => ({
      ...entry,
      id: randomUUID(),
      highlights: entry.highlights ?? [],
      technologies: entry.technologies ?? [],
      links: (entry.links ?? []).map((l) => ({
        ...l,
        id: randomUUID(),
      })),
    })),
  }));

  const skills: SkillCategory[] = (input.skills ?? []).map((cat) => ({
    id: randomUUID(),
    category: cat.category,
    skills: (cat.skills ?? []).map((s) => ({
      id: randomUUID(),
      name: s.name,
      ...(s.level !== undefined ? { level: s.level } : {}),
    })),
  }));

  const defaultOrder = buildDefaultSectionOrder(customSections);
  const customRefs = customSections.map((cs) => customSectionRef(cs.id));
  const sectionOrder = input.sectionOrder
    ? [...input.sectionOrder, ...customRefs.filter((ref) => !input.sectionOrder!.includes(ref))]
    : defaultOrder;

  const visibleSections = {
    ...buildDefaultVisibleSections(customSections),
    ...(input.visibleSections ?? {}),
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
    skills,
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

function mapCollectionById<T extends { id?: string }, R extends { id: string }>(
  updatedItems: T[] | undefined,
  existingItems: R[],
  updateItem: (existing: R, item: Omit<T, 'id'>) => R,
  createItem: (item: Omit<T, 'id'>) => R
): R[] {
  if (!updatedItems) return existingItems;
  return updatedItems.map((item) => {
    if (item.id) {
      const found = existingItems.find((e) => e.id === item.id);
      if (!found) {
        throw new AppError(
          `Entity with id "${item.id}" does not exist in the resume. Omit the id to add a new entity.`,
          400
        );
      }
      const { id: _providedId, ...rest } = item;
      return updateItem(found, rest as Omit<T, 'id'>);
    }
    const { id: _omittedId, ...rest } = item;
    return createItem(rest as Omit<T, 'id'>);
  });
}

/**
 * Merges client updates into an existing ResumeData snapshot while strictly preserving
 * existing backend UUIDs and assigning new UUIDs only to newly added entities.
 */
export function normalizeResumeDataForUpdate(
  update: UpdateResumeDataInput,
  existing: ResumeData
): ResumeData {
  const customSections = mapCollectionById(
    update.customSections,
    existing.customSections,
    (foundSection, item) => ({
      id: foundSection.id,
      title: item.title ?? foundSection.title,
      entries: mapCollectionById(
        item.entries,
        foundSection.entries,
        (foundEntry, entryUpdate) => ({
          ...foundEntry,
          ...entryUpdate,
          id: foundEntry.id,
          highlights: entryUpdate.highlights ?? foundEntry.highlights,
          technologies: entryUpdate.technologies ?? foundEntry.technologies,
          links: mapCollectionById(
            entryUpdate.links,
            foundEntry.links,
            (foundLink, linkUpdate) => ({ ...foundLink, ...linkUpdate, id: foundLink.id }),
            (newLink) => ({ id: randomUUID(), label: newLink.label ?? '', url: newLink.url ?? '' })
          ),
        }),
        (newEntry) => ({
          id: randomUUID(),
          title: newEntry.title ?? '',
          subtitle: newEntry.subtitle,
          description: newEntry.description,
          date: newEntry.date,
          startDate: newEntry.startDate,
          endDate: newEntry.endDate,
          isCurrent: newEntry.isCurrent,
          location: newEntry.location,
          highlights: newEntry.highlights ?? [],
          technologies: newEntry.technologies ?? [],
          links: (newEntry.links ?? []).map((l) => ({
            id: randomUUID(),
            label: l.label ?? '',
            url: l.url ?? '',
          })),
        })
      ),
    }),
    (newSection) => ({
      id: randomUUID(),
      title: newSection.title ?? 'Custom Section',
      entries: (newSection.entries ?? []).map((entry) => ({
        id: randomUUID(),
        title: entry.title ?? '',
        subtitle: entry.subtitle,
        description: entry.description,
        date: entry.date,
        startDate: entry.startDate,
        endDate: entry.endDate,
        isCurrent: entry.isCurrent,
        location: entry.location,
        highlights: entry.highlights ?? [],
        technologies: entry.technologies ?? [],
        links: (entry.links ?? []).map((l) => ({
          id: randomUUID(),
          label: l.label ?? '',
          url: l.url ?? '',
        })),
      })),
    })
  );

  const skills = mapCollectionById(
    update.skills,
    existing.skills,
    (foundCat, catUpdate) => ({
      id: foundCat.id,
      category: catUpdate.category ?? foundCat.category,
      skills: mapCollectionById(
        catUpdate.skills,
        foundCat.skills,
        (foundSkill, skillUpdate) => ({
          ...foundSkill,
          ...skillUpdate,
          id: foundSkill.id,
        }),
        (newSkill) => ({
          id: randomUUID(),
          name: newSkill.name ?? '',
          ...(newSkill.level !== undefined ? { level: newSkill.level } : {}),
        })
      ),
    }),
    (newCat) => ({
      id: randomUUID(),
      category: newCat.category ?? 'General',
      skills: (newCat.skills ?? []).map((s) => ({
        id: randomUUID(),
        name: s.name ?? '',
        ...(s.level !== undefined ? { level: s.level } : {}),
      })),
    })
  );

  const validCustomRefs = new Set(customSections.map((cs) => customSectionRef(cs.id)));

  // Keep existing sectionOrder (filtering deleted custom sections, appending newly added custom sections)
  let sectionOrder: string[];
  if (update.sectionOrder) {
    sectionOrder = [
      ...update.sectionOrder,
      ...customSections
        .map((cs) => customSectionRef(cs.id))
        .filter((ref) => !update.sectionOrder!.includes(ref)),
    ];
  } else {
    const preserved = existing.sectionOrder.filter(
      (key) => isCoreSectionKey(key) || validCustomRefs.has(key)
    );
    const addedRefs = customSections
      .map((cs) => customSectionRef(cs.id))
      .filter((ref) => !preserved.includes(ref));
    sectionOrder = [...preserved, ...addedRefs];
  }

  // Prune deleted custom section keys from visibleSections and default newly added custom sections to true
  const baseVisibility = update.visibleSections ?? existing.visibleSections;
  const visibleSections: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(baseVisibility)) {
    if (isCoreSectionKey(k) || validCustomRefs.has(k)) {
      visibleSections[k] = v;
    }
  }
  for (const ref of validCustomRefs) {
    if (visibleSections[ref] === undefined) {
      visibleSections[ref] = true;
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
      (item) => ({ id: randomUUID(), label: item.label ?? '', url: item.url ?? '' })
    ),
    experience: mapCollectionById(
      update.experience,
      existing.experience,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item) => ({
        id: randomUUID(),
        company: item.company ?? '',
        position: item.position ?? '',
        location: item.location,
        startDate: item.startDate,
        endDate: item.endDate,
        isCurrent: item.isCurrent ?? false,
        description: item.description,
        highlights: item.highlights ?? [],
        technologies: item.technologies ?? [],
      })
    ),
    education: mapCollectionById(
      update.education,
      existing.education,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item) => ({
        id: randomUUID(),
        institution: item.institution ?? '',
        degree: item.degree,
        fieldOfStudy: item.fieldOfStudy,
        location: item.location,
        startDate: item.startDate,
        endDate: item.endDate,
        isCurrent: item.isCurrent ?? false,
        grade: item.grade,
        description: item.description,
        honors: item.honors ?? [],
        coursework: item.coursework ?? [],
      })
    ),
    projects: mapCollectionById(
      update.projects,
      existing.projects,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item) => ({
        id: randomUUID(),
        name: item.name ?? '',
        tagline: item.tagline,
        role: item.role,
        url: item.url,
        githubUrl: item.githubUrl,
        startDate: item.startDate,
        endDate: item.endDate,
        isCurrent: item.isCurrent ?? false,
        description: item.description,
        highlights: item.highlights ?? [],
        technologies: item.technologies ?? [],
        metrics: item.metrics ?? [],
      })
    ),
    skills,
    certifications: mapCollectionById(
      update.certifications,
      existing.certifications,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item) => ({
        id: randomUUID(),
        name: item.name ?? '',
        issuer: item.issuer,
        issueDate: item.issueDate,
        expiryDate: item.expiryDate,
        url: item.url,
        credentialId: item.credentialId,
      })
    ),
    achievements: mapCollectionById(
      update.achievements,
      existing.achievements,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item) => ({
        id: randomUUID(),
        title: item.title ?? '',
        issuer: item.issuer,
        date: item.date,
        description: item.description,
        metric: item.metric,
      })
    ),
    publications: mapCollectionById(
      update.publications,
      existing.publications,
      (found, rest) => ({ ...found, ...rest, id: found.id }),
      (item) => ({
        id: randomUUID(),
        title: item.title ?? '',
        publisher: item.publisher,
        date: item.date,
        url: item.url,
        authors: item.authors ?? [],
      })
    ),
    customSections,
    sectionOrder,
    visibleSections,
  });
}

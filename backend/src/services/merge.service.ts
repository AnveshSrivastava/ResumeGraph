import { z } from 'zod';
import { AppError } from '../middlewares/errorHandler';
import {
  CORE_SECTION_KEYS,
  CustomSection,
  MergeAutoAction,
  MergeConflictDescriptor,
  MergeResolution,
  ResumeData,
  SkillCategory,
} from '../types/resume';
import {
  customSectionRef,
  isCoreSectionKey,
  personalInfoSchema,
  resumeDataSchema,
  skillLevelSchema,
  storedAchievementItemSchema,
  storedCertificationItemSchema,
  storedCustomEntryItemSchema,
  storedCustomSectionSchema,
  storedEducationItemSchema,
  storedExperienceItemSchema,
  storedLinkItemSchema,
  storedProjectItemSchema,
  storedSkillCategorySchema,
  storedSkillItemSchema,
} from '../schemas/resume.schema';

const START_MARKER = '__START__';
const END_MARKER = '__END__';

const STRICT_ENTITY_SCHEMAS: Record<
  NonNullable<MergeConflictDescriptor['entitySchemaKey']>,
  z.ZodTypeAny
> = {
  links: storedLinkItemSchema.strict(),
  experience: storedExperienceItemSchema.strict(),
  education: storedEducationItemSchema.strict(),
  projects: storedProjectItemSchema.strict(),
  skillCategories: storedSkillCategorySchema.strict(),
  skills: storedSkillItemSchema.strict(),
  certifications: storedCertificationItemSchema.strict(),
  achievements: storedAchievementItemSchema.strict(),
  publications: storedPublicationItemSchemaStrict(),
  customSections: storedCustomSectionSchema.strict(),
  customEntries: storedCustomEntryItemSchema.strict(),
};

function storedPublicationItemSchemaStrict() {
  return z
    .object({
      id: z.string().min(1),
      title: z.string().min(1, 'Publication title is required'),
      publisher: z.string().optional(),
      date: z.string().optional(),
      url: z.string().optional(),
      authors: z.array(z.string()).default([]),
    })
    .strict();
}

const REQUIRED_SCALAR_FIELD_SCHEMAS: Record<string, z.ZodTypeAny> = {
  'personalInfo.fullName': personalInfoSchema.shape.fullName,
  'experience.company': storedExperienceItemSchema.shape.company,
  'experience.position': storedExperienceItemSchema.shape.position,
  'education.institution': storedEducationItemSchema.shape.institution,
  'projects.name': storedProjectItemSchema.shape.name,
  'skillCategories.category': storedSkillCategorySchema.shape.category,
  'skills.name': storedSkillItemSchema.shape.name,
  'certifications.name': storedCertificationItemSchema.shape.name,
  'achievements.title': storedAchievementItemSchema.shape.title,
  'publications.title': storedPublicationItemSchemaStrict().shape.title,
  'links.label': storedLinkItemSchema.shape.label,
  'links.url': storedLinkItemSchema.shape.url,
  'customSections.title': storedCustomSectionSchema.shape.title,
  'customEntries.title': storedCustomEntryItemSchema.shape.title,
  'skills.level': skillLevelSchema,
};

function normOptStr(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined;
  return value;
}

function normToken(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

function normDedupTokens(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const t = normToken(raw);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, idx) => v === b[idx]);
}

function deepEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, idx) => deepEquals(v, b[idx]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
    const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => keysB.includes(k) && deepEquals(objA[k], objB[k]));
  }
  return false;
}

/**
 * Computes Longest Common Subsequence index pairs `(bIdx, xIdx)` between two string arrays.
 */
function computeLcsPairs(b: string[], x: string[]): Array<{ bIdx: number; xIdx: number }> {
  const n = b.length;
  const m = x.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (b[i] === x[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }
  const pairs: Array<{ bIdx: number; xIdx: number }> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (b[i] === x[j]) {
      pairs.push({ bIdx: i, xIdx: j });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

interface OrderedArrayPlan {
  keptItem: boolean[]; // length b.length
  gaps: string[][]; // length b.length + 1
  touchedSlots: Set<string>;
}

function analyzeOrderedBranch(b: string[], x: string[]): OrderedArrayPlan {
  const pairs = computeLcsPairs(b, x);
  const keptItem = Array<boolean>(b.length).fill(false);
  const gaps: string[][] = Array.from({ length: b.length + 1 }, () => []);
  const touchedSlots = new Set<string>();

  let prevB = -1;
  let prevX = -1;
  const sentinelPairs = [...pairs, { bIdx: b.length, xIdx: x.length }];

  for (const p of sentinelPairs) {
    if (p.bIdx < b.length) {
      keptItem[p.bIdx] = true;
    }
    const inserted = x.slice(prevX + 1, p.xIdx);
    const hasDeletedBetween = p.bIdx - prevB > 1;
    // Anchor gap cleanly to prevB + 1 (immediately after prev matched item)
    const gapSlot = prevB + 1;

    if (hasDeletedBetween) {
      for (let delIdx = prevB + 1; delIdx < p.bIdx; delIdx++) {
        touchedSlots.add(`item:${delIdx}`);
      }
    }
    if (inserted.length > 0) {
      gaps[gapSlot].push(...inserted);
      touchedSlots.add(`gap:${gapSlot}`);
      if (hasDeletedBetween) {
        // An insertion spanning deleted items touches all spanned gaps inside the region
        for (let g = prevB + 1; g <= p.bIdx; g++) {
          touchedSlots.add(`gap:${g}`);
        }
      }
    }

    prevB = p.bIdx;
    prevX = p.xIdx;
  }

  return { keptItem, gaps, touchedSlots };
}

function tryMergeOrderedStringArray(
  b: string[],
  s: string[],
  t: string[]
): { ok: true; value: string[] } | { ok: false } {
  if (arraysEqual(s, t)) return { ok: true, value: [...t] };
  if (arraysEqual(s, b)) return { ok: true, value: [...t] };
  if (arraysEqual(t, b)) return { ok: true, value: [...s] };

  const planS = analyzeOrderedBranch(b, s);
  const planT = analyzeOrderedBranch(b, t);

  // Reject if surviving items were reordered (an item dropped from LCS reappears as an insertion in another gap)
  const deletedInS = b.filter((_, idx) => !planS.keptItem[idx]);
  const insertedInS = planS.gaps.flat();
  if (deletedInS.some((d) => insertedInS.includes(d))) {
    return { ok: false };
  }
  const deletedInT = b.filter((_, idx) => !planT.keptItem[idx]);
  const insertedInT = planT.gaps.flat();
  if (deletedInT.some((d) => insertedInT.includes(d))) {
    return { ok: false };
  }

  // Collision check: no slot may be touched by both source and target differently
  for (const slot of planS.touchedSlots) {
    if (planT.touchedSlots.has(slot)) {
      return { ok: false };
    }
  }

  const out: string[] = [];
  for (let i = 0; i <= b.length; i++) {
    if (planS.gaps[i].length > 0) out.push(...planS.gaps[i]);
    if (planT.gaps[i].length > 0) out.push(...planT.gaps[i]);
    if (i < b.length && planS.keptItem[i] && planT.keptItem[i]) {
      out.push(b[i]);
    }
  }
  return { ok: true, value: out };
}

function mergeUnorderedSetArray(
  b: string[],
  s: string[],
  t: string[]
): { value: string[]; changedFromTarget: boolean } {
  const bNorm = normDedupTokens(b);
  const sNorm = normDedupTokens(s);
  const tNorm = normDedupTokens(t);

  const bSet = new Set(bNorm);
  const sSet = new Set(sNorm);

  const removedInSource = new Set(bNorm.filter((x) => !sSet.has(x)));
  const addedInSource = sNorm.filter((x) => !bSet.has(x));

  const keptFromTarget = tNorm.filter((x) => !removedInSource.has(x));
  const keptSet = new Set(keptFromTarget);
  const additionsToAppend = addedInSource.filter((x) => !keptSet.has(x));

  const value = [...keptFromTarget, ...additionsToAppend];
  return {
    value,
    changedFromTarget: !arraysEqual(value, tNorm) || !arraysEqual(value, t),
  };
}

export class MergeService {
  /**
   * Finds the unique maximal common ancestor (LCA) in the commit DAG.
   * Rejects criss-cross histories with multiple incomparable maximal common ancestors (`AMBIGUOUS_MERGE_BASE`).
   */
  findMergeBase(
    sourceHeadCommitId: string,
    targetHeadCommitId: string,
    parentsByCommit: Map<string, string[]>
  ): {
    lcaCommitId: string;
    alreadyUpToDate: boolean;
    isFastForwardEligible: boolean;
  } {
    const collectAncestors = (startId: string, includeStart: boolean): Set<string> => {
      const visited = new Set<string>();
      const queue: string[] = [];
      if (includeStart) {
        visited.add(startId);
        queue.push(startId);
      } else {
        for (const p of parentsByCommit.get(startId) ?? []) {
          if (!visited.has(p)) {
            visited.add(p);
            queue.push(p);
          }
        }
      }
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const parentId of parentsByCommit.get(cur) ?? []) {
          if (!visited.has(parentId)) {
            visited.add(parentId);
            queue.push(parentId);
          }
        }
      }
      return visited;
    };

    const sourceAncestors = collectAncestors(sourceHeadCommitId, true);
    const targetAncestors = collectAncestors(targetHeadCommitId, true);
    const common = Array.from(sourceAncestors).filter((id) => targetAncestors.has(id));

    if (common.length === 0) {
      throw new AppError(
        'Cannot merge branches with no common ancestor in version history',
        409,
        undefined,
        'NO_COMMON_ANCESTOR'
      );
    }

    const strictAncestorsOfCommon = new Map<string, Set<string>>();
    for (const id of common) {
      strictAncestorsOfCommon.set(id, collectAncestors(id, false));
    }

    const maximal = common.filter(
      (candidate) =>
        !common.some(
          (other) => other !== candidate && strictAncestorsOfCommon.get(other)!.has(candidate)
        )
    );

    if (maximal.length > 1) {
      throw new AppError(
        'Ambiguous merge base detected (multiple incomparable common ancestors in criss-cross history). Resolve manually on a new branch.',
        409,
        { maximalCommonAncestorIds: maximal },
        'AMBIGUOUS_MERGE_BASE'
      );
    }

    const lcaCommitId = maximal[0];
    return {
      lcaCommitId,
      alreadyUpToDate: lcaCommitId === sourceHeadCommitId,
      isFastForwardEligible: lcaCommitId === targetHeadCommitId,
    };
  }

  /**
   * Checks whether `candidateAncestorId` is `targetCommitId` or reachable backwards via `commit_parents`.
   */
  isAncestor(
    candidateAncestorId: string,
    targetCommitId: string,
    parentsByCommit: Map<string, string[]>
  ): boolean {
    if (candidateAncestorId === targetCommitId) return true;
    const visited = new Set<string>([targetCommitId]);
    const queue: string[] = [targetCommitId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const p of parentsByCommit.get(cur) ?? []) {
        if (p === candidateAncestorId) return true;
        if (!visited.has(p)) {
          visited.add(p);
          queue.push(p);
        }
      }
    }
    return false;
  }

  /**
   * Executes a canonical 3-way merge computation over `(base, source, target)` snapshots,
   * optionally guided by `resolutions` during execution or interactive conditional re-preview.
   */
  computeAndMaterialize(
    baseSnapshot: ResumeData,
    sourceSnapshot: ResumeData,
    targetSnapshot: ResumeData,
    resolutions: MergeResolution[] = [],
    options: { requireCompleteResolutions?: boolean } = {}
  ): {
    autoMergedEntities: MergeAutoAction[];
    conflicts: MergeConflictDescriptor[];
    mergedSnapshot: ResumeData;
  } {
    const resolutionMap = new Map<string, MergeResolution>();
    for (const res of resolutions) {
      if (resolutionMap.has(res.conflictId)) {
        throw new AppError(
          `Duplicate resolution provided for conflict "${res.conflictId}"`,
          400,
          undefined,
          'INVALID_MERGE_RESOLUTIONS'
        );
      }
      resolutionMap.set(res.conflictId, res);
    }

    const autoMergedEntities: MergeAutoAction[] = [];
    const conflicts: MergeConflictDescriptor[] = [];

    const resolveConflictValue = <T>(
      descriptor: MergeConflictDescriptor,
      fallbackValue: T,
      validateCustom: (raw: unknown) => T
    ): T => {
      conflicts.push(descriptor);
      const res = resolutionMap.get(descriptor.id);
      if (!res) return fallbackValue;

      if (res.choice === 'source') {
        if (res.customValue !== undefined) {
          throw new AppError(
            `customValue must not be supplied when choice is "source" for conflict "${descriptor.id}"`,
            400,
            undefined,
            'INVALID_CUSTOM_RESOLUTION'
          );
        }
        return structuredClone(descriptor.sourceValue as T);
      }
      if (res.choice === 'target') {
        if (res.customValue !== undefined) {
          throw new AppError(
            `customValue must not be supplied when choice is "target" for conflict "${descriptor.id}"`,
            400,
            undefined,
            'INVALID_CUSTOM_RESOLUTION'
          );
        }
        return structuredClone(descriptor.targetValue as T);
      }
      if (res.choice === 'custom') {
        if (res.customValue === undefined) {
          throw new AppError(
            `customValue is required when choice is "custom" for conflict "${descriptor.id}"`,
            400,
            undefined,
            'INVALID_CUSTOM_RESOLUTION'
          );
        }
        return validateCustom(res.customValue);
      }
      throw new AppError('Invalid resolution choice', 400, undefined, 'INVALID_MERGE_RESOLUTIONS');
    };

    const mergeScalarString = (params: {
      conflictId: string;
      sectionKey: string;
      entityId: string;
      fieldPath: string;
      title: string;
      description: string;
      baseVal: string | undefined;
      sourceVal: string | undefined;
      targetVal: string | undefined;
      required?: boolean;
      conflictType?: MergeConflictDescriptor['type'];
    }): { value: string | undefined; changedFromTarget: boolean } => {
      const nb = normOptStr(params.baseVal);
      const ns = normOptStr(params.sourceVal);
      const nt = normOptStr(params.targetVal);

      if (ns === nt) {
        return { value: params.targetVal, changedFromTarget: false };
      }
      if (ns === nb) {
        return { value: params.targetVal, changedFromTarget: false };
      }
      if (nt === nb) {
        return { value: params.sourceVal, changedFromTarget: true };
      }

      const validator =
        REQUIRED_SCALAR_FIELD_SCHEMAS[params.fieldPath] ??
        (params.required ? z.string().trim().min(1) : z.string());

      const value = resolveConflictValue<string | undefined>(
        {
          id: params.conflictId,
          sectionKey: params.sectionKey,
          entityId: params.entityId,
          fieldPath: params.fieldPath,
          title: params.title,
          type: params.conflictType ?? 'contradictory_field',
          valueKind: params.required ? 'required_string' : 'optional_string',
          description: params.description,
          baseValue: params.baseVal ?? '',
          sourceValue: params.sourceVal ?? '',
          targetValue: params.targetVal ?? '',
        },
        params.targetVal,
        (raw) => {
          const parsed = validator.safeParse(raw);
          if (
            !parsed.success ||
            (params.required &&
              (typeof parsed.data !== 'string' || parsed.data.trim().length === 0))
          ) {
            throw new AppError(
              `Invalid custom value for conflict "${params.conflictId}": ${
                parsed.success ? 'Value cannot be empty or whitespace-only' : parsed.error.issues[0]?.message ?? 'validation failed'
              }`,
              400,
              parsed.success ? undefined : parsed.error.issues,
              'INVALID_CUSTOM_RESOLUTION'
            );
          }
          return typeof parsed.data === 'string' && params.required
            ? parsed.data.trim()
            : (parsed.data as string);
        }
      );

      return { value, changedFromTarget: normOptStr(value) !== nt };
    };

    const mergeScalarBoolean = (params: {
      conflictId: string;
      sectionKey: string;
      entityId: string;
      fieldPath: string;
      title: string;
      description: string;
      baseVal: boolean | undefined;
      sourceVal: boolean | undefined;
      targetVal: boolean | undefined;
      conflictType?: MergeConflictDescriptor['type'];
    }): { value: boolean; changedFromTarget: boolean } => {
      const bBool = Boolean(params.baseVal);
      const sBool = Boolean(params.sourceVal);
      const tBool = Boolean(params.targetVal);

      if (sBool === tBool || sBool === bBool) {
        return { value: tBool, changedFromTarget: false };
      }
      if (tBool === bBool) {
        return { value: sBool, changedFromTarget: true };
      }

      const value = resolveConflictValue<boolean>(
        {
          id: params.conflictId,
          sectionKey: params.sectionKey,
          entityId: params.entityId,
          fieldPath: params.fieldPath,
          title: params.title,
          type: params.conflictType ?? 'contradictory_field',
          valueKind: 'boolean',
          description: params.description,
          baseValue: bBool,
          sourceValue: sBool,
          targetValue: tBool,
        },
        tBool,
        (raw) => {
          const parsed = z.boolean().safeParse(raw);
          if (!parsed.success) {
            throw new AppError(
              `Invalid boolean customValue for conflict "${params.conflictId}"`,
              400,
              parsed.error.issues,
              'INVALID_CUSTOM_RESOLUTION'
            );
          }
          return parsed.data;
        }
      );

      return { value, changedFromTarget: value !== tBool };
    };

    const mergeOrderedStringList = (params: {
      conflictId: string;
      sectionKey: string;
      entityId: string;
      fieldPath: string;
      title: string;
      description: string;
      baseArr: string[];
      sourceArr: string[];
      targetArr: string[];
      strictAuthorsRule?: boolean;
    }): { value: string[]; changedFromTarget: boolean } => {
      const merged = params.strictAuthorsRule
        ? arraysEqual(params.sourceArr, params.targetArr) ||
          arraysEqual(params.sourceArr, params.baseArr)
          ? { ok: true as const, value: [...params.targetArr] }
          : arraysEqual(params.targetArr, params.baseArr)
            ? { ok: true as const, value: [...params.sourceArr] }
            : { ok: false as const }
        : tryMergeOrderedStringArray(params.baseArr, params.sourceArr, params.targetArr);

      if (merged.ok) {
        return {
          value: merged.value,
          changedFromTarget: !arraysEqual(merged.value, params.targetArr),
        };
      }

      const value = resolveConflictValue<string[]>(
        {
          id: params.conflictId,
          sectionKey: params.sectionKey,
          entityId: params.entityId,
          fieldPath: params.fieldPath,
          title: params.title,
          type: 'ordered_list_conflict',
          valueKind: 'string_array',
          description: params.description,
          baseValue: params.baseArr,
          sourceValue: params.sourceArr,
          targetValue: params.targetArr,
        },
        [...params.targetArr],
        (raw) => {
          const parsed = z.array(z.string()).safeParse(raw);
          if (!parsed.success) {
            throw new AppError(
              `Invalid string array customValue for conflict "${params.conflictId}"`,
              400,
              parsed.error.issues,
              'INVALID_CUSTOM_RESOLUTION'
            );
          }
          return parsed.data;
        }
      );

      return { value, changedFromTarget: !arraysEqual(value, params.targetArr) };
    };

    // =========================================================================
    // 1. Personal Info & Executive Summary
    // =========================================================================
    const personalFields: Array<{
      key: keyof ResumeData['personalInfo'];
      label: string;
      required?: boolean;
    }> = [
      { key: 'fullName', label: 'Full Name', required: true },
      { key: 'headline', label: 'Headline / Title' },
      { key: 'email', label: 'Email' },
      { key: 'phone', label: 'Phone' },
      { key: 'location', label: 'Location' },
    ];

    const mergedPersonalInfo = { ...targetSnapshot.personalInfo };
    for (const pf of personalFields) {
      const res = mergeScalarString({
        conflictId: `personalInfo:${pf.key}`,
        sectionKey: 'personalInfo',
        entityId: 'personal-info',
        fieldPath: `personalInfo.${pf.key}`,
        title: `Profile ${pf.label}`,
        description: `Both branches modified "${pf.label}" differently.`,
        baseVal: baseSnapshot.personalInfo[pf.key],
        sourceVal: sourceSnapshot.personalInfo[pf.key],
        targetVal: targetSnapshot.personalInfo[pf.key],
        required: pf.required,
      });
      if (res.value === undefined) {
        delete mergedPersonalInfo[pf.key];
      } else {
        (mergedPersonalInfo as Record<string, string>)[pf.key] = res.value;
      }
      if (res.changedFromTarget) {
        autoMergedEntities.push({
          sectionKey: 'personalInfo',
          entityId: `personalInfo:${pf.key}`,
          title: `Profile ${pf.label}`,
          action: 'non_conflicting_update',
          detail: `Adopted updated ${pf.label} from source`,
        });
      }
    }

    const summaryRes = mergeScalarString({
      conflictId: 'summary:text',
      sectionKey: 'summary',
      entityId: 'summary',
      fieldPath: 'summary',
      title: 'Executive Summary Divergence',
      description: 'Both branches rewrote the executive summary differently.',
      baseVal: baseSnapshot.summary,
      sourceVal: sourceSnapshot.summary,
      targetVal: targetSnapshot.summary,
      conflictType: 'summary_divergence',
    });
    const mergedSummary = summaryRes.value ?? '';
    if (
      normOptStr(sourceSnapshot.summary) !== normOptStr(baseSnapshot.summary) &&
      normOptStr(targetSnapshot.summary) === normOptStr(baseSnapshot.summary)
    ) {
      autoMergedEntities.push({
        sectionKey: 'summary',
        entityId: 'summary',
        title: 'Executive Summary',
        action: 'added_from_source',
        detail: 'Adopted updated summary from source branch.',
      });
    }

    // =========================================================================
    // 2. Deterministic Entity Collection 3-Way Merger + Ordering Engine
    // =========================================================================
    const mergeEntityCollection = <T extends { id: string }>(params: {
      sectionKey: string;
      sectionTitle: string;
      entitySchemaKey: NonNullable<MergeConflictDescriptor['entitySchemaKey']>;
      getTitle: (item: T) => string;
      baseItems: T[];
      sourceItems: T[];
      targetItems: T[];
      mergeExistingEntity: (baseItem: T, sourceItem: T, targetItem: T) => T;
    }): T[] => {
      const bMap = new Map(params.baseItems.map((i) => [i.id, i]));
      const sMap = new Map(params.sourceItems.map((i) => [i.id, i]));
      const tMap = new Map(params.targetItems.map((i) => [i.id, i]));

      const resolvedById = new Map<string, T>();
      const sharedCertainIds = new Set<string>();
      const keptModifyDeleteSource = new Set<string>(); // kept via source (deleted on target)
      const keptModifyDeleteTarget = new Set<string>(); // kept via target (deleted on source)

      // Preserve deterministic traversal over Base order, then Target order, then Source order
      const allIdsInOrder: string[] = [];
      const seenAll = new Set<string>();
      for (const item of [...params.baseItems, ...params.targetItems, ...params.sourceItems]) {
        if (!seenAll.has(item.id)) {
          seenAll.add(item.id);
          allIdsInOrder.push(item.id);
        }
      }

      for (const id of allIdsInOrder) {
        const bItem = bMap.get(id);
        const sItem = sMap.get(id);
        const tItem = tMap.get(id);

        if (!bItem) {
          if (sItem && !tItem) {
            resolvedById.set(id, structuredClone(sItem));
            autoMergedEntities.push({
              sectionKey: params.sectionKey,
              entityId: id,
              title: params.getTitle(sItem),
              action: 'added_from_source',
              detail: `Added "${params.getTitle(sItem)}" from source branch.`,
            });
          } else if (!sItem && tItem) {
            resolvedById.set(id, structuredClone(tItem));
          } else if (sItem && tItem) {
            if (deepEquals(sItem, tItem)) {
              resolvedById.set(id, structuredClone(tItem));
            } else {
              resolvedById.set(id, params.mergeExistingEntity(tItem, sItem, tItem));
            }
          }
          continue;
        }

        // Existed in base
        if (!sItem && !tItem) {
          continue; // deleted in both
        }

        if (!sItem && tItem) {
          // Deleted in source, present in target
          if (deepEquals(tItem, bItem)) {
            autoMergedEntities.push({
              sectionKey: params.sectionKey,
              entityId: id,
              title: params.getTitle(tItem),
              action: 'removed_from_source',
              detail: `Removed "${params.getTitle(tItem)}" as deleted in source branch.`,
            });
            continue;
          }
          // Modify / Delete conflict
          const mdRes = resolveConflictValue<T | null>(
            {
              id: `md:${params.sectionKey}:${id}`,
              sectionKey: params.sectionKey,
              entityId: id,
              fieldPath: `${params.sectionKey}.${id}`,
              title: `Modify vs Delete: ${params.getTitle(tItem)}`,
              type: 'modify_delete_conflict',
              valueKind: 'entity_object',
              entitySchemaKey: params.entitySchemaKey,
              description: `Source deleted "${params.getTitle(tItem)}" while target modified it.`,
              baseValue: bItem,
              sourceValue: null,
              targetValue: tItem,
            },
            tItem, // provisional during unresolved preview
            (raw) => {
              if (raw === null) return null;
              const schema = STRICT_ENTITY_SCHEMAS[params.entitySchemaKey];
              const parsed = schema.safeParse(raw);
              if (!parsed.success || (parsed.data as { id: string }).id !== id) {
                throw new AppError(
                  `Invalid custom entity resolution for conflict "md:${params.sectionKey}:${id}"`,
                  400,
                  parsed.success ? undefined : parsed.error.issues,
                  'INVALID_CUSTOM_RESOLUTION'
                );
              }
              return parsed.data as T;
            }
          );
          if (mdRes !== null) {
            resolvedById.set(id, structuredClone(mdRes));
            keptModifyDeleteTarget.add(id);
          }
          continue;
        }

        if (sItem && !tItem) {
          // Deleted in target, present in source
          if (deepEquals(sItem, bItem)) {
            continue; // kept deleted on target
          }
          const mdRes = resolveConflictValue<T | null>(
            {
              id: `md:${params.sectionKey}:${id}`,
              sectionKey: params.sectionKey,
              entityId: id,
              fieldPath: `${params.sectionKey}.${id}`,
              title: `Modify vs Delete: ${params.getTitle(sItem)}`,
              type: 'modify_delete_conflict',
              valueKind: 'entity_object',
              entitySchemaKey: params.entitySchemaKey,
              description: `Target deleted "${params.getTitle(sItem)}" while source modified it.`,
              baseValue: bItem,
              sourceValue: sItem,
              targetValue: null,
            },
            null,
            (raw) => {
              if (raw === null) return null;
              const schema = STRICT_ENTITY_SCHEMAS[params.entitySchemaKey];
              const parsed = schema.safeParse(raw);
              if (!parsed.success || (parsed.data as { id: string }).id !== id) {
                throw new AppError(
                  `Invalid custom entity resolution for conflict "md:${params.sectionKey}:${id}"`,
                  400,
                  parsed.success ? undefined : parsed.error.issues,
                  'INVALID_CUSTOM_RESOLUTION'
                );
              }
              return parsed.data as T;
            }
          );
          if (mdRes !== null) {
            resolvedById.set(id, structuredClone(mdRes));
            keptModifyDeleteSource.add(id);
          }
          continue;
        }

        // Present in all 3 (bItem && sItem && tItem)
        sharedCertainIds.add(id);
        const mergedEntity = params.mergeExistingEntity(bItem, sItem!, tItem!);
        resolvedById.set(id, mergedEntity);
      }

      // Deterministic Ordering Engine over surviving IDs
      const bShared = params.baseItems.map((i) => i.id).filter((id) => sharedCertainIds.has(id));
      const sShared = params.sourceItems.map((i) => i.id).filter((id) => sharedCertainIds.has(id));
      const tShared = params.targetItems.map((i) => i.id).filter((id) => sharedCertainIds.has(id));

      const sReordered = !arraysEqual(sShared, bShared);
      const tReordered = !arraysEqual(tShared, bShared);

      const allSurvivingIds = Array.from(resolvedById.keys());
      let orderingConflictReason: string | null = null;
      let spine: string[] = bShared;

      if (sReordered && tReordered && !arraysEqual(sShared, tShared)) {
        orderingConflictReason = `Both branches reordered surviving ${params.sectionTitle} items inconsistently.`;
        spine = tShared;
      } else {
        spine = sReordered ? sShared : tShared;
      }

      // Incorporate kept modify/delete items anchored in their keeping branch into a unified spine
      const spineSet = new Set(spine);
      const buildBracket = (
        list: T[],
        targetId: string,
        anchorSet: Set<string>
      ): { prev: string; next: string } => {
        const idx = list.findIndex((i) => i.id === targetId);
        let prev = START_MARKER;
        for (let k = idx - 1; k >= 0; k--) {
          if (anchorSet.has(list[k].id)) {
            prev = list[k].id;
            break;
          }
        }
        let next = END_MARKER;
        for (let k = idx + 1; k < list.length; k++) {
          if (anchorSet.has(list[k].id)) {
            next = list[k].id;
            break;
          }
        }
        return { prev, next };
      };

      const isAdjacentIn = (orderArr: string[], prev: string, next: string): boolean => {
        if (orderArr.length === 0) return prev === START_MARKER && next === END_MARKER;
        if (prev === START_MARKER && next === END_MARKER) return true;
        if (prev === START_MARKER) return orderArr[0] === next;
        if (next === END_MARKER) return orderArr[orderArr.length - 1] === prev;
        const idx = orderArr.indexOf(prev);
        return idx !== -1 && idx + 1 < orderArr.length && orderArr[idx + 1] === next;
      };

      const keptItemsWithSlot: Array<{ id: string; prev: string; next: string; from: 'source' | 'target' }> = [];
      for (const id of params.targetItems.map((i) => i.id)) {
        if (keptModifyDeleteTarget.has(id)) {
          const br = buildBracket(params.targetItems, id, spineSet);
          if (sReordered && !isAdjacentIn(spine, br.prev, br.next)) {
            orderingConflictReason =
              orderingConflictReason ??
              `Reordering in source displaced kept entity "${params.getTitle(resolvedById.get(id)!)}" relative to neighbors.`;
          }
          keptItemsWithSlot.push({ id, ...br, from: 'target' });
        }
      }
      for (const id of params.sourceItems.map((i) => i.id)) {
        if (keptModifyDeleteSource.has(id)) {
          const br = buildBracket(params.sourceItems, id, spineSet);
          if (tReordered && !isAdjacentIn(spine, br.prev, br.next)) {
            orderingConflictReason =
              orderingConflictReason ??
              `Reordering in target displaced kept entity "${params.getTitle(resolvedById.get(id)!)}" relative to neighbors.`;
          }
          keptItemsWithSlot.push({ id, ...br, from: 'source' });
        }
      }

      // Place kept modify/delete entities into expanded spine before placing branch additions
      const expandedSpine: string[] = [];
      const emitKeptAtSlot = (prevAnchor: string) => {
        for (const k of keptItemsWithSlot) {
          if (k.prev === prevAnchor) expandedSpine.push(k.id);
        }
      };
      emitKeptAtSlot(START_MARKER);
      for (const sId of spine) {
        expandedSpine.push(sId);
        emitKeptAtSlot(sId);
      }

      // Compute addition runs from source & target against spine
      const collectAddedRuns = (list: T[], from: 'source' | 'target') => {
        const addedSet = new Set(
          list
            .map((i) => i.id)
            .filter(
              (id) =>
                resolvedById.has(id) &&
                !bMap.has(id) &&
                !keptModifyDeleteSource.has(id) &&
                !keptModifyDeleteTarget.has(id)
            )
        );
        const runs: Array<{ prev: string; next: string; ids: string[] }> = [];
        let curIds: string[] = [];
        let curPrev = START_MARKER;

        for (let i = 0; i < list.length; i++) {
          const itemId = list[i].id;
          if (addedSet.has(itemId)) {
            if (curIds.length === 0) {
              // find nearest preceding spine item
              curPrev = START_MARKER;
              for (let k = i - 1; k >= 0; k--) {
                if (spineSet.has(list[k].id)) {
                  curPrev = list[k].id;
                  break;
                }
              }
            }
            curIds.push(itemId);
          } else if (curIds.length > 0 && spineSet.has(itemId)) {
            runs.push({ prev: curPrev, next: itemId, ids: curIds });
            curIds = [];
          }
        }
        if (curIds.length > 0) {
          runs.push({ prev: curPrev, next: END_MARKER, ids: curIds });
        }

        // Check one-sided reorder displacement against opposite branch's spine order
        const otherReordered = from === 'source' ? tReordered && !sReordered : sReordered && !tReordered;
        if (otherReordered) {
          for (const run of runs) {
            if (!isAdjacentIn(spine, run.prev, run.next)) {
              orderingConflictReason =
                orderingConflictReason ??
                `Cannot unambiguously place newly added ${params.sectionTitle} entry after one-sided reordering.`;
            }
          }
        }
        return runs;
      };

      const sRuns = collectAddedRuns(params.sourceItems, 'source');
      const tRuns = collectAddedRuns(params.targetItems, 'target');

      // Check same-bracket collisions:
      // 1) both source & target inserted additions into same (prev, next) bracket on spine
      // 2) deleting branch inserted addition into bracket occupied by a kept modify_delete item
      const sRunByBracket = new Map<string, string[]>();
      for (const r of sRuns) {
        const key = `${r.prev}::${r.next}`;
        sRunByBracket.set(key, [...(sRunByBracket.get(key) ?? []), ...r.ids]);
      }
      const tRunByBracket = new Map<string, string[]>();
      for (const r of tRuns) {
        const key = `${r.prev}::${r.next}`;
        tRunByBracket.set(key, [...(tRunByBracket.get(key) ?? []), ...r.ids]);
      }

      for (const key of sRunByBracket.keys()) {
        if (tRunByBracket.has(key)) {
          orderingConflictReason =
            orderingConflictReason ??
            `Both branches inserted new ${params.sectionTitle} entries at the exact same position.`;
        }
      }
      for (const k of keptItemsWithSlot) {
        const key = `${k.prev}::${k.next}`;
        if (k.from === 'target' && sRunByBracket.has(key)) {
          orderingConflictReason =
            orderingConflictReason ??
            `Source inserted a new entry into the same slot as modified-and-kept "${params.getTitle(resolvedById.get(k.id)!)}".`;
        }
        if (k.from === 'source' && tRunByBracket.has(key)) {
          orderingConflictReason =
            orderingConflictReason ??
            `Target inserted a new entry into the same slot as modified-and-kept "${params.getTitle(resolvedById.get(k.id)!)}".`;
        }
      }

      const assembleOrder = (targetFirst: boolean): string[] => {
        const result: string[] = [];
        const spineKeys = [START_MARKER, ...spine, END_MARKER];

        for (let idx = 0; idx < spineKeys.length - 1; idx++) {
          const prevKey = spineKeys[idx];
          const nextKey = spineKeys[idx + 1];
          if (idx > 0) {
            result.push(prevKey);
          }
          const slotKey = `${prevKey}::${nextKey}`;
          const mdAtSlot = keptItemsWithSlot
            .filter((k) => k.prev === prevKey && !result.includes(k.id))
            .map((k) => k.id);
          const sAtSlot = (sRunByBracket.get(slotKey) ?? []).filter((id) => !result.includes(id));
          const tAtSlot = (tRunByBracket.get(slotKey) ?? []).filter((id) => !result.includes(id));

          // Preserve exact keeping-branch relative order between kept modify_delete items and additions from that branch
          const targetIdx = new Map(params.targetItems.map((it, i) => [it.id, i]));
          const sourceIdx = new Map(params.sourceItems.map((it, i) => [it.id, i]));
          const mdFromT = mdAtSlot.filter((id) => keptModifyDeleteTarget.has(id));
          const mdFromS = mdAtSlot.filter((id) => keptModifyDeleteSource.has(id));
          const combinedTargetSlot = [...mdFromT, ...tAtSlot].sort(
            (a, b) => (targetIdx.get(a) ?? 0) - (targetIdx.get(b) ?? 0)
          );
          const combinedSourceSlot = [...mdFromS, ...sAtSlot].sort(
            (a, b) => (sourceIdx.get(a) ?? 0) - (sourceIdx.get(b) ?? 0)
          );

          if (targetFirst) {
            result.push(...combinedTargetSlot, ...combinedSourceSlot);
          } else {
            result.push(...combinedSourceSlot, ...combinedTargetSlot);
          }
        }

        // Any added run spanning deleted spine items (where prev..next aren't contiguous in spineKeys)
        for (const id of allSurvivingIds) {
          if (!result.includes(id)) {
            // Find fallback slot after prev anchor
            const runPrev =
              sRuns.find((r) => r.ids.includes(id))?.prev ??
              tRuns.find((r) => r.ids.includes(id))?.prev ??
              keptItemsWithSlot.find((k) => k.id === id)?.prev ??
              END_MARKER;
            if (runPrev === START_MARKER) {
              result.unshift(id);
            } else {
              const pIdx = result.indexOf(runPrev);
              if (pIdx !== -1) {
                result.splice(pIdx + 1, 0, id);
              } else {
                result.push(id);
              }
            }
          }
        }
        return result;
      };

      const targetOrderDefault = assembleOrder(true);
      const sourceOrderAlt = assembleOrder(false);

      let finalIdOrder: string[];
      if (orderingConflictReason) {
        const survivingSet = new Set(allSurvivingIds);
        const targetCandidate = [
          ...params.targetItems.map((i) => i.id).filter((id) => survivingSet.has(id)),
          ...allSurvivingIds.filter((id) => !tMap.has(id)),
        ];
        const sourceCandidate = [
          ...params.sourceItems.map((i) => i.id).filter((id) => survivingSet.has(id)),
          ...allSurvivingIds.filter((id) => !sMap.has(id)),
        ];

        finalIdOrder = resolveConflictValue<string[]>(
          {
            id: `order:${params.sectionKey}`,
            sectionKey: params.sectionKey,
            entityId: params.sectionKey,
            fieldPath: `${params.sectionKey}.order`,
            title: `${params.sectionTitle} Ordering Conflict`,
            type: 'ordering_conflict',
            valueKind: 'ordered_id_array',
            allowedIds: allSurvivingIds,
            description: orderingConflictReason,
            baseValue: params.baseItems.map((i) => i.id),
            sourceValue: arraysEqual(sourceCandidate, targetCandidate) ? sourceOrderAlt : sourceCandidate,
            targetValue: targetCandidate,
          },
          targetOrderDefault,
          (raw) => {
            const parsed = z.array(z.string()).safeParse(raw);
            if (!parsed.success) {
              throw new AppError(
                `Invalid ordered ID permutation for "order:${params.sectionKey}"`,
                400,
                parsed.error.issues,
                'INVALID_CUSTOM_RESOLUTION'
              );
            }
            const perm = parsed.data;
            const permSet = new Set(perm);
            if (
              perm.length !== allSurvivingIds.length ||
              permSet.size !== allSurvivingIds.length ||
              !allSurvivingIds.every((id) => permSet.has(id))
            ) {
              throw new AppError(
                `Custom ordering for "order:${params.sectionKey}" must be an exact permutation of surviving entity IDs`,
                400,
                { expectedIds: allSurvivingIds, receivedIds: perm },
                'INVALID_CUSTOM_RESOLUTION'
              );
            }
            return perm;
          }
        );
      } else {
        finalIdOrder = targetOrderDefault;
      }

      return finalIdOrder.map((id) => resolvedById.get(id)!);
    };

    // =========================================================================
    // 3. Section Mergers
    // =========================================================================
    const mergeOptFields = <T extends { id: string }>(
      sectionKey: string,
      entityTitle: string,
      baseItem: T,
      sourceItem: T,
      targetItem: T,
      specs: Array<{ key: keyof T & string; label: string; required?: boolean }>
    ): Partial<T> => {
      const out: Partial<T> = {};
      for (const spec of specs) {
        const res = mergeScalarString({
          conflictId: `${sectionKey}:${baseItem.id}:${spec.key}`,
          sectionKey,
          entityId: baseItem.id,
          fieldPath: `${sectionKey}.${spec.key}`,
          title: `${entityTitle} (${spec.label})`,
          description: `Conflicting edits to "${spec.label}" on "${entityTitle}".`,
          baseVal: baseItem[spec.key] as string | undefined,
          sourceVal: sourceItem[spec.key] as string | undefined,
          targetVal: targetItem[spec.key] as string | undefined,
          required: spec.required,
        });
        if (res.value !== undefined) {
          (out as Record<string, unknown>)[spec.key] = res.value;
        }
      }
      return out;
    };

    const links = mergeEntityCollection({
      sectionKey: 'links',
      sectionTitle: 'Profile Links',
      entitySchemaKey: 'links',
      getTitle: (l) => l.label,
      baseItems: baseSnapshot.links,
      sourceItems: sourceSnapshot.links,
      targetItems: targetSnapshot.links,
      mergeExistingEntity: (b, s, t) => ({
        id: b.id,
        label: mergeOptFields('links', t.label, b, s, t, [
          { key: 'label', label: 'Label', required: true },
        ]).label!,
        url: mergeOptFields('links', t.label, b, s, t, [
          { key: 'url', label: 'URL', required: true },
        ]).url!,
      }),
    });

    const experience = mergeEntityCollection({
      sectionKey: 'experience',
      sectionTitle: 'Work Experience',
      entitySchemaKey: 'experience',
      getTitle: (e) => `${e.position} @ ${e.company}`,
      baseItems: baseSnapshot.experience,
      sourceItems: sourceSnapshot.experience,
      targetItems: targetSnapshot.experience,
      mergeExistingEntity: (b, s, t) => {
        const label = `${t.position} @ ${t.company}`;
        const scalars = mergeOptFields('experience', label, b, s, t, [
          { key: 'company', label: 'Company', required: true },
          { key: 'position', label: 'Position', required: true },
          { key: 'location', label: 'Location' },
          { key: 'startDate', label: 'Start Date' },
          { key: 'endDate', label: 'End Date' },
          { key: 'description', label: 'Description' },
        ]);
        const isCurrent = mergeScalarBoolean({
          conflictId: `experience:${b.id}:isCurrent`,
          sectionKey: 'experience',
          entityId: b.id,
          fieldPath: 'experience.isCurrent',
          title: `${label} (Current Role)`,
          description: `Conflicting updates to Current Role flag on "${label}".`,
          baseVal: b.isCurrent,
          sourceVal: s.isCurrent,
          targetVal: t.isCurrent,
        }).value;
        const highlights = mergeOrderedStringList({
          conflictId: `experience:${b.id}:highlights`,
          sectionKey: 'experience',
          entityId: b.id,
          fieldPath: 'experience.highlights',
          title: `${label} (Highlights)`,
          description: `Overlapping or reordered accomplishment bullets on "${label}".`,
          baseArr: b.highlights,
          sourceArr: s.highlights,
          targetArr: t.highlights,
        }).value;
        const technologies = mergeUnorderedSetArray(b.technologies, s.technologies, t.technologies).value;
        return {
          id: b.id,
          company: scalars.company!,
          position: scalars.position!,
          ...(scalars.location !== undefined ? { location: scalars.location } : {}),
          ...(scalars.startDate !== undefined ? { startDate: scalars.startDate } : {}),
          ...(scalars.endDate !== undefined ? { endDate: scalars.endDate } : {}),
          isCurrent,
          ...(scalars.description !== undefined ? { description: scalars.description } : {}),
          highlights,
          technologies,
        };
      },
    });

    const education = mergeEntityCollection({
      sectionKey: 'education',
      sectionTitle: 'Education',
      entitySchemaKey: 'education',
      getTitle: (ed) => `${ed.institution}${ed.degree ? ` — ${ed.degree}` : ''}`,
      baseItems: baseSnapshot.education,
      sourceItems: sourceSnapshot.education,
      targetItems: targetSnapshot.education,
      mergeExistingEntity: (b, s, t) => {
        const label = t.institution;
        const scalars = mergeOptFields('education', label, b, s, t, [
          { key: 'institution', label: 'Institution', required: true },
          { key: 'degree', label: 'Degree' },
          { key: 'fieldOfStudy', label: 'Field of Study' },
          { key: 'location', label: 'Location' },
          { key: 'startDate', label: 'Start Date' },
          { key: 'endDate', label: 'End Date' },
          { key: 'grade', label: 'Grade / GPA' },
          { key: 'description', label: 'Description' },
        ]);
        const isCurrent = mergeScalarBoolean({
          conflictId: `education:${b.id}:isCurrent`,
          sectionKey: 'education',
          entityId: b.id,
          fieldPath: 'education.isCurrent',
          title: `${label} (Current)`,
          description: `Conflicting updates to Current flag on "${label}".`,
          baseVal: b.isCurrent,
          sourceVal: s.isCurrent,
          targetVal: t.isCurrent,
        }).value;
        const honors = mergeOrderedStringList({
          conflictId: `education:${b.id}:honors`,
          sectionKey: 'education',
          entityId: b.id,
          fieldPath: 'education.honors',
          title: `${label} (Honors)`,
          description: `Overlapping honors edits on "${label}".`,
          baseArr: b.honors,
          sourceArr: s.honors,
          targetArr: t.honors,
        }).value;
        const coursework = mergeUnorderedSetArray(b.coursework, s.coursework, t.coursework).value;
        return {
          id: b.id,
          institution: scalars.institution!,
          ...(scalars.degree !== undefined ? { degree: scalars.degree } : {}),
          ...(scalars.fieldOfStudy !== undefined ? { fieldOfStudy: scalars.fieldOfStudy } : {}),
          ...(scalars.location !== undefined ? { location: scalars.location } : {}),
          ...(scalars.startDate !== undefined ? { startDate: scalars.startDate } : {}),
          ...(scalars.endDate !== undefined ? { endDate: scalars.endDate } : {}),
          isCurrent,
          ...(scalars.grade !== undefined ? { grade: scalars.grade } : {}),
          ...(scalars.description !== undefined ? { description: scalars.description } : {}),
          honors,
          coursework,
        };
      },
    });

    const projects = mergeEntityCollection({
      sectionKey: 'projects',
      sectionTitle: 'Technical Projects',
      entitySchemaKey: 'projects',
      getTitle: (p) => p.name,
      baseItems: baseSnapshot.projects,
      sourceItems: sourceSnapshot.projects,
      targetItems: targetSnapshot.projects,
      mergeExistingEntity: (b, s, t) => {
        const label = t.name;
        const scalars = mergeOptFields('projects', label, b, s, t, [
          { key: 'name', label: 'Project Name', required: true },
          { key: 'tagline', label: 'Tagline' },
          { key: 'role', label: 'Role' },
          { key: 'url', label: 'URL' },
          { key: 'githubUrl', label: 'GitHub URL' },
          { key: 'startDate', label: 'Start Date' },
          { key: 'endDate', label: 'End Date' },
          { key: 'description', label: 'Description' },
        ]);
        const isCurrent = mergeScalarBoolean({
          conflictId: `projects:${b.id}:isCurrent`,
          sectionKey: 'projects',
          entityId: b.id,
          fieldPath: 'projects.isCurrent',
          title: `${label} (Ongoing)`,
          description: `Conflicting updates to Ongoing flag on "${label}".`,
          baseVal: b.isCurrent,
          sourceVal: s.isCurrent,
          targetVal: t.isCurrent,
        }).value;
        const highlights = mergeOrderedStringList({
          conflictId: `projects:${b.id}:highlights`,
          sectionKey: 'projects',
          entityId: b.id,
          fieldPath: 'projects.highlights',
          title: `${label} (Highlights)`,
          description: `Overlapping highlights edits on "${label}".`,
          baseArr: b.highlights,
          sourceArr: s.highlights,
          targetArr: t.highlights,
        }).value;
        const metrics = mergeOrderedStringList({
          conflictId: `projects:${b.id}:metrics`,
          sectionKey: 'projects',
          entityId: b.id,
          fieldPath: 'projects.metrics',
          title: `${label} (Metrics)`,
          description: `Overlapping metrics edits on "${label}".`,
          baseArr: b.metrics,
          sourceArr: s.metrics,
          targetArr: t.metrics,
        }).value;
        const technologies = mergeUnorderedSetArray(b.technologies, s.technologies, t.technologies).value;
        return {
          id: b.id,
          name: scalars.name!,
          ...(scalars.tagline !== undefined ? { tagline: scalars.tagline } : {}),
          ...(scalars.role !== undefined ? { role: scalars.role } : {}),
          ...(scalars.url !== undefined ? { url: scalars.url } : {}),
          ...(scalars.githubUrl !== undefined ? { githubUrl: scalars.githubUrl } : {}),
          ...(scalars.startDate !== undefined ? { startDate: scalars.startDate } : {}),
          ...(scalars.endDate !== undefined ? { endDate: scalars.endDate } : {}),
          isCurrent,
          ...(scalars.description !== undefined ? { description: scalars.description } : {}),
          highlights,
          technologies,
          metrics,
        };
      },
    });

    const skillCategories: SkillCategory[] = mergeEntityCollection({
      sectionKey: 'skillCategories',
      sectionTitle: 'Skills Matrix',
      entitySchemaKey: 'skillCategories',
      getTitle: (c) => c.category,
      baseItems: baseSnapshot.skillCategories,
      sourceItems: sourceSnapshot.skillCategories,
      targetItems: targetSnapshot.skillCategories,
      mergeExistingEntity: (bCat, sCat, tCat) => {
        const categoryName = mergeScalarString({
          conflictId: `skillCategories:${bCat.id}:category`,
          sectionKey: 'skillCategories',
          entityId: bCat.id,
          fieldPath: 'skillCategories.category',
          title: `Skill Category Name (${tCat.category})`,
          description: `Conflicting category renames on "${tCat.category}".`,
          baseVal: bCat.category,
          sourceVal: sCat.category,
          targetVal: tCat.category,
          required: true,
        }).value!;

        const mergedSkills = mergeEntityCollection({
          sectionKey: `skillCategories.${bCat.id}.skills`,
          sectionTitle: `Skills in "${categoryName}"`,
          entitySchemaKey: 'skills',
          getTitle: (sk) => sk.name,
          baseItems: bCat.skills,
          sourceItems: sCat.skills,
          targetItems: tCat.skills,
          mergeExistingEntity: (bSk, sSk, tSk) => {
            const name = mergeScalarString({
              conflictId: `skills:${bSk.id}:name`,
              sectionKey: 'skillCategories',
              entityId: bSk.id,
              fieldPath: 'skills.name',
              title: `Skill Name (${tSk.name})`,
              description: `Conflicting skill name edits on "${tSk.name}".`,
              baseVal: bSk.name,
              sourceVal: sSk.name,
              targetVal: tSk.name,
              required: true,
            }).value!;
            const levelRes = mergeScalarString({
              conflictId: `skills:${bSk.id}:level`,
              sectionKey: 'skillCategories',
              entityId: bSk.id,
              fieldPath: 'skills.level',
              title: `Skill Proficiency (${name})`,
              description: `Conflicting proficiency levels on "${name}".`,
              baseVal: bSk.level,
              sourceVal: sSk.level,
              targetVal: tSk.level,
            });
            let level = levelRes.value as SkillCategory['skills'][number]['level'];
            if (level !== undefined && !skillLevelSchema.safeParse(level).success) {
              throw new AppError(
                `Invalid skill level "${String(level)}" for conflict "skills:${bSk.id}:level"`,
                400,
                undefined,
                'INVALID_CUSTOM_RESOLUTION'
              );
            }
            return {
              id: bSk.id,
              name,
              ...(level !== undefined ? { level } : {}),
            };
          },
        });

        return {
          id: bCat.id,
          category: categoryName,
          skills: mergedSkills,
        };
      },
    });

    const certifications = mergeEntityCollection({
      sectionKey: 'certifications',
      sectionTitle: 'Certifications',
      entitySchemaKey: 'certifications',
      getTitle: (c) => c.name,
      baseItems: baseSnapshot.certifications,
      sourceItems: sourceSnapshot.certifications,
      targetItems: targetSnapshot.certifications,
      mergeExistingEntity: (b, s, t) => {
        const sc = mergeOptFields('certifications', t.name, b, s, t, [
          { key: 'name', label: 'Name', required: true },
          { key: 'issuer', label: 'Issuer' },
          { key: 'issueDate', label: 'Issue Date' },
          { key: 'expiryDate', label: 'Expiry Date' },
          { key: 'url', label: 'URL' },
          { key: 'credentialId', label: 'Credential ID' },
        ]);
        return { id: b.id, ...sc, name: sc.name! };
      },
    });

    const achievements = mergeEntityCollection({
      sectionKey: 'achievements',
      sectionTitle: 'Achievements',
      entitySchemaKey: 'achievements',
      getTitle: (a) => a.title,
      baseItems: baseSnapshot.achievements,
      sourceItems: sourceSnapshot.achievements,
      targetItems: targetSnapshot.achievements,
      mergeExistingEntity: (b, s, t) => {
        const sc = mergeOptFields('achievements', t.title, b, s, t, [
          { key: 'title', label: 'Title', required: true },
          { key: 'issuer', label: 'Issuer' },
          { key: 'date', label: 'Date' },
          { key: 'description', label: 'Description' },
          { key: 'metric', label: 'Metric' },
        ]);
        return { id: b.id, ...sc, title: sc.title! };
      },
    });

    const publications = mergeEntityCollection({
      sectionKey: 'publications',
      sectionTitle: 'Publications',
      entitySchemaKey: 'publications',
      getTitle: (p) => p.title,
      baseItems: baseSnapshot.publications,
      sourceItems: sourceSnapshot.publications,
      targetItems: targetSnapshot.publications,
      mergeExistingEntity: (b, s, t) => {
        const sc = mergeOptFields('publications', t.title, b, s, t, [
          { key: 'title', label: 'Title', required: true },
          { key: 'publisher', label: 'Publisher' },
          { key: 'date', label: 'Date' },
          { key: 'url', label: 'URL' },
        ]);
        const authors = mergeOrderedStringList({
          conflictId: `publications:${b.id}:authors`,
          sectionKey: 'publications',
          entityId: b.id,
          fieldPath: 'publications.authors',
          title: `${t.title} (Authors)`,
          description: `Conflicting authorship changes on "${t.title}".`,
          baseArr: b.authors,
          sourceArr: s.authors,
          targetArr: t.authors,
          strictAuthorsRule: true,
        }).value;
        return { id: b.id, ...sc, title: sc.title!, authors };
      },
    });

    const customSections: CustomSection[] = mergeEntityCollection({
      sectionKey: 'customSections',
      sectionTitle: 'Custom Sections',
      entitySchemaKey: 'customSections',
      getTitle: (cs) => cs.title,
      baseItems: baseSnapshot.customSections,
      sourceItems: sourceSnapshot.customSections,
      targetItems: targetSnapshot.customSections,
      mergeExistingEntity: (bCs, sCs, tCs) => {
        const title = mergeScalarString({
          conflictId: `customSections:${bCs.id}:title`,
          sectionKey: 'customSections',
          entityId: bCs.id,
          fieldPath: 'customSections.title',
          title: `Custom Section Title (${tCs.title})`,
          description: `Conflicting title edits on custom section "${tCs.title}".`,
          baseVal: bCs.title,
          sourceVal: sCs.title,
          targetVal: tCs.title,
          required: true,
        }).value!;

        const entries = mergeEntityCollection({
          sectionKey: `customSections.${bCs.id}.entries`,
          sectionTitle: `Entries in "${title}"`,
          entitySchemaKey: 'customEntries',
          getTitle: (en) => en.title,
          baseItems: bCs.entries,
          sourceItems: sCs.entries,
          targetItems: tCs.entries,
          mergeExistingEntity: (bEn, sEn, tEn) => {
            const sc = mergeOptFields('customEntries', tEn.title, bEn, sEn, tEn, [
              { key: 'title', label: 'Entry Title', required: true },
              { key: 'subtitle', label: 'Subtitle' },
              { key: 'description', label: 'Description' },
              { key: 'date', label: 'Date' },
              { key: 'startDate', label: 'Start Date' },
              { key: 'endDate', label: 'End Date' },
              { key: 'location', label: 'Location' },
            ]);
            const isCurrent =
              bEn.isCurrent !== undefined || sEn.isCurrent !== undefined || tEn.isCurrent !== undefined
                ? mergeScalarBoolean({
                    conflictId: `customEntries:${bEn.id}:isCurrent`,
                    sectionKey: 'customSections',
                    entityId: bEn.id,
                    fieldPath: 'customEntries.isCurrent',
                    title: `${tEn.title} (Ongoing)`,
                    description: `Conflicting ongoing state on "${tEn.title}".`,
                    baseVal: bEn.isCurrent,
                    sourceVal: sEn.isCurrent,
                    targetVal: tEn.isCurrent,
                  }).value
                : undefined;
            const highlights = mergeOrderedStringList({
              conflictId: `customEntries:${bEn.id}:highlights`,
              sectionKey: 'customSections',
              entityId: bEn.id,
              fieldPath: 'customEntries.highlights',
              title: `${tEn.title} (Highlights)`,
              description: `Overlapping highlight edits on "${tEn.title}".`,
              baseArr: bEn.highlights,
              sourceArr: sEn.highlights,
              targetArr: tEn.highlights,
            }).value;
            const technologies = mergeUnorderedSetArray(
              bEn.technologies,
              sEn.technologies,
              tEn.technologies
            ).value;
            const entryLinks = mergeEntityCollection({
              sectionKey: `customEntries.${bEn.id}.links`,
              sectionTitle: `Links in "${tEn.title}"`,
              entitySchemaKey: 'links',
              getTitle: (l) => l.label,
              baseItems: bEn.links,
              sourceItems: sEn.links,
              targetItems: tEn.links,
              mergeExistingEntity: (bL, sL, tL) => ({
                id: bL.id,
                label: mergeOptFields('links', tL.label, bL, sL, tL, [
                  { key: 'label', label: 'Label', required: true },
                ]).label!,
                url: mergeOptFields('links', tL.label, bL, sL, tL, [
                  { key: 'url', label: 'URL', required: true },
                ]).url!,
              }),
            });
            return {
              id: bEn.id,
              title: sc.title!,
              ...(sc.subtitle !== undefined ? { subtitle: sc.subtitle } : {}),
              ...(sc.description !== undefined ? { description: sc.description } : {}),
              ...(sc.date !== undefined ? { date: sc.date } : {}),
              ...(sc.startDate !== undefined ? { startDate: sc.startDate } : {}),
              ...(sc.endDate !== undefined ? { endDate: sc.endDate } : {}),
              ...(isCurrent !== undefined ? { isCurrent } : {}),
              ...(sc.location !== undefined ? { location: sc.location } : {}),
              highlights,
              technologies,
              links: entryLinks,
            };
          },
        });

        return { id: bCs.id, title, entries };
      },
    });

    // =========================================================================
    // 4. Layout: sectionOrder & visibleSections
    // =========================================================================
    const validCustomRefs = new Set(customSections.map((cs) => customSectionRef(cs.id)));
    const survivingSectionKeys = [...CORE_SECTION_KEYS, ...validCustomRefs];
    const survivingSectionSet = new Set<string>(survivingSectionKeys);

    const filterSurvivingOrder = (ord: string[]): string[] => {
      const filtered: string[] = [];
      const seen = new Set<string>();
      for (const k of ord) {
        if (survivingSectionSet.has(k) && !seen.has(k)) {
          seen.add(k);
          filtered.push(k);
        }
      }
      for (const reqKey of survivingSectionKeys) {
        if (!seen.has(reqKey)) {
          seen.add(reqKey);
          filtered.push(reqKey);
        }
      }
      return filtered;
    };

    const bOrder = filterSurvivingOrder(baseSnapshot.sectionOrder);
    const sOrder = filterSurvivingOrder(sourceSnapshot.sectionOrder);
    const tOrder = filterSurvivingOrder(targetSnapshot.sectionOrder);

    let sectionOrder: string[];
    if (arraysEqual(sOrder, tOrder) || arraysEqual(sOrder, bOrder)) {
      sectionOrder = tOrder;
    } else if (arraysEqual(tOrder, bOrder)) {
      sectionOrder = sOrder;
    } else {
      sectionOrder = resolveConflictValue<string[]>(
        {
          id: 'order:sectionOrder',
          sectionKey: 'layout',
          entityId: 'layout-config',
          fieldPath: 'sectionOrder',
          title: 'Section Order Conflict',
          type: 'ordering_conflict',
          valueKind: 'ordered_id_array',
          allowedIds: survivingSectionKeys,
          description: 'Both branches reordered resume sections differently.',
          baseValue: bOrder,
          sourceValue: sOrder,
          targetValue: tOrder,
        },
        tOrder,
        (raw) => {
          const parsed = z.array(z.string()).safeParse(raw);
          if (!parsed.success) {
            throw new AppError(
              'Invalid sectionOrder permutation customValue',
              400,
              parsed.error.issues,
              'INVALID_CUSTOM_RESOLUTION'
            );
          }
          const perm = parsed.data;
          const permSet = new Set(perm);
          if (
            perm.length !== survivingSectionKeys.length ||
            permSet.size !== survivingSectionKeys.length ||
            !survivingSectionKeys.every((k) => permSet.has(k))
          ) {
            throw new AppError(
              'Custom sectionOrder must include every surviving section key exactly once',
              400,
              { expectedKeys: survivingSectionKeys, receivedKeys: perm },
              'INVALID_CUSTOM_RESOLUTION'
            );
          }
          return perm;
        }
      );
    }

    const visibleSections: Record<string, boolean> = {};
    for (const secKey of survivingSectionKeys) {
      if (!isCoreSectionKey(secKey) && !validCustomRefs.has(secKey)) continue;
      const bVis = baseSnapshot.visibleSections[secKey];
      const sVis = sourceSnapshot.visibleSections[secKey];
      const tVis = targetSnapshot.visibleSections[secKey];
      const effB = bVis ?? true;
      const effS = sVis ?? true;
      const effT = tVis ?? true;

      if (effS === effT || effS === effB) {
        if (tVis !== undefined || effT !== true) visibleSections[secKey] = effT;
      } else if (effT === effB) {
        visibleSections[secKey] = effS;
      } else {
        visibleSections[secKey] = mergeScalarBoolean({
          conflictId: `visibility:${secKey}`,
          sectionKey: 'layout',
          entityId: secKey,
          fieldPath: `visibleSections.${secKey}`,
          title: `Section Visibility (${secKey})`,
          description: `Both branches toggled visibility for "${secKey}" differently.`,
          baseVal: effB,
          sourceVal: effS,
          targetVal: effT,
          conflictType: 'visibility_conflict',
        }).value;
      }
    }

    // Validate bijection between computed conflicts and submitted resolutions on execution
    const computedIds = new Set(conflicts.map((c) => c.id));
    for (const providedId of resolutionMap.keys()) {
      if (!computedIds.has(providedId)) {
        throw new AppError(
          `Unknown or stale conflict ID "${providedId}" in merge resolutions`,
          400,
          { conflictId: providedId },
          'STALE_OR_UNKNOWN_CONFLICT_ID'
        );
      }
    }

    if (options.requireCompleteResolutions) {
      const missingIds = conflicts.filter((c) => !resolutionMap.has(c.id)).map((c) => c.id);
      if (missingIds.length > 0) {
        throw new AppError(
          `Unresolved merge conflicts remain: ${missingIds.join(', ')}`,
          400,
          { missingConflictIds: missingIds },
          'UNRESOLVED_MERGE_CONFLICTS'
        );
      }
    }

    const mergedSnapshot = resumeDataSchema.parse({
      schemaVersion: 2,
      personalInfo: mergedPersonalInfo,
      summary: mergedSummary,
      links,
      experience,
      education,
      projects,
      skillCategories,
      certifications,
      achievements,
      publications,
      customSections,
      sectionOrder,
      visibleSections,
    });

    return {
      autoMergedEntities,
      conflicts,
      mergedSnapshot,
    };
  }
}

export const mergeService = new MergeService();

import {
  ResumeData,
  StructuralDiffAttribute,
  StructuralDiffEntity,
  StructuralDiffResult,
  StructuralDiffSection,
  StructuralDiffSemanticInsight,
} from '../types/resume';

interface ScalarFieldSpec<T> {
  label: string;
  get: (item: T) => string | undefined;
}

interface ArrayFieldSpec<T> {
  label: string;
  type: StructuralDiffAttribute['type'];
  get: (item: T) => string[];
}

interface CollectionDiffConfig<T extends { id: string }> {
  sectionKey: string;
  sectionName: string;
  noun: string;
  getTitle: (item: T) => string;
  summarizeItem: (item: T) => string;
  scalarFields: ScalarFieldSpec<T>[];
  arrayFields: ArrayFieldSpec<T>[];
  checkOrderChange?: boolean;
}

function normalizeStr(val: string | undefined): string {
  return val ?? '';
}

function arraysEqual(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, idx) => v === b[idx]);
}

function visibleSectionsEqual(
  a: Record<string, boolean>,
  b: Record<string, boolean>
): boolean {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  return (
    keysA.length === keysB.length &&
    keysA.every((k, idx) => k === keysB[idx] && a[k] === b[k])
  );
}

function formatVisibleSections(v: Record<string, boolean>): string {
  return JSON.stringify(
    Object.keys(v)
      .sort()
      .reduce<Record<string, boolean>>((acc, key) => {
        acc[key] = v[key];
        return acc;
      }, {})
  );
}

function diffScalarFields<T>(
  sectionKey: string,
  entityTitle: string,
  oldItem: T,
  newItem: T,
  specs: ScalarFieldSpec<T>[]
): StructuralDiffAttribute[] {
  const attrs: StructuralDiffAttribute[] = [];
  for (const spec of specs) {
    const oldVal = normalizeStr(spec.get(oldItem));
    const newVal = normalizeStr(spec.get(newItem));
    if (oldVal !== newVal) {
      attrs.push({
        sectionKey,
        entityTitle,
        attributeName: spec.label,
        oldValue: oldVal || '(Empty)',
        newValue: newVal || '(Empty)',
        type: 'text',
      });
    }
  }
  return attrs;
}

function diffArrayFields<T>(
  sectionKey: string,
  entityTitle: string,
  oldItem: T,
  newItem: T,
  specs: ArrayFieldSpec<T>[]
): StructuralDiffAttribute[] {
  const attrs: StructuralDiffAttribute[] = [];
  for (const spec of specs) {
    const oldArr = spec.get(oldItem);
    const newArr = spec.get(newItem);
    if (arraysEqual(oldArr, newArr)) continue;

    if (spec.type === 'tech_stack') {
      const added = newArr.filter((v) => !oldArr.includes(v));
      const removed = oldArr.filter((v) => !newArr.includes(v));
      if (added.length > 0 || removed.length > 0) {
        attrs.push({
          sectionKey,
          entityTitle,
          attributeName: spec.label,
          oldValue: removed.length > 0 ? removed.join(', ') : oldArr.join(', ') || '(None)',
          newValue: added.length > 0 ? `+ ${added.join(', ')}` : newArr.join(', ') || '(Removed)',
          type: 'tech_stack',
        });
      }
      continue;
    }

    for (const addedItem of newArr) {
      if (!oldArr.includes(addedItem)) {
        attrs.push({
          sectionKey,
          entityTitle,
          attributeName: `${spec.label} (+)`,
          oldValue: '(None)',
          newValue: addedItem,
          type: 'list_item_add',
        });
      }
    }
    for (const removedItem of oldArr) {
      if (!newArr.includes(removedItem)) {
        attrs.push({
          sectionKey,
          entityTitle,
          attributeName: `${spec.label} (-)`,
          oldValue: removedItem,
          newValue: '(Removed)',
          type: 'list_item_remove',
        });
      }
    }
  }
  return attrs;
}

export class DiffService {
  /**
   * Computes a deterministic structural + semantic diff across all canonical ResumeData schema v2 sections
   * using immutable backend entity UUIDs.
   */
  computeStructuralDiff(
    oldSnapshot: ResumeData,
    newSnapshot: ResumeData,
    options: {
      fromCommitId?: string;
      toCommitId?: string;
      fromBranchName?: string;
      toBranchName?: string;
    } = {}
  ): StructuralDiffResult {
    const level1: StructuralDiffSection[] = [];
    const level2: StructuralDiffEntity[] = [];
    const level3: StructuralDiffAttribute[] = [];
    const level4: StructuralDiffSemanticInsight[] = [];

    let totalAdditions = 0;
    let totalDeletions = 0;
    let totalModifications = 0;

    const bumpCounts = (add: number, del: number, mod: number) => {
      totalAdditions += add;
      totalDeletions += del;
      totalModifications += mod;
    };

    // 1. Personal Info
    const personalSpecs: ScalarFieldSpec<ResumeData['personalInfo']>[] = [
      { label: 'Full Name', get: (p) => p.fullName },
      { label: 'Headline / Title', get: (p) => p.headline },
      { label: 'Email', get: (p) => p.email },
      { label: 'Phone', get: (p) => p.phone },
      { label: 'Location', get: (p) => p.location },
    ];
    const personalAttrs = diffScalarFields(
      'personalInfo',
      'Candidate Profile',
      oldSnapshot.personalInfo,
      newSnapshot.personalInfo,
      personalSpecs
    );
    if (personalAttrs.length > 0) {
      bumpCounts(0, 0, personalAttrs.length);
      level1.push({
        sectionKey: 'personalInfo',
        sectionName: 'Candidate Profile',
        status: 'modified',
        changeCount: personalAttrs.length,
        summary: `Updated ${personalAttrs.map((a) => a.attributeName).join(', ')}`,
      });
      level2.push({
        sectionKey: 'personalInfo',
        entityId: 'personal-info',
        title: newSnapshot.personalInfo.fullName,
        status: 'modified',
        description: `Modified profile header (${personalAttrs.length} field(s))`,
      });
      level3.push(...personalAttrs);
    } else {
      level1.push({
        sectionKey: 'personalInfo',
        sectionName: 'Candidate Profile',
        status: 'unchanged',
        changeCount: 0,
        summary: 'No changes',
      });
    }

    // 2. Executive Summary
    if (oldSnapshot.summary !== newSnapshot.summary) {
      bumpCounts(0, 0, 1);
      level1.push({
        sectionKey: 'summary',
        sectionName: 'Executive Summary',
        status: 'modified',
        changeCount: 1,
        summary: 'Summary narrative updated',
      });
      level2.push({
        sectionKey: 'summary',
        entityId: 'summary',
        title: 'Executive Summary Statement',
        status: 'modified',
        description: 'Narrative reframed or tightened',
      });
      level3.push({
        sectionKey: 'summary',
        entityTitle: 'Executive Summary',
        attributeName: 'Summary Text',
        oldValue: oldSnapshot.summary || '(Empty)',
        newValue: newSnapshot.summary || '(Empty)',
        type: 'text',
      });
      level4.push({
        sectionKey: 'summary',
        interpretation: 'Updated top-level career positioning narrative',
        confidence: 'High',
        impact: 'Shifts first-screen recruiter framing and role alignment',
        reasoning: 'Summary text anchors human and ATS role classification.',
      });
    } else {
      level1.push({
        sectionKey: 'summary',
        sectionName: 'Executive Summary',
        status: 'unchanged',
        changeCount: 0,
        summary: 'No changes',
      });
    }

    const diffCollection = <T extends { id: string }>(
      oldItems: T[],
      newItems: T[],
      config: CollectionDiffConfig<T>
    ) => {
      const oldMap = new Map(oldItems.map((item) => [item.id, item]));
      const newMap = new Map(newItems.map((item) => [item.id, item]));
      let sectionChanges = 0;

      for (const oldItem of oldItems) {
        if (!newMap.has(oldItem.id)) {
          sectionChanges++;
          bumpCounts(0, 1, 0);
          const title = config.getTitle(oldItem);
          level2.push({
            sectionKey: config.sectionKey,
            entityId: oldItem.id,
            title,
            status: 'removed',
            description: `Removed ${config.noun}`,
          });
          level3.push({
            sectionKey: config.sectionKey,
            entityTitle: title,
            attributeName: `Removed ${config.noun}`,
            oldValue: config.summarizeItem(oldItem),
            newValue: '(Removed)',
            type: 'text',
          });
        }
      }

      for (const newItem of newItems) {
        const oldItem = oldMap.get(newItem.id);
        const title = config.getTitle(newItem);
        if (!oldItem) {
          sectionChanges++;
          bumpCounts(1, 0, 0);
          level2.push({
            sectionKey: config.sectionKey,
            entityId: newItem.id,
            title,
            status: 'added',
            description: `Added ${config.noun}`,
          });
          level3.push({
            sectionKey: config.sectionKey,
            entityTitle: title,
            attributeName: `Added ${config.noun}`,
            oldValue: '(None)',
            newValue: config.summarizeItem(newItem),
            type: 'text',
          });
          continue;
        }

        const scalarChanges = diffScalarFields(
          config.sectionKey,
          title,
          oldItem,
          newItem,
          config.scalarFields
        );
        const arrayChanges = diffArrayFields(
          config.sectionKey,
          title,
          oldItem,
          newItem,
          config.arrayFields
        );
        const combined = [...scalarChanges, ...arrayChanges];
        if (combined.length > 0) {
          sectionChanges++;
          bumpCounts(0, 0, 1);
          level2.push({
            sectionKey: config.sectionKey,
            entityId: newItem.id,
            title,
            status: 'modified',
            description: `Modified ${combined.length} field(s)`,
          });
          level3.push(...combined);
        }
      }

      if (config.checkOrderChange && oldItems.length > 1 && newItems.length > 1) {
        const oldOrder = oldItems.filter((i) => newMap.has(i.id)).map((i) => i.id);
        const newOrder = newItems.filter((i) => oldMap.has(i.id)).map((i) => i.id);
        if (!arraysEqual(oldOrder, newOrder)) {
          sectionChanges++;
          bumpCounts(0, 0, 1);
          const firstNew = config.getTitle(newItems[0]);
          const firstOld = config.getTitle(oldItems[0]);
          level3.push({
            sectionKey: config.sectionKey,
            entityTitle: config.sectionName,
            attributeName: 'Item Ordering',
            oldValue: oldItems.map(config.getTitle).join(' > '),
            newValue: newItems.map(config.getTitle).join(' > '),
            type: 'text',
          });
          if (firstNew !== firstOld) {
            level4.push({
              sectionKey: config.sectionKey,
              interpretation: `Reprioritized lead ${config.noun} from "${firstOld}" to "${firstNew}"`,
              confidence: 'High',
              impact: `Directs primary attention toward "${firstNew}"`,
              reasoning: 'Leading entries carry the highest initial screening weight.',
            });
          }
        }
      }

      const status: StructuralDiffSection['status'] =
        sectionChanges === 0
          ? 'unchanged'
          : oldItems.length === 0 && newItems.length > 0
            ? 'added'
            : oldItems.length > 0 && newItems.length === 0
              ? 'removed'
              : 'modified';

      level1.push({
        sectionKey: config.sectionKey,
        sectionName: config.sectionName,
        status,
        changeCount: sectionChanges,
        summary: sectionChanges > 0 ? `${sectionChanges} change(s) detected` : 'No changes',
      });
    };

    // 3. Links
    diffCollection(oldSnapshot.links, newSnapshot.links, {
      sectionKey: 'links',
      sectionName: 'Profile Links',
      noun: 'link',
      getTitle: (l) => l.label,
      summarizeItem: (l) => `${l.label}: ${l.url}`,
      scalarFields: [
        { label: 'Label', get: (l) => l.label },
        { label: 'URL', get: (l) => l.url },
      ],
      arrayFields: [],
    });

    // 4. Work Experience
    diffCollection(oldSnapshot.experience, newSnapshot.experience, {
      sectionKey: 'experience',
      sectionName: 'Work Experience',
      noun: 'role',
      getTitle: (e) => `${e.position} @ ${e.company}`,
      summarizeItem: (e) =>
        `${e.position} at ${e.company} (${e.startDate ?? ''} - ${e.isCurrent ? 'Present' : e.endDate ?? ''})`,
      scalarFields: [
        { label: 'Company', get: (e) => e.company },
        { label: 'Position', get: (e) => e.position },
        { label: 'Location', get: (e) => e.location },
        { label: 'Start Date', get: (e) => e.startDate },
        { label: 'End Date', get: (e) => e.endDate },
        { label: 'Current Role', get: (e) => String(e.isCurrent) },
        { label: 'Description', get: (e) => e.description },
      ],
      arrayFields: [
        { label: 'Highlight Bullet', type: 'list_item_add', get: (e) => e.highlights },
        { label: 'Technologies', type: 'tech_stack', get: (e) => e.technologies },
      ],
      checkOrderChange: true,
    });

    // 5. Projects
    diffCollection(oldSnapshot.projects, newSnapshot.projects, {
      sectionKey: 'projects',
      sectionName: 'Technical Projects',
      noun: 'project',
      getTitle: (p) => p.name,
      summarizeItem: (p) => `${p.name}${p.tagline ? ` — ${p.tagline}` : ''}`,
      scalarFields: [
        { label: 'Project Name', get: (p) => p.name },
        { label: 'Tagline', get: (p) => p.tagline },
        { label: 'Role', get: (p) => p.role },
        { label: 'URL', get: (p) => p.url },
        { label: 'GitHub URL', get: (p) => p.githubUrl },
        { label: 'Start Date', get: (p) => p.startDate },
        { label: 'End Date', get: (p) => p.endDate },
        { label: 'Ongoing', get: (p) => String(p.isCurrent) },
        { label: 'Description', get: (p) => p.description },
      ],
      arrayFields: [
        { label: 'Highlight Bullet', type: 'list_item_add', get: (p) => p.highlights },
        { label: 'Tech Stack', type: 'tech_stack', get: (p) => p.technologies },
        { label: 'Metric', type: 'list_item_add', get: (p) => p.metrics },
      ],
      checkOrderChange: true,
    });

    // 6. Skill Categories
    diffCollection(oldSnapshot.skillCategories, newSnapshot.skillCategories, {
      sectionKey: 'skills',
      sectionName: 'Skills & Technical Matrix',
      noun: 'skill category',
      getTitle: (c) => c.category,
      summarizeItem: (c) => `${c.category}: ${c.skills.map((s) => s.name).join(', ')}`,
      scalarFields: [{ label: 'Category Name', get: (c) => c.category }],
      arrayFields: [
        {
          label: 'Skills',
          type: 'tech_stack',
          get: (c) => c.skills.map((s) => (s.level ? `${s.name} (${s.level})` : s.name)),
        },
      ],
      checkOrderChange: true,
    });

    // 7. Education
    diffCollection(oldSnapshot.education, newSnapshot.education, {
      sectionKey: 'education',
      sectionName: 'Education',
      noun: 'education entry',
      getTitle: (ed) => `${ed.institution}${ed.degree ? ` — ${ed.degree}` : ''}`,
      summarizeItem: (ed) => `${ed.institution} ${ed.degree ?? ''} ${ed.fieldOfStudy ?? ''}`.trim(),
      scalarFields: [
        { label: 'Institution', get: (ed) => ed.institution },
        { label: 'Degree', get: (ed) => ed.degree },
        { label: 'Field of Study', get: (ed) => ed.fieldOfStudy },
        { label: 'Location', get: (ed) => ed.location },
        { label: 'Start Date', get: (ed) => ed.startDate },
        { label: 'End Date', get: (ed) => ed.endDate },
        { label: 'Current', get: (ed) => String(ed.isCurrent) },
        { label: 'Grade / GPA', get: (ed) => ed.grade },
        { label: 'Description', get: (ed) => ed.description },
      ],
      arrayFields: [
        { label: 'Honors', type: 'list_item_add', get: (ed) => ed.honors },
        { label: 'Coursework', type: 'tech_stack', get: (ed) => ed.coursework },
      ],
    });

    // 8. Certifications
    diffCollection(oldSnapshot.certifications, newSnapshot.certifications, {
      sectionKey: 'certifications',
      sectionName: 'Certifications',
      noun: 'certification',
      getTitle: (c) => c.name,
      summarizeItem: (c) => `${c.name}${c.issuer ? ` (${c.issuer})` : ''}`,
      scalarFields: [
        { label: 'Name', get: (c) => c.name },
        { label: 'Issuer', get: (c) => c.issuer },
        { label: 'Issue Date', get: (c) => c.issueDate },
        { label: 'Expiry Date', get: (c) => c.expiryDate },
        { label: 'URL', get: (c) => c.url },
        { label: 'Credential ID', get: (c) => c.credentialId },
      ],
      arrayFields: [],
    });

    // 9. Achievements
    diffCollection(oldSnapshot.achievements, newSnapshot.achievements, {
      sectionKey: 'achievements',
      sectionName: 'Achievements & Honors',
      noun: 'achievement',
      getTitle: (a) => a.title,
      summarizeItem: (a) => `${a.title}${a.metric ? ` (${a.metric})` : ''}`,
      scalarFields: [
        { label: 'Title', get: (a) => a.title },
        { label: 'Issuer', get: (a) => a.issuer },
        { label: 'Date', get: (a) => a.date },
        { label: 'Description', get: (a) => a.description },
        { label: 'Metric', get: (a) => a.metric },
      ],
      arrayFields: [],
    });

    // 10. Publications
    diffCollection(oldSnapshot.publications, newSnapshot.publications, {
      sectionKey: 'publications',
      sectionName: 'Publications',
      noun: 'publication',
      getTitle: (p) => p.title,
      summarizeItem: (p) => `${p.title}${p.publisher ? ` — ${p.publisher}` : ''}`,
      scalarFields: [
        { label: 'Title', get: (p) => p.title },
        { label: 'Publisher', get: (p) => p.publisher },
        { label: 'Date', get: (p) => p.date },
        { label: 'URL', get: (p) => p.url },
      ],
      arrayFields: [{ label: 'Authors', type: 'tech_stack', get: (p) => p.authors }],
    });

    // 11. Custom Sections & Entries
    diffCollection(oldSnapshot.customSections, newSnapshot.customSections, {
      sectionKey: 'customSections',
      sectionName: 'Custom Sections',
      noun: 'custom section',
      getTitle: (cs) => cs.title,
      summarizeItem: (cs) => `${cs.title} (${cs.entries.length} entries)`,
      scalarFields: [{ label: 'Section Title', get: (cs) => cs.title }],
      arrayFields: [
        {
          label: 'Entries',
          type: 'list_item_add',
          get: (cs) =>
            cs.entries.map((e) =>
              JSON.stringify({
                id: e.id,
                title: e.title,
                subtitle: e.subtitle ?? '',
                description: e.description ?? '',
                date: e.date ?? '',
                startDate: e.startDate ?? '',
                endDate: e.endDate ?? '',
                isCurrent: Boolean(e.isCurrent),
                location: e.location ?? '',
                highlights: e.highlights,
                technologies: e.technologies,
                links: e.links,
              })
            ),
        },
      ],
    });

    // 12. Section Layout & Visibility
    const orderChanged = !arraysEqual(oldSnapshot.sectionOrder, newSnapshot.sectionOrder);
    const visChanged = !visibleSectionsEqual(oldSnapshot.visibleSections, newSnapshot.visibleSections);
    if (orderChanged || visChanged) {
      let layoutCount = 0;
      if (orderChanged) {
        layoutCount++;
        bumpCounts(0, 0, 1);
        level3.push({
          sectionKey: 'layout',
          entityTitle: 'Resume Layout',
          attributeName: 'Section Order',
          oldValue: oldSnapshot.sectionOrder.join(' -> '),
          newValue: newSnapshot.sectionOrder.join(' -> '),
          type: 'text',
        });
      }
      if (visChanged) {
        layoutCount++;
        bumpCounts(0, 0, 1);
        level3.push({
          sectionKey: 'layout',
          entityTitle: 'Resume Layout',
          attributeName: 'Section Visibility',
          oldValue: formatVisibleSections(oldSnapshot.visibleSections),
          newValue: formatVisibleSections(newSnapshot.visibleSections),
          type: 'text',
        });
      }
      level2.push({
        sectionKey: 'layout',
        entityId: 'layout-config',
        title: 'Section Order & Visibility',
        status: 'modified',
        description: 'Changed section arrangement or visibility toggles',
      });
      level1.push({
        sectionKey: 'layout',
        sectionName: 'Section Layout',
        status: 'modified',
        changeCount: layoutCount,
        summary: 'Adjusted section order or visibility',
      });
    }

    // Semantic Metric Quantification check across added highlights
    const addedQuantifiedBullets = level3.filter(
      (a) =>
        a.type === 'list_item_add' &&
        /\b(\d+[%kKmMxX]?|\$\d+|\d+ms)\b/.test(a.newValue)
    );
    if (addedQuantifiedBullets.length > 0) {
      level4.push({
        sectionKey: 'experience',
        interpretation: `Added ${addedQuantifiedBullets.length} quantified impact statement(s) with measurable metrics`,
        confidence: 'High',
        impact: 'Strengthens technical evidence during recruiter & engineering reviews',
        reasoning: 'Quantitative outcomes outperform generic responsibility descriptions.',
      });
    }

    const rawScore =
      totalAdditions * 7 + totalDeletions * 5 + totalModifications * 10 + level4.length * 12;
    const semanticShiftScore =
      totalAdditions === 0 && totalDeletions === 0 && totalModifications === 0
        ? 0
        : Math.min(100, Math.max(5, rawScore));

    return {
      fromCommitId: options.fromCommitId ?? 'source',
      toCommitId: options.toCommitId ?? 'target',
      fromBranchName: options.fromBranchName ?? 'Source',
      toBranchName: options.toBranchName ?? 'Target',
      level1Sections: level1,
      level2Entities: level2,
      level3Attributes: level3,
      level4SemanticMeaning: level4,
      stats: {
        totalAdditions,
        totalDeletions,
        totalModifications,
        semanticShiftScore,
      },
    };
  }
}

export const diffService = new DiffService();

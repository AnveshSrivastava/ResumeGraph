import {
  ResumeData,
  SemanticDiffResult,
  DiffLevel1Section,
  DiffLevel2Entity,
  DiffLevel3Attribute,
  DiffLevel4SemanticMeaning,
} from '../types/resume';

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

/**
 * Computes a local structural & semantic diff between two UI `ResumeData` states
 * (primarily used for live uncommitted working-tree previews in `CommitModal`).
 */
export function computeSemanticDiff(
  oldResume: ResumeData,
  newResume: ResumeData,
  oldBranchName = 'HEAD',
  newBranchName = 'Working Draft'
): SemanticDiffResult {
  const level1: DiffLevel1Section[] = [];
  const level2: DiffLevel2Entity[] = [];
  const level3: DiffLevel3Attribute[] = [];
  const level4: DiffLevel4SemanticMeaning[] = [];

  let totalAdditions = 0;
  let totalDeletions = 0;
  let totalModifications = 0;

  // 1. Candidate Profile fields
  const profileFields: { label: string; oldVal: string; newVal: string }[] = [
    { label: 'Full Name', oldVal: oldResume.profile.fullName || '', newVal: newResume.profile.fullName || '' },
    { label: 'Headline / Title', oldVal: oldResume.profile.title || '', newVal: newResume.profile.title || '' },
    { label: 'Email', oldVal: oldResume.profile.email || '', newVal: newResume.profile.email || '' },
    { label: 'Phone', oldVal: oldResume.profile.phone || '', newVal: newResume.profile.phone || '' },
    { label: 'Location', oldVal: oldResume.profile.location || '', newVal: newResume.profile.location || '' },
    { label: 'Website', oldVal: oldResume.profile.website || '', newVal: newResume.profile.website || '' },
    { label: 'GitHub', oldVal: oldResume.profile.github || '', newVal: newResume.profile.github || '' },
    { label: 'LinkedIn', oldVal: oldResume.profile.linkedin || '', newVal: newResume.profile.linkedin || '' },
    {
      label: 'Custom Links',
      oldVal: JSON.stringify(oldResume.profile.customLinks ?? []),
      newVal: JSON.stringify(newResume.profile.customLinks ?? []),
    },
  ];
  const changedProfile = profileFields.filter((f) => f.oldVal !== f.newVal);
  if (changedProfile.length > 0) {
    totalModifications += changedProfile.length;
    level1.push({
      sectionKey: 'personalInfo',
      sectionName: 'Candidate Profile',
      status: 'modified',
      changeCount: changedProfile.length,
      summary: `Updated ${changedProfile.map((c) => c.label).join(', ')}`,
    });
    level2.push({
      sectionKey: 'personalInfo',
      entityId: 'personal-info',
      title: newResume.profile.fullName,
      status: 'modified',
      description: `Updated ${changedProfile.length} profile field(s)`,
    });
    for (const c of changedProfile) {
      level3.push({
        sectionKey: 'personalInfo',
        entityTitle: 'Candidate Profile',
        attributeName: c.label,
        oldValue: c.oldVal || '(Empty)',
        newValue: c.newVal || '(Empty)',
        type: 'text',
      });
    }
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
  const oldSum = oldResume.summary?.text || '';
  const newSum = newResume.summary?.text || '';
  if (oldSum !== newSum) {
    totalModifications++;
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
      description: 'Narrative revised',
    });
    level3.push({
      sectionKey: 'summary',
      entityTitle: 'Executive Summary',
      attributeName: 'Summary Text',
      oldValue: oldSum || '(Empty)',
      newValue: newSum || '(Empty)',
      type: 'text',
    });
    level4.push({
      sectionKey: 'summary',
      interpretation: 'Re-oriented top-level summary narrative',
      confidence: 'High',
      impact: 'Updates primary framing for technical screeners',
      reasoning: 'Executive summary anchors first-pass recruiter evaluation.',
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
    sectionKey: string,
    sectionName: string,
    oldItems: T[],
    newItems: T[],
    getTitle: (item: T) => string,
    compareFields: (oldItem: T, newItem: T) => { attr: string; oldVal: string; newVal: string; type?: DiffLevel3Attribute['type'] }[]
  ) => {
    const oldMap = new Map(oldItems.map((i) => [i.id, i]));
    const newMap = new Map(newItems.map((i) => [i.id, i]));
    let changes = 0;

    for (const oldItem of oldItems) {
      if (!newMap.has(oldItem.id)) {
        changes++;
        totalDeletions++;
        const title = getTitle(oldItem);
        level2.push({
          sectionKey,
          entityId: oldItem.id,
          title,
          status: 'removed',
          description: `Removed from ${sectionName}`,
        });
        level3.push({
          sectionKey,
          entityTitle: title,
          attributeName: 'Removed Item',
          oldValue: title,
          newValue: '(Removed)',
          type: 'text',
        });
      }
    }

    for (const newItem of newItems) {
      const oldItem = oldMap.get(newItem.id);
      const title = getTitle(newItem);
      if (!oldItem) {
        changes++;
        totalAdditions++;
        level2.push({
          sectionKey,
          entityId: newItem.id,
          title,
          status: 'added',
          description: `Added to ${sectionName}`,
        });
        level3.push({
          sectionKey,
          entityTitle: title,
          attributeName: 'Added Item',
          oldValue: '(None)',
          newValue: title,
          type: 'text',
        });
      } else {
        const deltas = compareFields(oldItem, newItem);
        if (deltas.length > 0) {
          changes++;
          totalModifications++;
          level2.push({
            sectionKey,
            entityId: newItem.id,
            title,
            status: 'modified',
            description: `Modified ${deltas.length} field(s)`,
          });
          for (const d of deltas) {
            level3.push({
              sectionKey,
              entityTitle: title,
              attributeName: d.attr,
              oldValue: d.oldVal || '(Empty)',
              newValue: d.newVal || '(Empty)',
              type: d.type ?? 'text',
            });
          }
        }
      }
    }

    level1.push({
      sectionKey,
      sectionName,
      status: changes > 0 ? 'modified' : 'unchanged',
      changeCount: changes,
      summary: changes > 0 ? `${changes} change(s)` : 'No changes',
    });
  };

  // 3. Experience
  diffCollection(
    'experience',
    'Work Experience',
    oldResume.experience,
    newResume.experience,
    (e) => `${e.role || 'Role'} @ ${e.company || 'Company'}`,
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string; type?: DiffLevel3Attribute['type'] }[] = [];
      if (o.company !== n.company) diffs.push({ attr: 'Company', oldVal: o.company, newVal: n.company });
      if (o.role !== n.role) diffs.push({ attr: 'Position', oldVal: o.role, newVal: n.role });
      if (o.location !== n.location) diffs.push({ attr: 'Location', oldVal: o.location, newVal: n.location });
      if (o.startDate !== n.startDate || o.endDate !== n.endDate || o.current !== n.current) {
        diffs.push({
          attr: 'Dates',
          oldVal: `${o.startDate} - ${o.current ? 'Present' : o.endDate}`,
          newVal: `${n.startDate} - ${n.current ? 'Present' : n.endDate}`,
        });
      }
      if ((o.description ?? '') !== (n.description ?? '')) {
        diffs.push({ attr: 'Description', oldVal: o.description ?? '', newVal: n.description ?? '' });
      }
      for (const b of n.bullets) {
        if (!o.bullets.includes(b)) {
          diffs.push({ attr: 'Highlight (+)', oldVal: '(None)', newVal: b, type: 'list_item_add' });
        }
      }
      for (const b of o.bullets) {
        if (!n.bullets.includes(b)) {
          diffs.push({ attr: 'Highlight (-)', oldVal: b, newVal: '(Removed)', type: 'list_item_remove' });
        }
      }
      if (JSON.stringify(o.techStack) !== JSON.stringify(n.techStack)) {
        diffs.push({
          attr: 'Tech Stack',
          oldVal: o.techStack.join(', '),
          newVal: n.techStack.join(', '),
          type: 'tech_stack',
        });
      }
      return diffs;
    }
  );

  // 4. Projects
  diffCollection(
    'projects',
    'Technical Projects',
    oldResume.projects,
    newResume.projects,
    (p) => p.name || 'Project',
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string; type?: DiffLevel3Attribute['type'] }[] = [];
      if (o.name !== n.name) diffs.push({ attr: 'Name', oldVal: o.name, newVal: n.name });
      if (o.tagline !== n.tagline) diffs.push({ attr: 'Tagline', oldVal: o.tagline, newVal: n.tagline });
      if ((o.role ?? '') !== (n.role ?? '')) diffs.push({ attr: 'Role', oldVal: o.role ?? '', newVal: n.role ?? '' });
      if ((o.url ?? '') !== (n.url ?? '')) diffs.push({ attr: 'URL', oldVal: o.url ?? '', newVal: n.url ?? '' });
      if ((o.githubUrl ?? '') !== (n.githubUrl ?? '')) diffs.push({ attr: 'GitHub URL', oldVal: o.githubUrl ?? '', newVal: n.githubUrl ?? '' });
      if ((o.description ?? '') !== (n.description ?? '')) diffs.push({ attr: 'Description', oldVal: o.description ?? '', newVal: n.description ?? '' });
      if (JSON.stringify(o.bullets) !== JSON.stringify(n.bullets)) {
        diffs.push({ attr: 'Highlights', oldVal: o.bullets.join(' | '), newVal: n.bullets.join(' | ') });
      }
      if (JSON.stringify(o.techStack) !== JSON.stringify(n.techStack)) {
        diffs.push({ attr: 'Tech Stack', oldVal: o.techStack.join(', '), newVal: n.techStack.join(', '), type: 'tech_stack' });
      }
      if (JSON.stringify(o.metrics ?? []) !== JSON.stringify(n.metrics ?? [])) {
        diffs.push({ attr: 'Metrics', oldVal: (o.metrics ?? []).join(' | '), newVal: (n.metrics ?? []).join(' | ') });
      }
      return diffs;
    }
  );

  // 5. Skills Categories
  diffCollection(
    'skills',
    'Technical Skills',
    oldResume.skillCategories,
    newResume.skillCategories,
    (c) => c.categoryName || 'Skills Category',
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string; type?: DiffLevel3Attribute['type'] }[] = [];
      if (o.categoryName !== n.categoryName) {
        diffs.push({ attr: 'Category Name', oldVal: o.categoryName, newVal: n.categoryName });
      }
      const oldList = o.skills.map((s) => s.name);
      const newList = n.skills.map((s) => s.name);
      if (JSON.stringify(oldList) !== JSON.stringify(newList)) {
        diffs.push({ attr: 'Skills', oldVal: oldList.join(', '), newVal: newList.join(', '), type: 'tech_stack' });
      }
      return diffs;
    }
  );

  // 6. Education, Certifications, Achievements, Publications
  diffCollection(
    'education',
    'Education',
    oldResume.education,
    newResume.education,
    (ed) => ed.institution || 'Education',
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string }[] = [];
      if (o.institution !== n.institution) diffs.push({ attr: 'Institution', oldVal: o.institution, newVal: n.institution });
      if (o.degree !== n.degree) diffs.push({ attr: 'Degree', oldVal: o.degree, newVal: n.degree });
      if (o.fieldOfStudy !== n.fieldOfStudy) diffs.push({ attr: 'Field', oldVal: o.fieldOfStudy, newVal: n.fieldOfStudy });
      if ((o.gpa ?? '') !== (n.gpa ?? '')) diffs.push({ attr: 'GPA', oldVal: o.gpa ?? '', newVal: n.gpa ?? '' });
      return diffs;
    }
  );

  diffCollection(
    'certifications',
    'Certifications',
    oldResume.certifications,
    newResume.certifications,
    (c) => c.name || 'Certification',
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string }[] = [];
      if (o.name !== n.name) diffs.push({ attr: 'Name', oldVal: o.name, newVal: n.name });
      if (o.issuer !== n.issuer) diffs.push({ attr: 'Issuer', oldVal: o.issuer, newVal: n.issuer });
      if (o.issueDate !== n.issueDate) diffs.push({ attr: 'Date', oldVal: o.issueDate, newVal: n.issueDate });
      return diffs;
    }
  );

  diffCollection(
    'achievements',
    'Achievements',
    oldResume.achievements,
    newResume.achievements,
    (a) => a.title || 'Achievement',
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string }[] = [];
      if (o.title !== n.title) diffs.push({ attr: 'Title', oldVal: o.title, newVal: n.title });
      if (o.description !== n.description) diffs.push({ attr: 'Description', oldVal: o.description, newVal: n.description });
      return diffs;
    }
  );

  diffCollection(
    'publications',
    'Publications',
    oldResume.publications,
    newResume.publications,
    (p) => p.title || 'Publication',
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string }[] = [];
      if (o.title !== n.title) diffs.push({ attr: 'Title', oldVal: o.title, newVal: n.title });
      if (o.publisher !== n.publisher) diffs.push({ attr: 'Publisher', oldVal: o.publisher, newVal: n.publisher });
      if (o.date !== n.date) diffs.push({ attr: 'Date', oldVal: o.date, newVal: n.date });
      return diffs;
    }
  );

  // 7. Custom Sections & Layout / Section Ordering & Visibility
  diffCollection(
    'customSections',
    'Custom Sections',
    oldResume.customSections ?? [],
    newResume.customSections ?? [],
    (cs) => cs.title || 'Custom Section',
    (o, n) => {
      const diffs: { attr: string; oldVal: string; newVal: string }[] = [];
      if (o.title !== n.title) diffs.push({ attr: 'Section Title', oldVal: o.title, newVal: n.title });
      if (JSON.stringify(o.entries) !== JSON.stringify(n.entries)) {
        diffs.push({
          attr: 'Entries',
          oldVal: o.entries.map((e) => e.title).join(', '),
          newVal: n.entries.map((e) => e.title).join(', '),
        });
      }
      return diffs;
    }
  );

  const expOrderOld = oldResume.experience.filter((e) => newResume.experience.some((n) => n.id === e.id)).map((e) => e.id);
  const expOrderNew = newResume.experience.filter((e) => oldResume.experience.some((o) => o.id === e.id)).map((e) => e.id);
  const expReordered = expOrderOld.length > 1 && JSON.stringify(expOrderOld) !== JSON.stringify(expOrderNew);

  if (
    expReordered ||
    JSON.stringify(oldResume.sectionOrder) !== JSON.stringify(newResume.sectionOrder) ||
    !visibleSectionsEqual(oldResume.visibleSections, newResume.visibleSections)
  ) {
    totalModifications++;
    level1.push({
      sectionKey: 'layout',
      sectionName: 'Section Layout',
      status: 'modified',
      changeCount: 1,
      summary: 'Updated section ordering or visibility',
    });
    level2.push({
      sectionKey: 'layout',
      entityId: 'layout-config',
      title: 'Section Order & Visibility',
      status: 'modified',
      description: 'Modified layout arrangement',
    });
  }

  const rawShift = totalAdditions * 7 + totalDeletions * 5 + totalModifications * 10 + level4.length * 12;
  const semanticShiftScore =
    totalAdditions === 0 && totalDeletions === 0 && totalModifications === 0
      ? 0
      : Math.min(100, Math.max(5, rawShift));

  return {
    fromVersionId: oldResume.versionId || 'head',
    toVersionId: newResume.versionId || 'draft',
    fromBranchName: oldBranchName,
    toBranchName: newBranchName,
    level1_sections: level1,
    level2_entities: level2,
    level3_attributes: level3,
    level4_semanticMeaning: level4,
    stats: {
      totalAdditions,
      totalDeletions,
      totalModifications,
      semanticShiftScore,
    },
  };
}

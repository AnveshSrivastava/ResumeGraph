import type { ApiResumeData } from '../types/api';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ExportSourceType = 'working_draft' | 'commit';

export interface StructuredJsonExportEnvelope {
  exportFormat: 'resumeflow-v2-json';
  exportedAt: string;
  exportScope: 'complete_canonical_snapshot' | 'visible_sections_subset';
  isCompleteCanonicalSnapshot: boolean;
  sourceType: ExportSourceType;
  uncommitted: boolean;
  containsTemporaryIds: boolean;
  resumeId: string;
  branchName: string;
  commitId?: string;
  baseCommitId?: string | null;
  baseAncestry?: 'known' | 'unknown';
  includeHiddenSections: boolean;
  resume: ApiResumeData;
}

/**
 * Validates external URLs for safe rendering in preview links.
 * Allows only http:, https:, and mailto: schemes; blocks javascript:, data:, vbscript:, etc.
 */
export function sanitizeExternalUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;

  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return undefined;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return trimmed;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function formatDisplayUrl(rawUrl: string): string {
  return rawUrl.replace(/^https?:\/\//i, '').replace(/^mailto:/i, '');
}

export function snapshotHasTemporaryIds(snap: ApiResumeData): boolean {
  const ids: string[] = [
    ...snap.links.map((l) => l.id),
    ...snap.experience.map((e) => e.id),
    ...snap.education.map((e) => e.id),
    ...snap.projects.map((p) => p.id),
    ...snap.skillCategories.flatMap((c) => [c.id, ...c.skills.map((s) => s.id)]),
    ...snap.certifications.map((c) => c.id),
    ...snap.achievements.map((a) => a.id),
    ...snap.publications.map((p) => p.id),
    ...snap.customSections.flatMap((cs) => [
      cs.id,
      ...cs.entries.flatMap((en) => [en.id, ...en.links.map((l) => l.id)]),
    ]),
  ];
  return ids.some((id) => !UUID_REGEX.test(id));
}

export function isSectionVisible(visibleSections: Record<string, boolean>, key: string): boolean {
  return visibleSections[key] !== false;
}

/**
 * Filters a canonical ApiResumeData snapshot down to visible sections only while keeping
 * sectionOrder and visibleSections mutually consistent.
 */
export function filterCanonicalSnapshotToVisibleSections(snap: ApiResumeData): ApiResumeData {
  const isVisible = (k: string) => isSectionVisible(snap.visibleSections, k);
  const filteredOrder = snap.sectionOrder.filter((k) => isVisible(k));
  const filteredVisible: Record<string, boolean> = {};
  for (const k of filteredOrder) {
    filteredVisible[k] = true;
  }

  return {
    schemaVersion: 2,
    personalInfo: { ...snap.personalInfo },
    summary: isVisible('summary') ? snap.summary : '',
    links: isVisible('links') ? snap.links.map((l) => ({ ...l })) : [],
    experience: isVisible('experience') ? snap.experience.map((e) => ({ ...e })) : [],
    education: isVisible('education') ? snap.education.map((e) => ({ ...e })) : [],
    projects: isVisible('projects') ? snap.projects.map((p) => ({ ...p })) : [],
    skillCategories: isVisible('skills') ? snap.skillCategories.map((c) => ({ ...c })) : [],
    certifications: isVisible('certifications') ? snap.certifications.map((c) => ({ ...c })) : [],
    achievements: isVisible('achievements') ? snap.achievements.map((a) => ({ ...a })) : [],
    publications: isVisible('publications') ? snap.publications.map((p) => ({ ...p })) : [],
    customSections: snap.customSections
      .filter((cs) => isVisible(`custom:${cs.id}`))
      .map((cs) => ({ ...cs })),
    sectionOrder: filteredOrder,
    visibleSections: filteredVisible,
  };
}

export function buildExportFilename(params: {
  fullName: string;
  branchName: string;
  sourceType: ExportSourceType;
  commitId?: string;
  extension?: 'json' | 'txt' | 'pdf';
}): string {
  const sanitizeSegment = (val: string, fallback: string) => {
    const clean = val
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);
    return clean || fallback;
  };

  const namePart = sanitizeSegment(params.fullName, 'Resume');
  const branchPart = sanitizeSegment(params.branchName, 'main');
  const versionPart =
    params.sourceType === 'commit' && params.commitId
      ? sanitizeSegment(params.commitId.slice(0, 8), 'commit')
      : 'working_draft';

  const base = `${namePart}_${branchPart}_${versionPart}`;
  return params.extension ? `${base}.${params.extension}` : base;
}

export function buildStructuredJsonExport(params: {
  canonicalSnapshot: ApiResumeData;
  sourceType: ExportSourceType;
  resumeId: string;
  branchName: string;
  commitId?: string;
  draftBaseCommitId?: string | null;
  hasUnknownDraftBase?: boolean;
  includeHiddenSections?: boolean;
  exportedAt?: string;
}): StructuredJsonExportEnvelope {
  const includeHidden = params.includeHiddenSections ?? true;
  const payloadResume = includeHidden
    ? params.canonicalSnapshot
    : filterCanonicalSnapshotToVisibleSections(params.canonicalSnapshot);

  const isCommit = params.sourceType === 'commit';
  const baseAncestry = isCommit
    ? undefined
    : params.hasUnknownDraftBase
      ? 'unknown'
      : 'known';

  return {
    exportFormat: 'resumeflow-v2-json',
    exportedAt: params.exportedAt ?? new Date().toISOString(),
    exportScope: includeHidden ? 'complete_canonical_snapshot' : 'visible_sections_subset',
    isCompleteCanonicalSnapshot: includeHidden,
    sourceType: params.sourceType,
    uncommitted: !isCommit,
    containsTemporaryIds: isCommit ? false : snapshotHasTemporaryIds(payloadResume),
    resumeId: params.resumeId,
    branchName: params.branchName,
    ...(isCommit && params.commitId ? { commitId: params.commitId } : {}),
    ...(!isCommit
      ? {
          baseCommitId: params.hasUnknownDraftBase ? null : (params.draftBaseCommitId ?? null),
          baseAncestry,
        }
      : {}),
    includeHiddenSections: includeHidden,
    resume: payloadResume,
  };
}

function formatDateRange(startDate?: string, endDate?: string, isCurrent?: boolean): string {
  const s = startDate?.trim() || '';
  const e = isCurrent ? 'Present' : endDate?.trim() || '';
  if (s && e) return `${s} – ${e}`;
  return s || e;
}

/**
 * Renders a deterministic, complete UTF-8 plaintext resume from canonical ApiResumeData,
 * preserving sectionOrder and omitting hidden sections cleanly.
 */
export function buildPlainTextResume(snap: ApiResumeData): string {
  const blocks: string[] = [];

  const contactParts = [
    snap.personalInfo.email,
    snap.personalInfo.phone,
    snap.personalInfo.location,
  ]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p));

  const headerLines: string[] = [snap.personalInfo.fullName];
  if (snap.personalInfo.headline?.trim()) {
    headerLines.push(snap.personalInfo.headline.trim());
  }
  if (contactParts.length > 0) {
    headerLines.push(contactParts.join(' | '));
  }
  blocks.push(headerLines.join('\n'));

  const customMap = new Map(snap.customSections.map((cs) => [cs.id, cs]));

  for (const key of snap.sectionOrder) {
    if (!isSectionVisible(snap.visibleSections, key)) continue;

    if (key === 'summary' && snap.summary.trim()) {
      blocks.push(`SUMMARY\n${snap.summary.trim()}`);
      continue;
    }

    if (key === 'links' && snap.links.length > 0) {
      const safeLinks = snap.links
        .map((l) => {
          const safe = sanitizeExternalUrl(l.url);
          return safe ? `- ${l.label}: ${safe}` : null;
        })
        .filter((line): line is string => Boolean(line));
      if (safeLinks.length > 0) {
        blocks.push(`LINKS\n${safeLinks.join('\n')}`);
      }
      continue;
    }

    if (key === 'experience' && snap.experience.length > 0) {
      const entries = snap.experience.map((exp) => {
        const range = formatDateRange(exp.startDate, exp.endDate, exp.isCurrent);
        const head = `${exp.position} — ${exp.company}${range ? ` (${range})` : ''}`;
        const lines: string[] = [head];
        if (exp.location?.trim()) lines.push(`Location: ${exp.location.trim()}`);
        if (exp.description?.trim()) lines.push(exp.description.trim());
        for (const h of exp.highlights) {
          if (h.trim()) lines.push(`• ${h.trim()}`);
        }
        if (exp.technologies.length > 0) {
          lines.push(`Technologies: ${exp.technologies.join(', ')}`);
        }
        return lines.join('\n');
      });
      blocks.push(`EXPERIENCE\n${entries.join('\n\n')}`);
      continue;
    }

    if (key === 'projects' && snap.projects.length > 0) {
      const entries = snap.projects.map((proj) => {
        const range = formatDateRange(proj.startDate, proj.endDate, proj.isCurrent);
        const titleLine = [
          proj.name,
          proj.role?.trim() ? `[${proj.role.trim()}]` : '',
          proj.tagline?.trim() ? `— ${proj.tagline.trim()}` : '',
          range ? `(${range})` : '',
        ]
          .filter(Boolean)
          .join(' ');
        const lines: string[] = [titleLine];
        if (proj.url?.trim()) lines.push(`URL: ${proj.url.trim()}`);
        if (proj.githubUrl?.trim()) lines.push(`GitHub: ${proj.githubUrl.trim()}`);
        if (proj.description?.trim()) lines.push(proj.description.trim());
        for (const h of proj.highlights) {
          if (h.trim()) lines.push(`• ${h.trim()}`);
        }
        if (proj.technologies.length > 0) {
          lines.push(`Technologies: ${proj.technologies.join(', ')}`);
        }
        if (proj.metrics.length > 0) {
          lines.push(`Metrics: ${proj.metrics.join(' | ')}`);
        }
        return lines.join('\n');
      });
      blocks.push(`PROJECTS\n${entries.join('\n\n')}`);
      continue;
    }

    if (key === 'skills' && snap.skillCategories.length > 0) {
      const lines = snap.skillCategories
        .filter((c) => c.skills.length > 0)
        .map(
          (cat) =>
            `${cat.category}: ${cat.skills
              .map((s) => (s.level ? `${s.name} (${s.level})` : s.name))
              .join(', ')}`
        );
      if (lines.length > 0) {
        blocks.push(`SKILLS\n${lines.join('\n')}`);
      }
      continue;
    }

    if (key === 'education' && snap.education.length > 0) {
      const entries = snap.education.map((edu) => {
        const range = formatDateRange(edu.startDate, edu.endDate, edu.isCurrent);
        const degField = [edu.degree, edu.fieldOfStudy].filter(Boolean).join(', ');
        const lines: string[] = [
          `${edu.institution}${range ? ` (${range})` : ''}`,
        ];
        if (degField) lines.push(degField);
        if (edu.location?.trim()) lines.push(`Location: ${edu.location.trim()}`);
        if (edu.grade?.trim()) lines.push(`Grade/GPA: ${edu.grade.trim()}`);
        if (edu.description?.trim()) lines.push(edu.description.trim());
        if (edu.honors.length > 0) lines.push(`Honors: ${edu.honors.join('; ')}`);
        if (edu.coursework.length > 0) lines.push(`Coursework: ${edu.coursework.join(', ')}`);
        return lines.join('\n');
      });
      blocks.push(`EDUCATION\n${entries.join('\n\n')}`);
      continue;
    }

    if (key === 'certifications' && snap.certifications.length > 0) {
      const lines = snap.certifications.map((cert) => {
        const meta = [
          cert.issuer?.trim(),
          cert.issueDate?.trim() ? `Issued: ${cert.issueDate.trim()}` : '',
          cert.expiryDate?.trim() ? `Expires: ${cert.expiryDate.trim()}` : '',
          cert.credentialId?.trim() ? `ID: ${cert.credentialId.trim()}` : '',
          cert.url?.trim() ? `URL: ${cert.url.trim()}` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        return meta ? `- ${cert.name} (${meta})` : `- ${cert.name}`;
      });
      blocks.push(`CERTIFICATIONS\n${lines.join('\n')}`);
      continue;
    }

    if (key === 'achievements' && snap.achievements.length > 0) {
      const entries = snap.achievements.map((ach) => {
        const meta = [ach.issuer?.trim(), ach.date?.trim(), ach.metric?.trim()]
          .filter(Boolean)
          .join(' | ');
        const lines = [meta ? `${ach.title} (${meta})` : ach.title];
        if (ach.description?.trim()) lines.push(ach.description.trim());
        return lines.join('\n');
      });
      blocks.push(`ACHIEVEMENTS\n${entries.join('\n\n')}`);
      continue;
    }

    if (key === 'publications' && snap.publications.length > 0) {
      const entries = snap.publications.map((pub) => {
        const meta = [pub.publisher?.trim(), pub.date?.trim()].filter(Boolean).join(' • ');
        const lines = [meta ? `${pub.title} — ${meta}` : pub.title];
        if (pub.authors.length > 0) lines.push(`Authors: ${pub.authors.join(', ')}`);
        if (pub.url?.trim()) lines.push(`URL: ${pub.url.trim()}`);
        return lines.join('\n');
      });
      blocks.push(`PUBLICATIONS\n${entries.join('\n\n')}`);
      continue;
    }

    if (key.startsWith('custom:')) {
      const csId = key.slice('custom:'.length);
      const cs = customMap.get(csId);
      if (!cs || cs.entries.length === 0) continue;

      const entries = cs.entries.map((entry) => {
        const dateStr =
          formatDateRange(entry.startDate, entry.endDate, entry.isCurrent) ||
          entry.date?.trim() ||
          '';
        const header = [
          entry.title,
          entry.subtitle?.trim() ? `— ${entry.subtitle.trim()}` : '',
          dateStr ? `(${dateStr})` : '',
        ]
          .filter(Boolean)
          .join(' ');
        const lines = [header];
        if (entry.location?.trim()) lines.push(`Location: ${entry.location.trim()}`);
        if (entry.description?.trim()) lines.push(entry.description.trim());
        for (const h of entry.highlights) {
          if (h.trim()) lines.push(`• ${h.trim()}`);
        }
        if (entry.technologies.length > 0) {
          lines.push(`Technologies: ${entry.technologies.join(', ')}`);
        }
        if (entry.links.length > 0) {
          lines.push(
            `Links: ${entry.links.map((l) => `${l.label} (${l.url})`).join('; ')}`
          );
        }
        return lines.join('\n');
      });
      blocks.push(`${cs.title.toUpperCase()}\n${entries.join('\n\n')}`);
    }
  }

  return blocks.join('\n\n');
}

export function triggerDownloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

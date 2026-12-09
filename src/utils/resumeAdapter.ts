import {
  API_CORE_SECTION_KEYS,
  ApiCommitEntity,
  ApiCoreSectionKey,
  ApiCreateCustomSectionInput,
  ApiCreateLinkInput,
  ApiCreateResumeDataInput,
  ApiLinkItem,
  ApiResumeData,
  ApiResumeHistoryGraph,
  ApiResumeWithGraph,
  ApiStructuralDiffResult,
  ApiUpdateCustomSectionInput,
  ApiUpdateLinkInput,
  ApiUpdateResumeDataInput,
  ApiUpdateSkillItemInput,
} from '../types/api';
import type {
  PersonalProfile,
  ResumeBranch,
  ResumeData,
  ResumeVersion,
  SemanticDiffResult,
} from '../types/resume';

const CUSTOM_PREFIX = 'custom:';
const CORE_SET = new Set<string>(API_CORE_SECTION_KEYS);

function optionalTrimmed(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function deriveProfileLinksProjection(links: readonly ApiLinkItem[]): {
  website?: string;
  github?: string;
  linkedin?: string;
  customLinks?: { label: string; url: string }[];
} {
  let github: string | undefined;
  let linkedin: string | undefined;
  let website: string | undefined;
  const customLinks: { label: string; url: string }[] = [];

  for (const link of links) {
    const labelLower = link.label.trim().toLowerCase();
    if (labelLower === 'github' && !github) {
      github = link.url;
    } else if (labelLower === 'linkedin' && !linkedin) {
      linkedin = link.url;
    } else if ((labelLower === 'website' || labelLower === 'portfolio') && !website) {
      website = link.url;
    } else {
      customLinks.push({ label: link.label, url: link.url });
    }
  }

  return {
    ...(website ? { website } : {}),
    ...(github ? { github } : {}),
    ...(linkedin ? { linkedin } : {}),
    ...(customLinks.length > 0 ? { customLinks } : {}),
  };
}

export function setLinksAndProjectProfile(
  profile: PersonalProfile,
  nextLinks: ApiLinkItem[]
): { links: ApiLinkItem[]; profile: PersonalProfile } {
  const { website: _w, github: _g, linkedin: _l, customLinks: _c, ...restProfile } = profile;
  const projected = deriveProfileLinksProjection(nextLinks);
  return {
    links: nextLinks,
    profile: {
      ...restProfile,
      ...projected,
    },
  };
}

function createTempLinkId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `link-temp-${crypto.randomUUID()}`;
  }
  return `link-temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Updates one of the convenience profile URL fields (`website` | `github` | `linkedin`)
 * through controlled projection onto the authoritative `links[]` collection.
 */
export function updateConvenienceProfileLink(
  resume: ResumeData,
  kind: 'website' | 'github' | 'linkedin',
  nextUrlRaw: string
): ResumeData {
  const currentLinks = [...(resume.links ?? [])];
  const matchesKind = (label: string): boolean => {
    const lower = label.trim().toLowerCase();
    if (kind === 'website') return lower === 'website' || lower === 'portfolio';
    return lower === kind;
  };
  const defaultLabel =
    kind === 'github' ? 'GitHub' : kind === 'linkedin' ? 'LinkedIn' : 'Website';

  const existingIdx = currentLinks.findIndex((l) => matchesKind(l.label));
  const trimmedUrl = nextUrlRaw.trim();

  if (!trimmedUrl) {
    if (existingIdx !== -1) {
      currentLinks.splice(existingIdx, 1);
    }
  } else if (existingIdx !== -1) {
    currentLinks[existingIdx] = {
      ...currentLinks[existingIdx],
      url: trimmedUrl,
    };
  } else {
    currentLinks.push({
      id: createTempLinkId(),
      label: defaultLabel,
      url: trimmedUrl,
    });
  }

  const synced = setLinksAndProjectProfile(resume.profile, currentLinks);
  return {
    ...resume,
    links: synced.links,
    profile: synced.profile,
  };
}

/**
 * Converts a canonical backend `ApiResumeData` snapshot into the UI `ResumeData` model.
 */
export function fromApiSnapshotToUiResumeData(
  snap: ApiResumeData,
  context: { resumeId: string; branchId: string; versionId: string }
): ResumeData {
  const derivedProfileLinks = deriveProfileLinksProjection(snap.links);

  return {
    id: context.resumeId,
    versionId: context.versionId,
    branchId: context.branchId,
    schemaVersion: 2,
    profile: {
      fullName: snap.personalInfo.fullName,
      title: snap.personalInfo.headline ?? '',
      email: snap.personalInfo.email ?? '',
      phone: snap.personalInfo.phone ?? '',
      location: snap.personalInfo.location ?? '',
      ...derivedProfileLinks,
    },
    summary: {
      text: snap.summary ?? '',
    },
    links: snap.links.map((l) => ({ ...l })),
    experience: snap.experience.map((exp) => ({
      id: exp.id,
      company: exp.company,
      role: exp.position,
      location: exp.location ?? '',
      startDate: exp.startDate ?? '',
      endDate: exp.endDate ?? '',
      current: exp.isCurrent,
      ...(exp.description !== undefined ? { description: exp.description } : {}),
      bullets: [...exp.highlights],
      techStack: [...exp.technologies],
    })),
    education: snap.education.map((edu) => ({
      id: edu.id,
      institution: edu.institution,
      degree: edu.degree ?? '',
      fieldOfStudy: edu.fieldOfStudy ?? '',
      location: edu.location ?? '',
      startDate: edu.startDate ?? '',
      endDate: edu.endDate ?? '',
      isCurrent: edu.isCurrent,
      ...(edu.description !== undefined ? { description: edu.description } : {}),
      ...(edu.grade !== undefined ? { gpa: edu.grade } : {}),
      honors: [...edu.honors],
      coursework: [...edu.coursework],
    })),
    projects: snap.projects.map((proj) => ({
      id: proj.id,
      name: proj.name,
      tagline: proj.tagline ?? '',
      ...(proj.role !== undefined ? { role: proj.role } : {}),
      ...(proj.url !== undefined ? { url: proj.url } : {}),
      ...(proj.githubUrl !== undefined ? { githubUrl: proj.githubUrl } : {}),
      ...(proj.startDate !== undefined ? { startDate: proj.startDate } : {}),
      ...(proj.endDate !== undefined ? { endDate: proj.endDate } : {}),
      isCurrent: proj.isCurrent,
      ...(proj.description !== undefined ? { description: proj.description } : {}),
      bullets: [...proj.highlights],
      techStack: [...proj.technologies],
      metrics: [...proj.metrics],
    })),
    skillCategories: snap.skillCategories.map((cat) => ({
      id: cat.id,
      categoryName: cat.category,
      skills: cat.skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        ...(skill.level !== undefined ? { level: skill.level } : {}),
      })),
    })),
    certifications: snap.certifications.map((cert) => ({
      id: cert.id,
      name: cert.name,
      issuer: cert.issuer ?? '',
      issueDate: cert.issueDate ?? '',
      ...(cert.expiryDate !== undefined ? { expiryDate: cert.expiryDate } : {}),
      ...(cert.credentialId !== undefined ? { credentialId: cert.credentialId } : {}),
      ...(cert.url !== undefined ? { credentialUrl: cert.url } : {}),
    })),
    achievements: snap.achievements.map((ach) => ({
      id: ach.id,
      title: ach.title,
      description: ach.description ?? '',
      ...(ach.issuer !== undefined ? { issuer: ach.issuer } : {}),
      ...(ach.date !== undefined ? { date: ach.date } : {}),
      ...(ach.metric !== undefined ? { metric: ach.metric } : {}),
    })),
    publications: snap.publications.map((pub) => ({
      id: pub.id,
      title: pub.title,
      publisher: pub.publisher ?? '',
      date: pub.date ?? '',
      ...(pub.url !== undefined ? { url: pub.url } : {}),
      authors: [...pub.authors],
    })),
    customSections: snap.customSections.map((cs) => ({
      id: cs.id,
      title: cs.title,
      entries: cs.entries.map((entry) => ({
        ...entry,
        highlights: [...entry.highlights],
        technologies: [...entry.technologies],
        links: entry.links.map((l) => ({ ...l })),
      })),
    })),
    sectionOrder: [...snap.sectionOrder],
    visibleSections: {
      summary: true,
      experience: true,
      projects: true,
      skills: true,
      education: true,
      certifications: true,
      achievements: true,
      publications: true,
      links: true,
      ...snap.visibleSections,
    },
  };
}

export function fromApiCommitEntity(
  commit: ApiCommitEntity,
  fallbackBranchId: string
): ResumeVersion {
  const effectiveBranchId = commit.branchId ?? fallbackBranchId;
  return {
    id: commit.id,
    branchId: effectiveBranchId,
    parentVersionIds: [...commit.parentCommitIds],
    timestamp: commit.createdAt,
    author: commit.snapshot.personalInfo.fullName,
    commitMessage: commit.message,
    changeSummary: [],
    changeCategory: commit.category,
    resumeData: fromApiSnapshotToUiResumeData(commit.snapshot, {
      resumeId: commit.resumeId,
      branchId: effectiveBranchId,
      versionId: commit.id,
    }),
  };
}

/**
 * Converts a canonical backend ResumeWithGraph (schemaVersion: 2) into the UI workspace model,
 * preserving all backend UUIDs, customSections, links, sectionOrder, and visibleSections.
 */
export function fromApiResumeGraph(graph: ApiResumeWithGraph): {
  resumeId: string;
  branchId: string;
  versionId: string;
  branches: ResumeBranch[];
  versions: ResumeVersion[];
  resumeData: ResumeData;
} {
  const { resume, branches: apiBranches, activeBranch, headCommit } = graph;
  const resumeData = fromApiSnapshotToUiResumeData(headCommit.snapshot, {
    resumeId: resume.id,
    branchId: activeBranch.id,
    versionId: headCommit.id,
  });

  const branches: ResumeBranch[] = apiBranches.map((b) => ({
    id: b.id,
    name: b.name,
    displayName: b.displayName,
    color: b.color,
    description: b.description,
    targetRole: resume.title,
    headVersionId: b.headCommitId ?? headCommit.id,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    isDefault: b.isDefault,
  }));

  const headVersion: ResumeVersion = {
    id: headCommit.id,
    branchId: headCommit.branchId ?? activeBranch.id,
    parentVersionIds: [...headCommit.parentCommitIds],
    timestamp: headCommit.createdAt,
    author: headCommit.snapshot.personalInfo.fullName,
    commitMessage: headCommit.message,
    changeSummary: [],
    changeCategory: headCommit.category,
    resumeData,
  };

  return {
    resumeId: resume.id,
    branchId: activeBranch.id,
    versionId: headCommit.id,
    branches,
    versions: [headVersion],
    resumeData,
  };
}

/**
 * Converts a UI ResumeData structure into a strict backend CreateResumeDataInput payload.
 * Strips all client-generated entity IDs and frontend-only fields, resolves custom section
 * references to `custom-index:<n>` placeholders, and guarantees complete sectionOrder integrity.
 */
export function toApiCreateResumeInput(uiResume: ResumeData): ApiCreateResumeDataInput {
  const customIdToIndex = new Map<string, number>();
  const customSections: ApiCreateCustomSectionInput[] = (uiResume.customSections ?? []).map(
    (cs, idx) => {
      if (cs.id) {
        customIdToIndex.set(`${CUSTOM_PREFIX}${cs.id}`, idx);
      }
      return {
        title: cs.title.trim() || `Custom Section ${idx + 1}`,
        entries: cs.entries.map((entry) => ({
          title: entry.title.trim() || 'Entry',
          ...(entry.subtitle !== undefined ? { subtitle: entry.subtitle } : {}),
          ...(entry.description !== undefined ? { description: entry.description } : {}),
          ...(entry.date !== undefined ? { date: entry.date } : {}),
          ...(entry.startDate !== undefined ? { startDate: entry.startDate } : {}),
          ...(entry.endDate !== undefined ? { endDate: entry.endDate } : {}),
          ...(entry.isCurrent !== undefined ? { isCurrent: entry.isCurrent } : {}),
          ...(entry.location !== undefined ? { location: entry.location } : {}),
          highlights: [...entry.highlights],
          technologies: [...entry.technologies],
          links: entry.links
            .filter((l) => l.label.trim().length > 0 && l.url.trim().length > 0)
            .map((l) => ({ label: l.label.trim(), url: l.url.trim() })),
        })),
      };
    }
  );

  const links: ApiCreateLinkInput[] = [];
  if (uiResume.links !== undefined) {
    for (const link of uiResume.links) {
      const cleanLabel = link.label.trim();
      const cleanUrl = optionalTrimmed(link.url);
      if (!cleanLabel || !cleanUrl) continue;
      links.push({ label: cleanLabel, url: cleanUrl });
    }
  } else {
    const pushLink = (label: string, url: string | undefined) => {
      const cleanUrl = optionalTrimmed(url);
      const cleanLabel = label.trim();
      if (!cleanUrl || !cleanLabel) return;
      if (!links.some((l) => l.label === cleanLabel && l.url === cleanUrl)) {
        links.push({ label: cleanLabel, url: cleanUrl });
      }
    };
    pushLink('Website', uiResume.profile.website);
    pushLink('GitHub', uiResume.profile.github);
    pushLink('LinkedIn', uiResume.profile.linkedin);
    for (const custom of uiResume.profile.customLinks ?? []) {
      pushLink(custom.label, custom.url);
    }
  }

  const mapRefToCreateRef = (key: string): string | null => {
    if (CORE_SET.has(key)) return key;
    if (customIdToIndex.has(key)) {
      return `custom-index:${customIdToIndex.get(key)}`;
    }
    if (key.startsWith('custom-index:')) {
      const idx = Number.parseInt(key.slice('custom-index:'.length), 10);
      if (Number.isInteger(idx) && idx >= 0 && idx < customSections.length) {
        return key;
      }
    }
    return null;
  };

  const sectionOrder: string[] = [];
  const seenOrder = new Set<string>();
  for (const rawKey of uiResume.sectionOrder ?? []) {
    const mapped = mapRefToCreateRef(rawKey);
    if (mapped && !seenOrder.has(mapped)) {
      seenOrder.add(mapped);
      sectionOrder.push(mapped);
    }
  }

  // Legacy UI sectionOrder may omit 'links' — insert it right after 'summary' when missing
  if (!seenOrder.has('links')) {
    const summaryIdx = sectionOrder.indexOf('summary');
    if (summaryIdx !== -1) {
      sectionOrder.splice(summaryIdx + 1, 0, 'links');
    } else {
      sectionOrder.unshift('links');
    }
    seenOrder.add('links');
  }

  for (const coreKey of API_CORE_SECTION_KEYS as readonly ApiCoreSectionKey[]) {
    if (!seenOrder.has(coreKey)) {
      seenOrder.add(coreKey);
      sectionOrder.push(coreKey);
    }
  }

  for (let i = 0; i < customSections.length; i++) {
    const ref = `custom-index:${i}`;
    if (!seenOrder.has(ref)) {
      seenOrder.add(ref);
      sectionOrder.push(ref);
    }
  }

  const visibleSections: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(uiResume.visibleSections ?? {})) {
    const mapped = mapRefToCreateRef(k);
    if (mapped && typeof v === 'boolean') {
      visibleSections[mapped] = v;
    }
  }

  const experience = uiResume.experience
    .filter((exp) => exp.company.trim().length > 0 || exp.role.trim().length > 0)
    .map((exp) => ({
      company: exp.company.trim() || 'Organization',
      position: exp.role.trim() || 'Contributor',
      ...(optionalTrimmed(exp.location) ? { location: exp.location.trim() } : {}),
      ...(optionalTrimmed(exp.startDate) ? { startDate: exp.startDate.trim() } : {}),
      ...(optionalTrimmed(exp.endDate) ? { endDate: exp.endDate.trim() } : {}),
      isCurrent: Boolean(exp.current),
      ...(optionalTrimmed(exp.description) ? { description: exp.description!.trim() } : {}),
      highlights: [...exp.bullets],
      technologies: [...exp.techStack],
    }));

  const education = uiResume.education
    .filter((edu) => edu.institution.trim().length > 0)
    .map((edu) => ({
      institution: edu.institution.trim(),
      ...(optionalTrimmed(edu.degree) ? { degree: edu.degree.trim() } : {}),
      ...(optionalTrimmed(edu.fieldOfStudy) ? { fieldOfStudy: edu.fieldOfStudy.trim() } : {}),
      ...(optionalTrimmed(edu.location) ? { location: edu.location.trim() } : {}),
      ...(optionalTrimmed(edu.startDate) ? { startDate: edu.startDate.trim() } : {}),
      ...(optionalTrimmed(edu.endDate) ? { endDate: edu.endDate.trim() } : {}),
      isCurrent: Boolean(edu.isCurrent),
      ...(optionalTrimmed(edu.gpa) ? { grade: edu.gpa!.trim() } : {}),
      ...(optionalTrimmed(edu.description) ? { description: edu.description!.trim() } : {}),
      honors: [...(edu.honors ?? [])],
      coursework: [...(edu.coursework ?? [])],
    }));

  const projects = uiResume.projects
    .filter((proj) => proj.name.trim().length > 0)
    .map((proj) => ({
      name: proj.name.trim(),
      ...(optionalTrimmed(proj.tagline) ? { tagline: proj.tagline.trim() } : {}),
      ...(optionalTrimmed(proj.role) ? { role: proj.role!.trim() } : {}),
      ...(optionalTrimmed(proj.url) ? { url: proj.url!.trim() } : {}),
      ...(optionalTrimmed(proj.githubUrl) ? { githubUrl: proj.githubUrl!.trim() } : {}),
      ...(optionalTrimmed(proj.startDate) ? { startDate: proj.startDate!.trim() } : {}),
      ...(optionalTrimmed(proj.endDate) ? { endDate: proj.endDate!.trim() } : {}),
      isCurrent: Boolean(proj.isCurrent),
      ...(optionalTrimmed(proj.description) ? { description: proj.description!.trim() } : {}),
      highlights: [...proj.bullets],
      technologies: [...proj.techStack],
      metrics: [...(proj.metrics ?? [])],
    }));

  const skillCategories = uiResume.skillCategories
    .filter((cat) => cat.categoryName.trim().length > 0)
    .map((cat) => ({
      category: cat.categoryName.trim(),
      skills: cat.skills
        .filter((s) => s.name.trim().length > 0)
        .map((s) => ({
          name: s.name.trim(),
          ...(s.level !== undefined && s.level !== null ? { level: s.level } : {}),
        })),
    }));

  const certifications = uiResume.certifications
    .filter((cert) => cert.name.trim().length > 0)
    .map((cert) => ({
      name: cert.name.trim(),
      ...(optionalTrimmed(cert.issuer) ? { issuer: cert.issuer.trim() } : {}),
      ...(optionalTrimmed(cert.issueDate) ? { issueDate: cert.issueDate.trim() } : {}),
      ...(optionalTrimmed(cert.expiryDate) ? { expiryDate: cert.expiryDate!.trim() } : {}),
      ...(optionalTrimmed(cert.credentialUrl) ? { url: cert.credentialUrl!.trim() } : {}),
      ...(optionalTrimmed(cert.credentialId) ? { credentialId: cert.credentialId!.trim() } : {}),
    }));

  const achievements = uiResume.achievements
    .filter((ach) => ach.title.trim().length > 0)
    .map((ach) => ({
      title: ach.title.trim(),
      ...(optionalTrimmed(ach.issuer) ? { issuer: ach.issuer!.trim() } : {}),
      ...(optionalTrimmed(ach.date) ? { date: ach.date!.trim() } : {}),
      ...(optionalTrimmed(ach.description) ? { description: ach.description.trim() } : {}),
      ...(optionalTrimmed(ach.metric) ? { metric: ach.metric!.trim() } : {}),
    }));

  const publications = uiResume.publications
    .filter((pub) => pub.title.trim().length > 0)
    .map((pub) => ({
      title: pub.title.trim(),
      ...(optionalTrimmed(pub.publisher) ? { publisher: pub.publisher.trim() } : {}),
      ...(optionalTrimmed(pub.date) ? { date: pub.date.trim() } : {}),
      ...(optionalTrimmed(pub.url) ? { url: pub.url!.trim() } : {}),
      authors: [...(pub.authors ?? [])],
    }));

  return {
    personalInfo: {
      fullName: uiResume.profile.fullName.trim() || 'Untitled Candidate',
      ...(optionalTrimmed(uiResume.profile.title) ? { headline: uiResume.profile.title.trim() } : {}),
      ...(optionalTrimmed(uiResume.profile.email) ? { email: uiResume.profile.email.trim() } : {}),
      ...(optionalTrimmed(uiResume.profile.phone) ? { phone: uiResume.profile.phone.trim() } : {}),
      ...(optionalTrimmed(uiResume.profile.location) ? { location: uiResume.profile.location.trim() } : {}),
    },
    summary: uiResume.summary.text ?? '',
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
  };
}

/**
 * Converts a UI `ResumeData` draft into `ApiUpdateResumeDataInput` for creating a commit
 * against a known parent `ApiResumeData` snapshot:
 * - Preserves backend UUIDs for entities that exist in `baseSnapshot` (maintaining structural diff identity).
 * - Omits temporary client-generated IDs (e.g. `exp-173...`) so the backend mints real UUIDs.
 * - Sends cleared empty strings on existing entities so field removals take effect cleanly.
 */
export function toApiUpdateResumeInput(
  uiResume: ResumeData,
  baseSnapshot: ApiResumeData
): ApiUpdateResumeDataInput {
  const existingExpIds = new Set(baseSnapshot.experience.map((e) => e.id));
  const existingEduIds = new Set(baseSnapshot.education.map((e) => e.id));
  const existingProjIds = new Set(baseSnapshot.projects.map((p) => p.id));
  const existingSkillCatMap = new Map(baseSnapshot.skillCategories.map((c) => [c.id, c]));
  const existingCertIds = new Set(baseSnapshot.certifications.map((c) => c.id));
  const existingAchIds = new Set(baseSnapshot.achievements.map((a) => a.id));
  const existingPubIds = new Set(baseSnapshot.publications.map((p) => p.id));
  const existingCustomMap = new Map(baseSnapshot.customSections.map((cs) => [cs.id, cs]));

  const newCustomIdToIndex = new Map<string, number>();
  let nextNewCustomIdx = 0;

  const customSections: ApiUpdateCustomSectionInput[] = (uiResume.customSections ?? []).map(
    (cs, idx) => {
      const matchedCustom = existingCustomMap.get(cs.id);
      if (!matchedCustom && cs.id) {
        newCustomIdToIndex.set(`${CUSTOM_PREFIX}${cs.id}`, nextNewCustomIdx++);
      }
      const existingEntries = new Map((matchedCustom?.entries ?? []).map((e) => [e.id, e]));

      return {
        ...(matchedCustom ? { id: cs.id } : {}),
        title: cs.title.trim() || `Custom Section ${idx + 1}`,
        entries: cs.entries.map((entry) => {
          const matchedEntry = existingEntries.get(entry.id);
          const existingEntryLinks = new Set((matchedEntry?.links ?? []).map((l) => l.id));
          return {
            ...(matchedEntry ? { id: entry.id } : {}),
            title: entry.title.trim() || 'Entry',
            subtitle: entry.subtitle ?? '',
            description: entry.description ?? '',
            date: entry.date ?? '',
            startDate: entry.startDate ?? '',
            endDate: entry.endDate ?? '',
            ...(entry.isCurrent !== undefined ? { isCurrent: entry.isCurrent } : {}),
            location: entry.location ?? '',
            highlights: [...entry.highlights],
            technologies: [...entry.technologies],
            links: entry.links
              .filter((l) => l.label.trim().length > 0 && l.url.trim().length > 0)
              .map((l) => ({
                ...(existingEntryLinks.has(l.id) ? { id: l.id } : {}),
                label: l.label.trim(),
                url: l.url.trim(),
              })),
          };
        }),
      };
    }
  );

  const existingLinkIds = new Set(baseSnapshot.links.map((l) => l.id));
  const links: ApiUpdateLinkInput[] = [];

  if (uiResume.links !== undefined) {
    for (const link of uiResume.links) {
      const cleanLabel = link.label.trim();
      const cleanUrl = optionalTrimmed(link.url);
      if (!cleanLabel || !cleanUrl) continue;
      links.push({
        ...(link.id && existingLinkIds.has(link.id) ? { id: link.id } : {}),
        label: cleanLabel,
        url: cleanUrl,
      });
    }
  } else {
    const usedLinkIds = new Set<string>();
    const pushUpdateLink = (label: string, url: string | undefined) => {
      const cleanUrl = optionalTrimmed(url);
      const cleanLabel = label.trim();
      if (!cleanUrl || !cleanLabel) return;
      if (links.some((l) => l.label === cleanLabel && l.url === cleanUrl)) return;

      const matched = baseSnapshot.links.find(
        (existing) =>
          !usedLinkIds.has(existing.id) &&
          existing.label.trim().toLowerCase() === cleanLabel.toLowerCase()
      );
      if (matched) {
        usedLinkIds.add(matched.id);
      }
      links.push({
        ...(matched ? { id: matched.id } : {}),
        label: cleanLabel,
        url: cleanUrl,
      });
    };

    const existingWebsiteLink = baseSnapshot.links.find((l) => {
      const lbl = l.label.trim().toLowerCase();
      return (
        (lbl === 'website' || lbl === 'portfolio') &&
        l.url === optionalTrimmed(uiResume.profile.website)
      );
    });

    pushUpdateLink(existingWebsiteLink?.label ?? 'Website', uiResume.profile.website);
    pushUpdateLink('GitHub', uiResume.profile.github);
    pushUpdateLink('LinkedIn', uiResume.profile.linkedin);
    for (const custom of uiResume.profile.customLinks ?? []) {
      pushUpdateLink(custom.label, custom.url);
    }
  }

  const mapRefForUpdate = (key: string): string | null => {
    if (CORE_SET.has(key)) return key;
    if (key.startsWith(CUSTOM_PREFIX)) {
      const id = key.slice(CUSTOM_PREFIX.length);
      if (existingCustomMap.has(id)) return key;
      if (newCustomIdToIndex.has(key)) {
        return `custom-index:${newCustomIdToIndex.get(key)}`;
      }
    }
    return null;
  };

  const sectionOrder: string[] = [];
  const seenOrder = new Set<string>();
  for (const rawKey of uiResume.sectionOrder ?? []) {
    const mapped = mapRefForUpdate(rawKey);
    if (mapped && !seenOrder.has(mapped)) {
      seenOrder.add(mapped);
      sectionOrder.push(mapped);
    }
  }
  for (const coreKey of API_CORE_SECTION_KEYS as readonly ApiCoreSectionKey[]) {
    if (!seenOrder.has(coreKey)) {
      seenOrder.add(coreKey);
      sectionOrder.push(coreKey);
    }
  }
  for (const cs of existingCustomMap.values()) {
    const stillExists = (uiResume.customSections ?? []).some((u) => u.id === cs.id);
    const ref = `${CUSTOM_PREFIX}${cs.id}`;
    if (stillExists && !seenOrder.has(ref)) {
      seenOrder.add(ref);
      sectionOrder.push(ref);
    }
  }
  for (const ref of newCustomIdToIndex.values()) {
    const placeholder = `custom-index:${ref}`;
    if (!seenOrder.has(placeholder)) {
      seenOrder.add(placeholder);
      sectionOrder.push(placeholder);
    }
  }

  const visibleSections: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(uiResume.visibleSections ?? {})) {
    const mapped = mapRefForUpdate(k);
    if (mapped && typeof v === 'boolean') {
      visibleSections[mapped] = v;
    }
  }

  return {
    personalInfo: {
      fullName: uiResume.profile.fullName.trim() || 'Untitled Candidate',
      headline: uiResume.profile.title.trim(),
      email: uiResume.profile.email.trim(),
      phone: uiResume.profile.phone.trim(),
      location: uiResume.profile.location.trim(),
    },
    summary: uiResume.summary.text ?? '',
    links,
    experience: uiResume.experience
      .filter((exp) => exp.company.trim().length > 0 || exp.role.trim().length > 0)
      .map((exp) => ({
        ...(existingExpIds.has(exp.id) ? { id: exp.id } : {}),
        company: exp.company.trim() || 'Organization',
        position: exp.role.trim() || 'Contributor',
        location: exp.location.trim(),
        startDate: exp.startDate.trim(),
        endDate: exp.endDate.trim(),
        isCurrent: Boolean(exp.current),
        description: exp.description !== undefined ? exp.description.trim() : '',
        highlights: [...exp.bullets],
        technologies: [...exp.techStack],
      })),
    education: uiResume.education
      .filter((edu) => edu.institution.trim().length > 0)
      .map((edu) => ({
        ...(existingEduIds.has(edu.id) ? { id: edu.id } : {}),
        institution: edu.institution.trim(),
        degree: edu.degree.trim(),
        fieldOfStudy: edu.fieldOfStudy.trim(),
        location: edu.location.trim(),
        startDate: edu.startDate.trim(),
        endDate: edu.endDate.trim(),
        isCurrent: Boolean(edu.isCurrent),
        grade: edu.gpa ? edu.gpa.trim() : '',
        description: edu.description ? edu.description.trim() : '',
        honors: [...(edu.honors ?? [])],
        coursework: [...(edu.coursework ?? [])],
      })),
    projects: uiResume.projects
      .filter((proj) => proj.name.trim().length > 0)
      .map((proj) => ({
        ...(existingProjIds.has(proj.id) ? { id: proj.id } : {}),
        name: proj.name.trim(),
        tagline: proj.tagline.trim(),
        role: proj.role ? proj.role.trim() : '',
        url: proj.url ? proj.url.trim() : '',
        githubUrl: proj.githubUrl ? proj.githubUrl.trim() : '',
        startDate: proj.startDate ? proj.startDate.trim() : '',
        endDate: proj.endDate ? proj.endDate.trim() : '',
        isCurrent: Boolean(proj.isCurrent),
        description: proj.description ? proj.description.trim() : '',
        highlights: [...proj.bullets],
        technologies: [...proj.techStack],
        metrics: [...(proj.metrics ?? [])],
      })),
    skillCategories: uiResume.skillCategories
      .filter((cat) => cat.categoryName.trim().length > 0)
      .map((cat) => {
        const matchedCat = existingSkillCatMap.get(cat.id);
        const existingSkillsMap = new Map((matchedCat?.skills ?? []).map((s) => [s.id, s]));
        return {
          ...(matchedCat ? { id: cat.id } : {}),
          category: cat.categoryName.trim(),
          skills: cat.skills
            .filter((s) => s.name.trim().length > 0)
            .map((s) => {
              const existingSkill = s.id ? existingSkillsMap.get(s.id) : undefined;
              const skillOut: ApiUpdateSkillItemInput = {
                ...(existingSkill ? { id: existingSkill.id } : {}),
                name: s.name.trim(),
              };
              if (s.level !== undefined && s.level !== null) {
                skillOut.level = s.level;
              } else if (existingSkill?.level !== undefined) {
                skillOut.level = null;
              }
              return skillOut;
            }),
        };
      }),
    certifications: uiResume.certifications
      .filter((cert) => cert.name.trim().length > 0)
      .map((cert) => ({
        ...(existingCertIds.has(cert.id) ? { id: cert.id } : {}),
        name: cert.name.trim(),
        issuer: cert.issuer.trim(),
        issueDate: cert.issueDate.trim(),
        expiryDate: cert.expiryDate ? cert.expiryDate.trim() : '',
        url: cert.credentialUrl ? cert.credentialUrl.trim() : '',
        credentialId: cert.credentialId ? cert.credentialId.trim() : '',
      })),
    achievements: uiResume.achievements
      .filter((ach) => ach.title.trim().length > 0)
      .map((ach) => ({
        ...(existingAchIds.has(ach.id) ? { id: ach.id } : {}),
        title: ach.title.trim(),
        issuer: ach.issuer ? ach.issuer.trim() : '',
        date: ach.date ? ach.date.trim() : '',
        description: ach.description.trim(),
        metric: ach.metric ? ach.metric.trim() : '',
      })),
    publications: uiResume.publications
      .filter((pub) => pub.title.trim().length > 0)
      .map((pub) => ({
        ...(existingPubIds.has(pub.id) ? { id: pub.id } : {}),
        title: pub.title.trim(),
        publisher: pub.publisher.trim(),
        date: pub.date.trim(),
        url: pub.url ? pub.url.trim() : '',
        authors: [...(pub.authors ?? [])],
      })),
    customSections,
    sectionOrder,
    visibleSections,
  };
}

export function fromApiHistoryToVersions(
  history: ApiResumeHistoryGraph,
  authorName: string,
  fallbackResumeData: ResumeData,
  loadedCommitsById: Record<string, ResumeData> = {}
): ResumeVersion[] {
  return history.commits.map((c) => {
    const cachedSnap = loadedCommitsById[c.id];
    const counts = c.entityCounts;
    return {
      id: c.id,
      branchId: c.branchId ?? history.branches[0]?.id ?? '',
      parentVersionIds: [...c.parentCommitIds],
      timestamp: c.createdAt,
      author: authorName,
      commitMessage: c.message,
      changeSummary: [
        `${counts.experience} role(s), ${counts.projects} project(s), ${counts.skills} skill(s), ${counts.education} education`,
      ],
      changeCategory: c.category,
      resumeData: cachedSnap ?? fallbackResumeData,
    };
  });
}

export function fromApiStructuralDiff(diff: ApiStructuralDiffResult): SemanticDiffResult {
  return {
    fromVersionId: diff.fromCommitId,
    toVersionId: diff.toCommitId,
    fromBranchName: diff.fromBranchName,
    toBranchName: diff.toBranchName,
    level1_sections: diff.level1Sections,
    level2_entities: diff.level2Entities,
    level3_attributes: diff.level3Attributes,
    level4_semanticMeaning: diff.level4SemanticMeaning,
    stats: diff.stats,
  };
}

/**
 * Converts the current frontend working `ResumeData` draft into a canonical `ApiResumeData`
 * snapshot WITHOUT mutating `uiResume` or discarding temporary frontend entity IDs.
 * Every existing `id` (including unsaved local `exp-*` / `proj-*` IDs) is preserved verbatim.
 */
export function toApiDraftSnapshotForAnalysis(uiResume: ResumeData): ApiResumeData {
  const customIdMap = new Map<string, string>();
  const customSections = (uiResume.customSections ?? []).map((cs, idx) => {
    const id = cs.id || `draft-custom-${idx}`;
    customIdMap.set(`${CUSTOM_PREFIX}${id}`, `${CUSTOM_PREFIX}${id}`);
    return {
      id,
      title: cs.title.trim() || `Custom Section ${idx + 1}`,
      entries: cs.entries.map((entry, eIdx) => ({
        id: entry.id || `${id}-entry-${eIdx}`,
        title: entry.title.trim() || 'Entry',
        ...(optionalTrimmed(entry.subtitle) ? { subtitle: entry.subtitle.trim() } : {}),
        ...(optionalTrimmed(entry.description) ? { description: entry.description.trim() } : {}),
        ...(optionalTrimmed(entry.date) ? { date: entry.date.trim() } : {}),
        ...(optionalTrimmed(entry.startDate) ? { startDate: entry.startDate.trim() } : {}),
        ...(optionalTrimmed(entry.endDate) ? { endDate: entry.endDate.trim() } : {}),
        isCurrent: Boolean(entry.isCurrent),
        ...(optionalTrimmed(entry.location) ? { location: entry.location.trim() } : {}),
        highlights: [...entry.highlights],
        technologies: [...entry.technologies],
        links: entry.links
          .filter((l) => l.label.trim().length > 0 && l.url.trim().length > 0)
          .map((l, lIdx) => ({
            id: l.id || `${id}-link-${lIdx}`,
            label: l.label.trim(),
            url: l.url.trim(),
          })),
      })),
    };
  });

  const links: ApiResumeData['links'] = [];
  if (uiResume.links !== undefined) {
    uiResume.links.forEach((l, i) => {
      const cleanLabel = l.label.trim();
      const cleanUrl = optionalTrimmed(l.url);
      if (!cleanLabel || !cleanUrl) return;
      links.push({
        id: l.id || `link-draft-${i}`,
        label: cleanLabel,
        url: cleanUrl,
      });
    });
  } else {
    const pushLink = (fallbackId: string, label: string, url: string | undefined) => {
      const cleanUrl = optionalTrimmed(url);
      const cleanLabel = label.trim();
      if (!cleanUrl || !cleanLabel) return;
      if (!links.some((l) => l.label === cleanLabel && l.url === cleanUrl)) {
        links.push({
          id: fallbackId,
          label: cleanLabel,
          url: cleanUrl,
        });
      }
    };
    pushLink('link-website', 'Website', uiResume.profile.website);
    pushLink('link-github', 'GitHub', uiResume.profile.github);
    pushLink('link-linkedin', 'LinkedIn', uiResume.profile.linkedin);
    (uiResume.profile.customLinks ?? []).forEach((cl, i) =>
      pushLink(`link-custom-${i}`, cl.label, cl.url)
    );
  }

  const visibleSections: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(uiResume.visibleSections ?? {})) {
    if (CORE_SET.has(k) || k.startsWith(CUSTOM_PREFIX)) {
      visibleSections[k] = Boolean(v);
    }
  }

  const sectionOrder: string[] = [];
  for (const key of uiResume.sectionOrder ?? API_CORE_SECTION_KEYS) {
    if ((CORE_SET.has(key) || key.startsWith(CUSTOM_PREFIX)) && !sectionOrder.includes(key)) {
      sectionOrder.push(key);
    }
  }
  for (const coreKey of API_CORE_SECTION_KEYS) {
    if (!sectionOrder.includes(coreKey)) {
      sectionOrder.push(coreKey);
    }
  }
  for (const cs of customSections) {
    const ref = `${CUSTOM_PREFIX}${cs.id}`;
    if (!sectionOrder.includes(ref)) {
      sectionOrder.push(ref);
    }
  }

  return {
    schemaVersion: 2,
    personalInfo: {
      fullName: uiResume.profile.fullName.trim() || 'Untitled Candidate',
      ...(optionalTrimmed(uiResume.profile.title) ? { headline: uiResume.profile.title.trim() } : {}),
      ...(optionalTrimmed(uiResume.profile.email) ? { email: uiResume.profile.email.trim() } : {}),
      ...(optionalTrimmed(uiResume.profile.phone) ? { phone: uiResume.profile.phone.trim() } : {}),
      ...(optionalTrimmed(uiResume.profile.location) ? { location: uiResume.profile.location.trim() } : {}),
    },
    summary: uiResume.summary?.text ?? '',
    links,
    experience: uiResume.experience
      .filter((e) => e.company.trim().length > 0 || e.role.trim().length > 0)
      .map((e, i) => ({
        id: e.id || `draft-exp-${i}`,
        company: e.company.trim() || 'Organization',
        position: e.role.trim() || 'Contributor',
        ...(optionalTrimmed(e.location) ? { location: e.location.trim() } : {}),
        ...(optionalTrimmed(e.startDate) ? { startDate: e.startDate.trim() } : {}),
        ...(optionalTrimmed(e.endDate) ? { endDate: e.endDate.trim() } : {}),
        isCurrent: Boolean(e.current),
        ...(optionalTrimmed(e.description) ? { description: e.description.trim() } : {}),
        highlights: [...e.bullets],
        technologies: [...e.techStack],
      })),
    education: uiResume.education
      .filter((ed) => ed.institution.trim().length > 0)
      .map((ed, i) => ({
        id: ed.id || `draft-edu-${i}`,
        institution: ed.institution.trim(),
        ...(optionalTrimmed(ed.degree) ? { degree: ed.degree.trim() } : {}),
        ...(optionalTrimmed(ed.fieldOfStudy) ? { fieldOfStudy: ed.fieldOfStudy.trim() } : {}),
        ...(optionalTrimmed(ed.location) ? { location: ed.location.trim() } : {}),
        ...(optionalTrimmed(ed.startDate) ? { startDate: ed.startDate.trim() } : {}),
        ...(optionalTrimmed(ed.endDate) ? { endDate: ed.endDate.trim() } : {}),
        isCurrent: Boolean(ed.isCurrent),
        ...(optionalTrimmed(ed.gpa) ? { grade: ed.gpa.trim() } : {}),
        ...(optionalTrimmed(ed.description) ? { description: ed.description.trim() } : {}),
        honors: [...(ed.honors ?? [])],
        coursework: [...(ed.coursework ?? [])],
      })),
    projects: uiResume.projects
      .filter((p) => p.name.trim().length > 0)
      .map((p, i) => ({
        id: p.id || `draft-proj-${i}`,
        name: p.name.trim(),
        ...(optionalTrimmed(p.tagline) ? { tagline: p.tagline.trim() } : {}),
        ...(optionalTrimmed(p.role) ? { role: p.role.trim() } : {}),
        ...(optionalTrimmed(p.url) ? { url: p.url.trim() } : {}),
        ...(optionalTrimmed(p.githubUrl) ? { githubUrl: p.githubUrl.trim() } : {}),
        ...(optionalTrimmed(p.startDate) ? { startDate: p.startDate.trim() } : {}),
        ...(optionalTrimmed(p.endDate) ? { endDate: p.endDate.trim() } : {}),
        isCurrent: Boolean(p.isCurrent),
        ...(optionalTrimmed(p.description) ? { description: p.description.trim() } : {}),
        highlights: [...p.bullets],
        technologies: [...p.techStack],
        metrics: [...(p.metrics ?? [])],
      })),
    skillCategories: uiResume.skillCategories
      .filter((cat) => cat.categoryName.trim().length > 0)
      .map((cat, cIdx) => ({
        id: cat.id || `draft-cat-${cIdx}`,
        category: cat.categoryName.trim(),
        skills: cat.skills
          .filter((s) => s.name.trim().length > 0)
          .map((s, sIdx) => ({
            id: s.id || `draft-skill-${cIdx}-${sIdx}`,
            name: s.name.trim(),
            ...(s.level !== undefined && s.level !== null ? { level: s.level } : {}),
          })),
      })),
    certifications: uiResume.certifications
      .filter((cert) => cert.name.trim().length > 0)
      .map((cert, i) => ({
        id: cert.id || `draft-cert-${i}`,
        name: cert.name.trim(),
        ...(optionalTrimmed(cert.issuer) ? { issuer: cert.issuer.trim() } : {}),
        ...(optionalTrimmed(cert.issueDate) ? { issueDate: cert.issueDate.trim() } : {}),
        ...(optionalTrimmed(cert.expiryDate) ? { expiryDate: cert.expiryDate.trim() } : {}),
        ...(optionalTrimmed(cert.credentialUrl) ? { url: cert.credentialUrl.trim() } : {}),
        ...(optionalTrimmed(cert.credentialId) ? { credentialId: cert.credentialId.trim() } : {}),
      })),
    achievements: uiResume.achievements
      .filter((ach) => ach.title.trim().length > 0)
      .map((ach, i) => ({
        id: ach.id || `draft-ach-${i}`,
        title: ach.title.trim(),
        ...(optionalTrimmed(ach.issuer) ? { issuer: ach.issuer.trim() } : {}),
        ...(optionalTrimmed(ach.date) ? { date: ach.date.trim() } : {}),
        ...(optionalTrimmed(ach.description) ? { description: ach.description.trim() } : {}),
        ...(optionalTrimmed(ach.metric) ? { metric: ach.metric.trim() } : {}),
      })),
    publications: uiResume.publications
      .filter((pub) => pub.title.trim().length > 0)
      .map((pub, i) => ({
        id: pub.id || `draft-pub-${i}`,
        title: pub.title.trim(),
        ...(optionalTrimmed(pub.publisher) ? { publisher: pub.publisher.trim() } : {}),
        ...(optionalTrimmed(pub.date) ? { date: pub.date.trim() } : {}),
        ...(optionalTrimmed(pub.url) ? { url: pub.url.trim() } : {}),
        authors: [...(pub.authors ?? [])],
      })),
    customSections,
    sectionOrder,
    visibleSections,
  };
}

/**
 * Validates a UI ResumeData draft right before explicit persistence (create or commit),
 * returning actionable human-readable validation errors instead of silently substituting defaults
 * or dropping partially filled items. Incomplete working drafts remain allowed during editing.
 */
export function validateResumeForPersistence(uiResume: ResumeData): string[] {
  const errors: string[] = [];

  if (!uiResume.profile.fullName.trim()) {
    errors.push('Candidate profile full name is required.');
  }

  (uiResume.links ?? []).forEach((link, idx) => {
    const hasLabel = link.label.trim().length > 0;
    const hasUrl = link.url.trim().length > 0;
    if (!hasLabel || !hasUrl) {
      errors.push(`Profile link #${idx + 1} requires both a label and a URL.`);
    }
  });

  uiResume.experience.forEach((exp, idx) => {
    if (!exp.company.trim() || !exp.role.trim()) {
      errors.push(
        `Experience #${idx + 1} requires both a company and a job title.`
      );
    }
  });

  uiResume.education.forEach((edu, idx) => {
    if (!edu.institution.trim()) {
      errors.push(`Education #${idx + 1} requires an academic institution name.`);
    }
  });

  uiResume.projects.forEach((proj, idx) => {
    if (!proj.name.trim()) {
      errors.push(`Project #${idx + 1} requires a project name.`);
    }
  });

  uiResume.skillCategories.forEach((cat, idx) => {
    if (!cat.categoryName.trim()) {
      errors.push(`Skill category #${idx + 1} requires a category name.`);
    }
    cat.skills.forEach((skill, sIdx) => {
      if (!skill.name.trim()) {
        errors.push(
          `Skill #${sIdx + 1} in "${cat.categoryName.trim() || `Category #${idx + 1}`}" requires a skill name.`
        );
      }
    });
  });

  uiResume.certifications.forEach((cert, idx) => {
    if (!cert.name.trim()) {
      errors.push(`Certification #${idx + 1} requires a certification name.`);
    }
  });

  uiResume.achievements.forEach((ach, idx) => {
    if (!ach.title.trim()) {
      errors.push(`Achievement #${idx + 1} requires a title.`);
    }
  });

  uiResume.publications.forEach((pub, idx) => {
    if (!pub.title.trim()) {
      errors.push(`Publication #${idx + 1} requires a title.`);
    }
  });

  (uiResume.customSections ?? []).forEach((cs, idx) => {
    if (!cs.title.trim()) {
      errors.push(`Custom section #${idx + 1} requires a section title.`);
    }
    cs.entries.forEach((entry, eIdx) => {
      if (!entry.title.trim()) {
        errors.push(
          `Entry #${eIdx + 1} in "${cs.title.trim() || `Custom Section #${idx + 1}`}" requires a title.`
        );
      }
      entry.links.forEach((link, lIdx) => {
        if (!link.label.trim() || !link.url.trim()) {
          errors.push(
            `Link #${lIdx + 1} in "${entry.title.trim() || `Entry #${eIdx + 1}`}" requires both a label and a URL.`
          );
        }
      });
    });
  });

  return errors;
}

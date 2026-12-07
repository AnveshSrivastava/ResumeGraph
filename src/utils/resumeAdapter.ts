import {
  API_CORE_SECTION_KEYS,
  ApiCoreSectionKey,
  ApiCreateCustomSectionInput,
  ApiCreateLinkInput,
  ApiCreateResumeDataInput,
  ApiResumeWithGraph,
} from '../types/api';
import type { ResumeBranch, ResumeData, ResumeVersion } from '../types/resume';

const CUSTOM_PREFIX = 'custom:';
const CORE_SET = new Set<string>(API_CORE_SECTION_KEYS);

function optionalTrimmed(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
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
  const snap = headCommit.snapshot;

  let github: string | undefined;
  let linkedin: string | undefined;
  let website: string | undefined;
  const customLinks: { label: string; url: string }[] = [];

  for (const link of snap.links) {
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

  const resumeData: ResumeData = {
    id: resume.id,
    versionId: headCommit.id,
    branchId: activeBranch.id,
    schemaVersion: 2,
    profile: {
      fullName: snap.personalInfo.fullName,
      title: snap.personalInfo.headline ?? '',
      email: snap.personalInfo.email ?? '',
      phone: snap.personalInfo.phone ?? '',
      location: snap.personalInfo.location ?? '',
      ...(website ? { website } : {}),
      ...(github ? { github } : {}),
      ...(linkedin ? { linkedin } : {}),
      ...(customLinks.length > 0 ? { customLinks } : {}),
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
    author: snap.personalInfo.fullName,
    commitMessage: headCommit.message,
    changeSummary: [],
    changeCategory: headCommit.category === 'restore' ? 'refactor' : headCommit.category,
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
  const pushLink = (label: string, url: string | undefined) => {
    const cleanUrl = optionalTrimmed(url);
    const cleanLabel = label.trim();
    if (!cleanUrl || !cleanLabel) return;
    if (!links.some((l) => l.label === cleanLabel && l.url === cleanUrl)) {
      links.push({ label: cleanLabel, url: cleanUrl });
    }
  };

  const existingWebsiteLink = (uiResume.links ?? []).find((l) => {
    const lbl = l.label.trim().toLowerCase();
    return (lbl === 'website' || lbl === 'portfolio') && l.url === optionalTrimmed(uiResume.profile.website);
  });

  pushLink(existingWebsiteLink?.label ?? 'Website', uiResume.profile.website);
  pushLink('GitHub', uiResume.profile.github);
  pushLink('LinkedIn', uiResume.profile.linkedin);
  for (const custom of uiResume.profile.customLinks ?? []) {
    pushLink(custom.label, custom.url);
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
          ...(s.level !== undefined ? { level: s.level } : {}),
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

import { describe, it, expect } from 'vitest';
import { API_CORE_SECTION_KEYS, ApiResumeWithGraph } from '../types/api';
import { MASTER_RESUME_DATA } from '../data/initialData';
import {
  fromApiResumeGraph,
  setLinksAndProjectProfile,
  toApiCreateResumeInput,
  toApiDraftSnapshotForAnalysis,
  toApiUpdateResumeInput,
  updateConvenienceProfileLink,
  validateResumeForPersistence,
} from './resumeAdapter';

describe('resumeAdapter', () => {
  const sampleBackendGraph: ApiResumeWithGraph = {
    resume: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId: '11111111-1111-4111-8111-111111111111',
      title: 'Staff Engineer Resume',
      defaultBranchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      deletedAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    branches: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        resumeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        name: 'main',
        displayName: 'Main',
        color: '#121212',
        description: 'Canonical main branch',
        headCommitId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        isDefault: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
    activeBranch: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      resumeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'main',
      displayName: 'Main',
      color: '#121212',
      description: 'Canonical main branch',
      headCommitId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      isDefault: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    headCommit: {
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      resumeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      branchId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      parentCommitIds: [],
      message: 'Initial commit',
      category: 'initial',
      schemaVersion: 2,
      createdAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        schemaVersion: 2,
        personalInfo: {
          fullName: 'Alex Rivera',
          headline: 'Principal Systems Engineer',
          email: 'alex@example.com',
          phone: '+1 555-0100',
          location: 'Seattle, WA',
        },
        summary: 'Builds resilient distributed storage systems.',
        links: [
          { id: 'link-1', label: 'GitHub', url: 'https://github.com/alex' },
          { id: 'link-2', label: 'LinkedIn', url: 'https://linkedin.com/in/alex' },
          { id: 'link-3', label: 'Blog', url: 'https://alex.dev/blog' },
        ],
        experience: [
          {
            id: 'exp-uuid-1',
            company: 'CloudScale',
            position: 'Staff Engineer',
            location: 'Seattle',
            startDate: '2022-01',
            endDate: 'Present',
            isCurrent: true,
            description: 'Core storage control plane',
            highlights: ['Cut tail latency by 45%'],
            technologies: ['Rust', 'Raft'],
          },
        ],
        education: [
          {
            id: 'edu-uuid-1',
            institution: 'UW',
            degree: 'M.S.',
            fieldOfStudy: 'CS',
            location: 'Seattle',
            startDate: '2018',
            endDate: '2020',
            isCurrent: false,
            grade: '3.95',
            honors: ['Fellowship'],
            coursework: ['Distributed Systems'],
          },
        ],
        projects: [
          {
            id: 'proj-uuid-1',
            name: 'ChronosDB',
            tagline: 'Linearizable KV store',
            role: 'Creator',
            githubUrl: 'https://github.com/alex/chronos',
            isCurrent: false,
            highlights: ['1M ops/s'],
            technologies: ['Go'],
            metrics: ['p99 < 2ms'],
          },
        ],
        skillCategories: [
          {
            id: 'cat-uuid-1',
            category: 'Systems',
            skills: [{ id: 'sk-uuid-1', name: 'Go', level: 'Expert' }],
          },
        ],
        certifications: [
          {
            id: 'cert-uuid-1',
            name: 'CKA',
            issuer: 'CNCF',
            issueDate: '2024',
            url: 'https://cncf.io/cert/1',
            credentialId: 'CKA-123',
          },
        ],
        achievements: [
          {
            id: 'ach-uuid-1',
            title: 'Best Paper',
            description: 'SOSP Workshop',
            issuer: 'ACM',
            date: '2023',
            metric: 'Top 1%',
          },
        ],
        publications: [
          {
            id: 'pub-uuid-1',
            title: 'Consensus at Scale',
            publisher: 'USENIX',
            date: '2024',
            url: 'https://usenix.org/paper',
            authors: ['Alex Rivera'],
          },
        ],
        customSections: [
          {
            id: 'custom-uuid-1',
            title: 'Open Source',
            entries: [
              {
                id: 'entry-uuid-1',
                title: 'Raft Maintainer',
                subtitle: 'Core Reviewer',
                description: 'Reviewed 120 PRs',
                date: '2025',
                highlights: ['Zero consensus regressions'],
                technologies: ['Go'],
                links: [{ id: 'clink-1', label: 'PRs', url: 'https://github.com/org/raft' }],
              },
            ],
          },
        ],
        sectionOrder: [
          'summary',
          'custom:custom-uuid-1',
          'links',
          'experience',
          'projects',
          'skills',
          'education',
          'certifications',
          'achievements',
          'publications',
        ],
        visibleSections: {
          summary: true,
          'custom:custom-uuid-1': false,
          links: true,
        },
      },
    },
  };

  it('maps canonical backend graph to frontend workspace state while preserving backend UUIDs and custom sections', () => {
    const mapped = fromApiResumeGraph(sampleBackendGraph);

    expect(mapped.resumeId).toBe(sampleBackendGraph.resume.id);
    expect(mapped.branchId).toBe(sampleBackendGraph.activeBranch.id);
    expect(mapped.versionId).toBe(sampleBackendGraph.headCommit.id);

    const ui = mapped.resumeData;
    expect(ui.profile.github).toBe('https://github.com/alex');
    expect(ui.profile.linkedin).toBe('https://linkedin.com/in/alex');
    expect(ui.profile.customLinks).toEqual([{ label: 'Blog', url: 'https://alex.dev/blog' }]);
    expect(ui.experience[0].id).toBe('exp-uuid-1');
    expect(ui.experience[0].role).toBe('Staff Engineer');
    expect(ui.education[0].gpa).toBe('3.95');
    expect(ui.skillCategories[0].id).toBe('cat-uuid-1');
    expect(ui.skillCategories[0].skills[0].id).toBe('sk-uuid-1');
    expect(ui.customSections).toHaveLength(1);
    expect(ui.customSections![0].id).toBe('custom-uuid-1');
    expect(ui.customSections![0].entries[0].id).toBe('entry-uuid-1');
    expect(ui.sectionOrder).toContain('custom:custom-uuid-1');
    expect(ui.visibleSections['custom:custom-uuid-1']).toBe(false);
  });

  it('converts UI ResumeData to strict backend CreateResumeDataInput, stripping all IDs and resolving custom-index placeholders', () => {
    const { resumeData } = fromApiResumeGraph(sampleBackendGraph);
    const payload = toApiCreateResumeInput(resumeData);

    // Strip all IDs and frontend-only fields
    expect((payload as unknown as Record<string, unknown>).id).toBeUndefined();
    expect((payload as unknown as Record<string, unknown>).schemaVersion).toBeUndefined();
    expect((payload.links![0] as Record<string, unknown>).id).toBeUndefined();
    expect((payload.experience![0] as Record<string, unknown>).id).toBeUndefined();
    expect((payload.education![0] as Record<string, unknown>).id).toBeUndefined();
    expect((payload.projects![0] as Record<string, unknown>).id).toBeUndefined();
    expect((payload.skillCategories![0] as Record<string, unknown>).id).toBeUndefined();
    expect((payload.skillCategories![0].skills![0] as Record<string, unknown>).id).toBeUndefined();
    expect((payload.customSections![0] as Record<string, unknown>).id).toBeUndefined();
    expect((payload.customSections![0].entries![0] as Record<string, unknown>).id).toBeUndefined();

    // Preserves fields, custom sections, custom-index ordering, and visibility
    expect(payload.customSections).toHaveLength(1);
    expect(payload.customSections![0].title).toBe('Open Source');
    expect(payload.sectionOrder![1]).toBe('custom-index:0');
    expect(payload.sectionOrder).toEqual(expect.arrayContaining([...API_CORE_SECTION_KEYS, 'custom-index:0']));
    expect(new Set(payload.sectionOrder).size).toBe(payload.sectionOrder!.length);
    expect(payload.visibleSections!['custom-index:0']).toBe(false);
  });

  it('strips unsupported frontend fields like verifiedEvidence and inserts missing links section on legacy UI data', () => {
    const payload = toApiCreateResumeInput(MASTER_RESUME_DATA);

    expect(payload.personalInfo.fullName).toBe(MASTER_RESUME_DATA.profile.fullName);
    expect(payload.sectionOrder).toEqual(expect.arrayContaining([...API_CORE_SECTION_KEYS]));
    expect(new Set(payload.sectionOrder).size).toBe(API_CORE_SECTION_KEYS.length);

    for (const cat of payload.skillCategories ?? []) {
      for (const skill of cat.skills ?? []) {
        expect((skill as Record<string, unknown>).verifiedEvidence).toBeUndefined();
      }
    }
  });

  it('toApiUpdateResumeInput preserves existing backend UUIDs, strips temporary UI IDs, and sends explicit clears', () => {
    const { resumeData } = fromApiResumeGraph(sampleBackendGraph);
    resumeData.profile.location = '';
    resumeData.experience.push({
      id: 'exp-1739999999',
      company: 'NewCo',
      role: 'Architect',
      location: 'Remote',
      startDate: '2026',
      endDate: '',
      current: true,
      bullets: ['Launched v2 cluster'],
      techStack: ['Go'],
    });
    resumeData.skillCategories[0].skills.push({
      id: 'skill-temp-1',
      name: 'Rust',
      level: 'Proficient',
    });

    const updatePayload = toApiUpdateResumeInput(
      resumeData,
      sampleBackendGraph.headCommit.snapshot
    );

    expect(updatePayload.personalInfo?.location).toBe('');
    expect(updatePayload.experience![0].id).toBe('exp-uuid-1');
    expect(updatePayload.experience![1].id).toBeUndefined();
    expect(updatePayload.experience![1].company).toBe('NewCo');
    expect(updatePayload.skillCategories![0].id).toBe('cat-uuid-1');
    expect(updatePayload.skillCategories![0].skills![0].id).toBe('sk-uuid-1');
    expect(updatePayload.skillCategories![0].skills![1].id).toBeUndefined();
    expect(updatePayload.sectionOrder).toContain('custom:custom-uuid-1');
  });

  it('supports duplicate link labels, link rename, deletion, reorder, and UUID preservation via authoritative links[]', () => {
    const graphWithDupLinks = JSON.parse(JSON.stringify(sampleBackendGraph)) as ApiResumeWithGraph;
    graphWithDupLinks.headCommit.snapshot.links = [
      { id: 'link-gh-1', label: 'GitHub', url: 'https://github.com/alex' },
      { id: 'link-gh-2', label: 'GitHub', url: 'https://github.com/alex-oss' },
      { id: 'link-blog', label: 'Blog', url: 'https://alex.dev/blog' },
    ];

    const { resumeData } = fromApiResumeGraph(graphWithDupLinks);
    // Reorder: move Blog first, rename second GitHub -> "OSS GitHub", delete first GitHub
    const nextLinks = [
      resumeData.links![2],
      { ...resumeData.links![1], label: 'OSS GitHub' },
    ];
    const synced = setLinksAndProjectProfile(resumeData.profile, nextLinks);
    const updated = { ...resumeData, links: synced.links, profile: synced.profile };

    const updatePayload = toApiUpdateResumeInput(
      updated,
      graphWithDupLinks.headCommit.snapshot
    );

    expect(updatePayload.links).toEqual([
      { id: 'link-blog', label: 'Blog', url: 'https://alex.dev/blog' },
      { id: 'link-gh-2', label: 'OSS GitHub', url: 'https://github.com/alex-oss' },
    ]);

    // Convenience update modifies first GitHub link via projection while retaining its UUID
    const convUpdated = updateConvenienceProfileLink(
      resumeData,
      'github',
      'https://github.com/alex-new'
    );
    expect(convUpdated.links![0]).toEqual({
      id: 'link-gh-1',
      label: 'GitHub',
      url: 'https://github.com/alex-new',
    });
    expect(convUpdated.links![1].url).toBe('https://github.com/alex-oss');
  });

  it('emits level: null when clearing an existing skill level, maps grade in draft snapshot, and validates incomplete drafts before persistence', () => {
    const { resumeData } = fromApiResumeGraph(sampleBackendGraph);
    resumeData.skillCategories[0].skills[0].level = null;

    const updatePayload = toApiUpdateResumeInput(
      resumeData,
      sampleBackendGraph.headCommit.snapshot
    );
    expect(updatePayload.skillCategories![0].skills![0]).toEqual({
      id: 'sk-uuid-1',
      name: 'Go',
      level: null,
    });

    const draftSnap = toApiDraftSnapshotForAnalysis(resumeData);
    expect(draftSnap.education[0].grade).toBe('3.95');

    const incompleteDraft = {
      ...resumeData,
      experience: [{ ...resumeData.experience[0], company: '' }],
    };
    const errors = validateResumeForPersistence(incompleteDraft);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/company/i);
  });
});

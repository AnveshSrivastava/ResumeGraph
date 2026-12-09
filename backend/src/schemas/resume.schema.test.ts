import { describe, it, expect } from 'vitest';
import {
  resumeDataSchema,
  createResumeDataInputSchema,
  createResumeRequestSchema,
  createProjectInputSchema,
  createExperienceInputSchema,
  createEducationInputSchema,
  createCustomSectionInputSchema,
  assignResumeDataIds,
  normalizeResumeDataForUpdate,
  customSectionRef,
} from './resume.schema';
import { CORE_SECTION_KEYS, ResumeData, CreateResumeDataInput } from '../types/resume';

describe('Canonical ResumeData v2 Schema & Backend ID Generation Tests', () => {
  const customSectionId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const validStoredResume: ResumeData = {
    schemaVersion: 2,
    personalInfo: {
      fullName: 'Alex Rivera',
      headline: 'Software Engineer',
      email: 'alex@example.com',
      phone: '+1 555-0100',
      location: 'San Francisco, CA',
    },
    summary: 'Experienced full stack developer.',
    links: [
      {
        id: '11111111-1111-1111-1111-111111111111',
        label: 'GitHub',
        url: 'https://github.com/alex',
      },
    ],
    experience: [
      {
        id: '33333333-3333-3333-3333-333333333333',
        company: 'TechCorp',
        position: 'Backend Engineer',
        startDate: '2023-06',
        endDate: 'Present',
        isCurrent: true,
        highlights: ['Built high throughput ingestion pipeline.'],
        technologies: ['TypeScript', 'PostgreSQL'],
      },
    ],
    education: [
      {
        id: '22222222-2222-2222-2222-222222222222',
        institution: 'UC Berkeley',
        degree: 'B.S.',
        fieldOfStudy: 'Computer Science',
        startDate: '2019-08',
        endDate: '2023-05',
        isCurrent: false,
        grade: '3.9 GPA',
        honors: ['Dean List'],
        coursework: ['CS162'],
      },
    ],
    projects: [
      {
        id: '44444444-4444-4444-4444-444444444444',
        name: 'NOVA',
        description: 'AI document assistant.',
        isCurrent: false,
        highlights: [],
        technologies: ['TypeScript', 'Node.js'],
        metrics: [],
      },
      {
        id: '55555555-5555-5555-5555-555555555555',
        name: 'Job Scraper',
        description: 'Automated job search tool.',
        isCurrent: false,
        highlights: [],
        technologies: ['Python'],
        metrics: [],
      },
    ],
    skillCategories: [
      {
        id: '66666666-6666-6666-6666-666666666666',
        category: 'Languages',
        skills: [
          { id: '66666666-0000-0000-0000-000000000001', name: 'TypeScript', level: 'Expert' },
          { id: '66666666-0000-0000-0000-000000000002', name: 'Go', level: 'Proficient' },
        ],
      },
    ],
    certifications: [
      {
        id: '77777777-7777-7777-7777-777777777777',
        name: 'AWS Solutions Architect',
      },
    ],
    achievements: [
      {
        id: '88888888-8888-8888-8888-888888888888',
        title: 'Hackathon 1st Place',
      },
    ],
    publications: [
      {
        id: '99999999-9999-9999-9999-999999999999',
        title: 'LLM Structuring',
        publisher: 'Workshop',
        authors: ['Alex Rivera'],
      },
    ],
    customSections: [
      {
        id: customSectionId,
        title: 'Open Source Contributions',
        entries: [
          {
            id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            title: 'Drizzle ORM Adapter',
            description: 'Added custom constraint helpers.',
            date: '2025',
            highlights: ['Merged 4 PRs'],
            technologies: ['TypeScript'],
            links: [
              { id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', label: 'PR', url: 'https://github.com/org/repo/pull/1' },
            ],
          },
        ],
      },
    ],
    sectionOrder: [...CORE_SECTION_KEYS, customSectionRef(customSectionId)],
    visibleSections: {
      summary: true,
      experience: false,
      [customSectionRef(customSectionId)]: true,
    },
  };

  it('validates a complete, valid stored ResumeData v2 object with skillCategories and customSections', () => {
    const parsed = resumeDataSchema.safeParse(validStoredResume);
    expect(parsed.success).toBe(true);
  });

  it('rejects duplicate entries in sectionOrder', () => {
    const invalid = {
      ...validStoredResume,
      sectionOrder: [...validStoredResume.sectionOrder, 'summary'],
    };
    expect(resumeDataSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects incomplete sectionOrder missing a core or custom section', () => {
    const missingCore = {
      ...validStoredResume,
      sectionOrder: validStoredResume.sectionOrder.filter((k) => k !== 'publications'),
    };
    expect(resumeDataSchema.safeParse(missingCore).success).toBe(false);

    const missingCustom = {
      ...validStoredResume,
      sectionOrder: [...CORE_SECTION_KEYS],
    };
    expect(resumeDataSchema.safeParse(missingCustom).success).toBe(false);
  });

  it('rejects invalid, dangling, or unresolved placeholder references in sectionOrder and visibleSections', () => {
    expect(
      resumeDataSchema.safeParse({
        ...validStoredResume,
        sectionOrder: [...CORE_SECTION_KEYS, 'custom:non-existent-id'],
      }).success
    ).toBe(false);

    expect(
      resumeDataSchema.safeParse({
        ...validStoredResume,
        sectionOrder: [...CORE_SECTION_KEYS, 'custom-index:0'],
      }).success
    ).toBe(false);

    expect(
      resumeDataSchema.safeParse({
        ...validStoredResume,
        visibleSections: { unknownSection: true },
      }).success
    ).toBe(false);
  });

  it('keeps visibleSections independent of sectionOrder', () => {
    const hiddenSectionResume = {
      ...validStoredResume,
      visibleSections: { publications: false },
    };
    expect(resumeDataSchema.safeParse(hiddenSectionResume).success).toBe(true);
  });

  it('rejects stored ResumeData if an entity ID or fullName is missing or empty', () => {
    expect(
      resumeDataSchema.safeParse({
        ...validStoredResume,
        education: [{ id: '', institution: 'UC Berkeley' }],
      }).success
    ).toBe(false);

    expect(
      resumeDataSchema.safeParse({
        ...validStoredResume,
        personalInfo: { fullName: '' },
      }).success
    ).toBe(false);
  });

  it('validates client create input including customSections and custom-index ordering without IDs', () => {
    const clientInput: CreateResumeDataInput = {
      personalInfo: { fullName: 'Alex Rivera' },
      links: [{ label: 'GitHub', url: 'https://github.com' }],
      education: [{ institution: 'UC Berkeley' }],
      experience: [{ company: 'TechCorp', position: 'Engineer', technologies: ['Go'] }],
      projects: [{ name: 'Project Alpha' }],
      skillCategories: [{ category: 'Languages', skills: [{ name: 'TypeScript', level: 'Expert' }] }],
      certifications: [{ name: 'AWS Certified' }],
      achievements: [{ title: 'Dean’s List' }],
      publications: [{ title: 'Paper A', authors: ['Alex Rivera'] }],
      customSections: [
        {
          title: 'Open Source Contributions',
          entries: [
            {
              title: 'OSS Maintainer',
              description: 'Maintained CLI tooling',
              date: '2024',
              technologies: ['Node.js'],
              links: [{ label: 'Repo', url: 'https://github.com/example/cli' }],
            },
          ],
        },
      ],
      sectionOrder: ['summary', 'custom-index:0', 'experience', 'projects', 'skills', 'education', 'links', 'certifications', 'achievements', 'publications'],
      visibleSections: { 'custom-index:0': false },
    };

    expect(createResumeDataInputSchema.safeParse(clientInput).success).toBe(true);

    const assigned = assignResumeDataIds(clientInput);
    const csId = assigned.customSections[0].id;
    expect(assigned.sectionOrder[1]).toBe(customSectionRef(csId));
    expect(assigned.sectionOrder.some((s) => s.startsWith('custom-index:'))).toBe(false);
    expect(assigned.visibleSections[customSectionRef(csId)]).toBe(false);
  });

  it('strictly rejects client-supplied id on create schemas', () => {
    expect(createProjectInputSchema.safeParse({ id: 'p1', name: 'P' }).success).toBe(false);
    expect(createExperienceInputSchema.safeParse({ id: 'e1', company: 'C', position: 'P' }).success).toBe(false);
    expect(createEducationInputSchema.safeParse({ id: 'ed1', institution: 'I' }).success).toBe(false);
    expect(createCustomSectionInputSchema.safeParse({ id: 'cs1', title: 'Custom' }).success).toBe(false);
    expect(
      createResumeDataInputSchema.safeParse({
        personalInfo: { fullName: 'Alex Rivera' },
        projects: [{ id: 'proj-123', name: 'Project With ID' }],
      }).success
    ).toBe(false);
  });

  it('assignResumeDataIds generates unique UUIDs for all entities including skillCategories and customSections', () => {
    const clientInput: CreateResumeDataInput = {
      personalInfo: { fullName: 'Alex Rivera' },
      links: [{ label: 'GitHub', url: 'https://github.com' }],
      education: [{ institution: 'MIT' }],
      experience: [{ company: 'Acme', position: 'Lead' }],
      projects: [{ name: 'Proj 1' }, { name: 'Proj 2' }],
      skillCategories: [{ category: 'Languages', skills: [{ name: 'Python', level: 'Expert' }] }],
      certifications: [{ name: 'Cert A' }],
      achievements: [{ title: 'Award B' }],
      publications: [{ title: 'Pub C' }],
      customSections: [
        {
          title: 'Open Source',
          entries: [
            {
              title: 'Contrib 1',
              links: [{ label: 'PR', url: 'https://example.com' }],
            },
          ],
        },
      ],
    };

    const result = assignResumeDataIds(clientInput);
    expect(resumeDataSchema.safeParse(result).success).toBe(true);

    const csId = result.customSections[0].id;
    expect(result.sectionOrder).toContain(customSectionRef(csId));
    expect(result.visibleSections[customSectionRef(csId)]).toBe(true);

    const allIds = [
      ...result.links.map((l) => l.id),
      ...result.education.map((e) => e.id),
      ...result.experience.map((e) => e.id),
      ...result.projects.map((p) => p.id),
      ...result.skillCategories.map((s) => s.id),
      ...result.skillCategories.flatMap((s) => s.skills.map((sk) => sk.id)),
      ...result.certifications.map((c) => c.id),
      ...result.achievements.map((a) => a.id),
      ...result.publications.map((p) => p.id),
      ...result.customSections.map((cs) => cs.id),
      ...result.customSections.flatMap((cs) => cs.entries.map((en) => en.id)),
      ...result.customSections.flatMap((cs) => cs.entries.flatMap((en) => en.links.map((l) => l.id))),
    ];

    expect(allIds.length).toBe(13);
    expect(new Set(allIds).size).toBe(13);
    for (const id of allIds) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    }
  });

  it('update semantics: preserves existing custom-section ordering when sectionOrder is omitted, handles added & deleted custom sections', () => {
    const customSec2Id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
    const baseWithTwoCustom: ResumeData = {
      ...validStoredResume,
      customSections: [
        ...validStoredResume.customSections,
        { id: customSec2Id, title: 'Speaking', entries: [] },
      ],
      sectionOrder: [
        'summary',
        customSectionRef(customSec2Id),
        'experience',
        customSectionRef(customSectionId),
        'projects',
        'skills',
        'education',
        'links',
        'certifications',
        'achievements',
        'publications',
      ],
    };

    // Keep customSec2, delete customSectionId, add a new custom section without specifying sectionOrder
    const merged = normalizeResumeDataForUpdate(
      {
        customSections: [
          { id: customSec2Id, title: 'Speaking & Talks' },
          { title: 'Volunteer Work', entries: [{ title: 'Code Mentor' }] },
        ],
      },
      baseWithTwoCustom
    );

    expect(merged.customSections).toHaveLength(2);
    const newSecRef = customSectionRef(merged.customSections[1].id);
    expect(merged.sectionOrder).toEqual([
      'summary',
      customSectionRef(customSec2Id),
      'experience',
      'projects',
      'skills',
      'education',
      'links',
      'certifications',
      'achievements',
      'publications',
      newSecRef,
    ]);
  });

  it('update semantics: rejects missing title on newly added custom section and missing category on newly added skillCategory', () => {
    expect(() =>
      normalizeResumeDataForUpdate(
        {
          customSections: [{ entries: [{ title: 'Entry' }] }],
        },
        validStoredResume
      )
    ).toThrow();

    expect(() =>
      normalizeResumeDataForUpdate(
        {
          skillCategories: [{ skills: [{ name: 'Go' }] }],
        },
        validStoredResume
      )
    ).toThrow();

    expect(() =>
      normalizeResumeDataForUpdate(
        {
          experience: [{ position: 'Staff Engineer' }],
        },
        validStoredResume
      )
    ).toThrow();
  });

  it('update semantics: resolves custom-index:<n> on update and preserves existing IDs across reordered entities', () => {
    const existing = validStoredResume;
    const projAAA = existing.projects[0].id;
    const projBBB = existing.projects[1].id;

    const merged = normalizeResumeDataForUpdate(
      {
        projects: [
          { id: projBBB, name: 'Job Scraper Reordered' },
          { id: projAAA, name: 'NOVA Reordered' },
        ],
        customSections: [
          { id: customSectionId, title: 'Open Source Contributions' },
          { title: 'Patents', entries: [{ title: 'Patent #1' }] },
        ],
        sectionOrder: [
          'custom-index:0',
          'summary',
          'experience',
          'projects',
          'skills',
          'education',
          'links',
          'certifications',
          'achievements',
          'publications',
          customSectionRef(customSectionId),
        ],
      },
      existing
    );

    expect(merged.projects[0].id).toBe(projBBB);
    expect(merged.projects[1].id).toBe(projAAA);
    const patentsId = merged.customSections[1].id;
    expect(merged.sectionOrder[0]).toBe(customSectionRef(patentsId));
    expect(merged.sectionOrder.some((s) => s.startsWith('custom-index:'))).toBe(false);
  });

  it('update semantics: rejects non-existent entity ID', () => {
    expect(() =>
      normalizeResumeDataForUpdate(
        {
          projects: [{ id: '00000000-0000-0000-0000-000000000000', name: 'Fake' }],
        },
        validStoredResume
      )
    ).toThrowError(/does not exist in the resume/);
  });

  it('validates createResumeRequestSchema with title and data', () => {
    expect(
      createResumeRequestSchema.safeParse({
        title: 'Full Stack Resume 2026',
        data: { personalInfo: { fullName: 'Alex Rivera' } },
      }).success
    ).toBe(true);
  });

  it('rejects javascript:, data:, vbscript:, and file: URLs pre-database across resume schemas', () => {
    for (const badUrl of [
      'javascript:alert(1)',
      '  JaVaScRiPt:alert(document.cookie)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
    ]) {
      expect(
        createResumeRequestSchema.safeParse({
          title: 'XSS Link Check',
          data: {
            personalInfo: { fullName: 'Alex' },
            links: [{ label: 'Bad', url: badUrl }],
          },
        }).success
      ).toBe(false);

      expect(
        createProjectInputSchema.safeParse({
          name: 'Proj',
          url: badUrl,
        }).success
      ).toBe(false);
    }
  });
});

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
    skills: [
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
      experience: true,
      [customSectionRef(customSectionId)]: true,
    },
  };

  it('validates a complete, valid stored ResumeData v2 object with customSections', () => {
    const parsed = resumeDataSchema.safeParse(validStoredResume);
    expect(parsed.success).toBe(true);
  });

  it('rejects duplicate entries in sectionOrder', () => {
    const invalid = {
      ...validStoredResume,
      sectionOrder: ['summary', 'experience', 'summary'],
    };
    const parsed = resumeDataSchema.safeParse(invalid);
    expect(parsed.success).toBe(false);
  });

  it('rejects invalid or dangling section references in sectionOrder and visibleSections', () => {
    const invalidOrder = {
      ...validStoredResume,
      sectionOrder: ['summary', 'custom:non-existent-id'],
    };
    expect(resumeDataSchema.safeParse(invalidOrder).success).toBe(false);

    const invalidVisibility = {
      ...validStoredResume,
      visibleSections: { unknownSection: true },
    };
    expect(resumeDataSchema.safeParse(invalidVisibility).success).toBe(false);
  });

  it('rejects stored ResumeData if an entity ID is missing or empty', () => {
    const invalidData = {
      ...validStoredResume,
      education: [{ id: '', institution: 'UC Berkeley' }],
    };
    expect(resumeDataSchema.safeParse(invalidData).success).toBe(false);
  });

  it('rejects stored ResumeData if personalInfo.fullName is missing', () => {
    const invalidData = {
      ...validStoredResume,
      personalInfo: { fullName: '' },
    };
    expect(resumeDataSchema.safeParse(invalidData).success).toBe(false);
  });

  it('validates client create input including customSections without IDs', () => {
    const clientInput: CreateResumeDataInput = {
      personalInfo: { fullName: 'Alex Rivera' },
      links: [{ label: 'GitHub', url: 'https://github.com' }],
      education: [{ institution: 'UC Berkeley' }],
      experience: [{ company: 'TechCorp', position: 'Engineer', technologies: ['Go'] }],
      projects: [{ name: 'Project Alpha' }],
      skills: [{ category: 'Languages', skills: [{ name: 'TypeScript', level: 'Expert' }] }],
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
    };

    const parsed = createResumeDataInputSchema.safeParse(clientInput);
    expect(parsed.success).toBe(true);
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

  it('assignResumeDataIds generates unique UUIDs for all entities including custom sections and populates sectionOrder', () => {
    const clientInput: CreateResumeDataInput = {
      personalInfo: { fullName: 'Alex Rivera' },
      links: [{ label: 'GitHub', url: 'https://github.com' }],
      education: [{ institution: 'MIT' }],
      experience: [{ company: 'Acme', position: 'Lead' }],
      projects: [{ name: 'Proj 1' }, { name: 'Proj 2' }],
      skills: [{ category: 'Languages', skills: [{ name: 'Python', level: 'Expert' }] }],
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
      ...result.skills.map((s) => s.id),
      ...result.skills.flatMap((s) => s.skills.map((sk) => sk.id)),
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

  it('update semantics: preserves existing entity IDs, updates matching items, and assigns UUIDs to new items', () => {
    const existing = validStoredResume;
    const projAAA = existing.projects[0].id;
    const projBBB = existing.projects[1].id;

    const merged = normalizeResumeDataForUpdate(
      {
        projects: [
          { id: projAAA, name: 'NOVA Updated' },
          { id: projBBB, name: 'Job Scraper' },
          { name: 'ResumeGraph', description: 'Structured resume diff engine' },
        ],
        customSections: [
          {
            id: customSectionId,
            title: 'Open Source Contributions',
            entries: [
              { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', title: 'Drizzle ORM Adapter v2' },
              { title: 'Vitest Plugin' },
            ],
          },
          {
            title: 'Speaking',
            entries: [{ title: 'Systems Conf 2026' }],
          },
        ],
      },
      existing
    );

    expect(merged.projects).toHaveLength(3);
    expect(merged.projects[0].id).toBe(projAAA);
    expect(merged.projects[0].name).toBe('NOVA Updated');
    expect(merged.projects[1].id).toBe(projBBB);
    expect(merged.projects[2].id).toMatch(/^[0-9a-f-]{36}$/i);

    expect(merged.customSections).toHaveLength(2);
    expect(merged.customSections[0].id).toBe(customSectionId);
    expect(merged.customSections[0].entries[0].id).toBe('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
    expect(merged.customSections[0].entries[1].id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(merged.sectionOrder).toContain(customSectionRef(merged.customSections[1].id));
  });

  it('update semantics: handles reordered entities strictly by ID, not array index', () => {
    const existing = validStoredResume;
    const projAAA = existing.projects[0].id;
    const projBBB = existing.projects[1].id;

    const merged = normalizeResumeDataForUpdate(
      {
        projects: [
          { id: projBBB, name: 'Job Scraper Reordered' },
          { id: projAAA, name: 'NOVA Reordered' },
        ],
      },
      existing
    );

    expect(merged.projects[0].id).toBe(projBBB);
    expect(merged.projects[1].id).toBe(projAAA);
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
    const parsed = createResumeRequestSchema.safeParse({
      title: 'Full Stack Resume 2026',
      data: { personalInfo: { fullName: 'Alex Rivera' } },
    });
    expect(parsed.success).toBe(true);
  });
});

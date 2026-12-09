import { describe, it, expect } from 'vitest';
import type { ApiResumeData } from '../types/api';
import {
  buildExportFilename,
  buildPlainTextResume,
  buildStructuredJsonExport,
  sanitizeExternalUrl,
} from './resumeExport';

describe('resumeExport utilities', () => {
  const baseCanonical: ApiResumeData = {
    schemaVersion: 2,
    personalInfo: {
      fullName: 'Ada Lovelace',
      headline: 'Systems Mathematician',
      email: 'ada@example.org',
      phone: '+44 20 7946 0000',
      location: 'London, UK',
    },
    summary: 'Pioneer of analytical computation.',
    links: [
      { id: '11111111-1111-4111-8111-111111111111', label: 'GitHub', url: 'https://github.com/ada' },
      { id: '22222222-2222-4222-8222-222222222222', label: 'Unsafe', url: 'javascript:alert(1)' },
    ],
    experience: [
      {
        id: '33333333-3333-4333-8333-333333333333',
        company: 'Analytical Engine Lab',
        position: 'Lead Programmer',
        location: 'London',
        startDate: '1842-01',
        endDate: '',
        isCurrent: true,
        description: 'Symbolic computation engine research.',
        highlights: ['Published Note G Bernoulli algorithm'],
        technologies: ['Babbage Engine'],
      },
    ],
    education: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        institution: 'University of London',
        degree: 'Studies',
        fieldOfStudy: 'Mathematics',
        location: 'London',
        startDate: '1835-09',
        endDate: '1839-06',
        isCurrent: false,
        grade: 'Honors',
        description: 'Advanced calculus under De Morgan.',
        honors: ['First Citation'],
        coursework: ['Analysis'],
      },
    ],
    projects: [
      {
        id: '55555555-5555-4555-8555-555555555555',
        name: 'Bernoulli Sequence',
        tagline: 'Looping table algorithm',
        role: 'Sole Author',
        url: 'https://example.org/bernoulli',
        githubUrl: 'https://github.com/ada/bernoulli',
        startDate: '1842-10',
        endDate: '1843-08',
        isCurrent: false,
        description: 'Complete trace table.',
        highlights: ['Demonstrated branching'],
        technologies: ['Algorithms'],
        metrics: ['Zero errors'],
      },
    ],
    skillCategories: [
      {
        id: '66666666-6666-4666-8666-666666666666',
        category: 'Mathematics',
        skills: [{ id: '77777777-7777-4777-8777-777777777777', name: 'Calculus', level: 'Expert' }],
      },
    ],
    certifications: [
      {
        id: '88888888-8888-4888-8888-888888888888',
        name: 'Royal Fellow',
        issuer: 'Society',
        issueDate: '1843-01',
        expiryDate: '1899-01',
        credentialId: 'RF-1',
        url: 'https://example.org/cert',
      },
    ],
    achievements: [
      {
        id: '99999999-9999-4999-8999-999999999999',
        title: 'Best Paper',
        issuer: 'Scientific Memoirs',
        date: '1843',
        metric: '1st ever',
        description: 'First published program.',
      },
    ],
    publications: [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        title: 'Sketch of the Analytical Engine',
        publisher: 'Taylor',
        date: '1843-08',
        url: 'https://example.org/sketch',
        authors: ['Ada Lovelace'],
      },
    ],
    customSections: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
        title: 'Monographs',
        entries: [
          {
            id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
            title: 'Note G',
            subtitle: 'Supplement',
            date: '1843',
            location: 'London',
            description: 'Execution trace',
            highlights: ['Nested loops'],
            technologies: ['Logic'],
            links: [{ id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1', label: 'Text', url: 'https://example.org/g' }],
          },
        ],
      },
    ],
    sectionOrder: [
      'custom:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
      'summary',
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
      links: true,
      experience: true,
      projects: true,
      skills: true,
      education: true,
      certifications: false,
      achievements: true,
      publications: true,
      'custom:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1': true,
    },
  };

  it('sanitizes external URLs cleanly, blocking javascript/data XSS protocols', () => {
    expect(sanitizeExternalUrl('https://github.com/ada')).toBe('https://github.com/ada');
    expect(sanitizeExternalUrl('mailto:ada@example.org')).toBe('mailto:ada@example.org');
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('  DATA:text/html,<script> ')).toBeUndefined();
  });

  it('builds structured JSON export for immutable commit preserving exact snapshot vs filtered subset', () => {
    const full = buildStructuredJsonExport({
      canonicalSnapshot: baseCanonical,
      sourceType: 'commit',
      resumeId: 'res-1',
      branchName: 'main',
      commitId: 'cccccccc-0000-4000-8000-000000000001',
      includeHiddenSections: true,
    });

    expect(full.isCompleteCanonicalSnapshot).toBe(true);
    expect(full.exportScope).toBe('complete_canonical_snapshot');
    expect(full.commitId).toBe('cccccccc-0000-4000-8000-000000000001');
    expect(full.baseCommitId).toBeUndefined();
    expect(full.uncommitted).toBe(false);
    expect(full.resume.certifications).toHaveLength(1);

    const filtered = buildStructuredJsonExport({
      canonicalSnapshot: baseCanonical,
      sourceType: 'commit',
      resumeId: 'res-1',
      branchName: 'main',
      commitId: 'cccccccc-0000-4000-8000-000000000001',
      includeHiddenSections: false,
    });

    expect(filtered.isCompleteCanonicalSnapshot).toBe(false);
    expect(filtered.exportScope).toBe('visible_sections_subset');
    expect(filtered.resume.certifications).toHaveLength(0);
    expect(filtered.resume.sectionOrder).not.toContain('certifications');
    expect(filtered.resume.visibleSections.certifications).toBeUndefined();
  });

  it('uses baseCommitId and unknown-base semantics for working draft JSON exports', () => {
    const draftSnap: ApiResumeData = {
      ...baseCanonical,
      links: [{ id: 'link-temp-1', label: 'Temp', url: 'https://example.org' }],
    };

    const knownDraft = buildStructuredJsonExport({
      canonicalSnapshot: draftSnap,
      sourceType: 'working_draft',
      resumeId: 'res-1',
      branchName: 'backend',
      draftBaseCommitId: 'base-commit-uuid',
      hasUnknownDraftBase: false,
    });
    expect(knownDraft.commitId).toBeUndefined();
    expect(knownDraft.baseCommitId).toBe('base-commit-uuid');
    expect(knownDraft.baseAncestry).toBe('known');
    expect(knownDraft.containsTemporaryIds).toBe(true);
    expect(knownDraft.uncommitted).toBe(true);

    const unknownDraft = buildStructuredJsonExport({
      canonicalSnapshot: draftSnap,
      sourceType: 'working_draft',
      resumeId: 'res-1',
      branchName: 'backend',
      draftBaseCommitId: 'should-not-leak',
      hasUnknownDraftBase: true,
    });
    expect(unknownDraft.commitId).toBeUndefined();
    expect(unknownDraft.baseCommitId).toBeNull();
    expect(unknownDraft.baseAncestry).toBe('unknown');
  });

  it('builds complete ordered plaintext export respecting section visibility', () => {
    const txt = buildPlainTextResume(baseCanonical);

    expect(txt.indexOf('MONOGRAPHS')).toBeLessThan(txt.indexOf('SUMMARY'));
    expect(txt.indexOf('SUMMARY')).toBeLessThan(txt.indexOf('EXPERIENCE'));
    expect(txt).toContain('Note G — Supplement (1843)');
    expect(txt).toContain('First Citation');
    expect(txt).not.toContain('Royal Fellow');
    expect(txt).not.toContain('CERTIFICATIONS');
    expect(txt).not.toContain('javascript:alert');
    expect(txt).toContain('ACHIEVEMENTS');
    expect(txt).toContain('PUBLICATIONS');
    expect(txt).toContain('Sole Author');
  });

  it('creates readable sanitized export filenames', () => {
    expect(
      buildExportFilename({
        fullName: 'Ada Lovelace!',
        branchName: 'feat/systems-track',
        sourceType: 'commit',
        commitId: '12345678-aaaa-bbbb',
        extension: 'json',
      })
    ).toBe('Ada_Lovelace_feat_systems-track_12345678.json');

    expect(
      buildExportFilename({
        fullName: 'Ada Lovelace',
        branchName: 'main',
        sourceType: 'working_draft',
        extension: 'txt',
      })
    ).toBe('Ada_Lovelace_main_working_draft.txt');
  });
});

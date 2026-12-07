import { describe, it, expect } from 'vitest';
import { DiffService } from './diff.service';
import { assignResumeDataIds } from '../schemas/resume.schema';
import { ResumeData } from '../types/resume';

describe('DiffService structural & semantic comparison', () => {
  const diffSvc = new DiffService();

  function makeBaselineSnapshot(): ResumeData {
    return assignResumeDataIds({
      personalInfo: {
        fullName: 'Alice Systems',
        headline: 'Senior Distributed Engineer',
        email: 'alice@example.com',
        location: 'San Francisco, CA',
      },
      summary: 'Distributed systems engineer specializing in Raft and PostgreSQL.',
      links: [{ label: 'GitHub', url: 'https://github.com/alice' }],
      experience: [
        {
          company: 'CoreDB',
          position: 'Staff Engineer',
          startDate: '2022',
          isCurrent: true,
          highlights: ['Built write-ahead replication pipeline'],
          technologies: ['Go', 'PostgreSQL'],
        },
        {
          company: 'CloudNet',
          position: 'Backend Engineer',
          startDate: '2019',
          endDate: '2022',
          highlights: ['Operated gRPC edge routers'],
          technologies: ['Rust'],
        },
      ],
      projects: [
        {
          name: 'RaftKV',
          tagline: 'Fault-tolerant key-value engine',
          highlights: ['Linearizable reads'],
          technologies: ['Go'],
        },
      ],
      skillCategories: [
        {
          category: 'Systems',
          skills: [{ name: 'Go', level: 'Expert' }],
        },
      ],
      education: [
        {
          institution: 'MIT',
          degree: 'M.S.',
          fieldOfStudy: 'Computer Science',
          endDate: '2019',
        },
      ],
      certifications: [{ name: 'CKA', issuer: 'CNCF' }],
      achievements: [{ title: 'Systems Paper Award', metric: 'Best Paper' }],
      publications: [{ title: 'Consistent Snapshots', publisher: 'SOSP', authors: ['Alice'] }],
      customSections: [
        {
          title: 'Talks',
          entries: [{ title: 'KubeCon Talk', subtitle: 'Speaker' }],
        },
      ],
    });
  }

  it('returns zero delta for identical snapshots', () => {
    const snap = makeBaselineSnapshot();
    const result = diffSvc.computeStructuralDiff(snap, structuredClone(snap), {
      fromCommitId: 'c1',
      toCommitId: 'c1',
    });

    expect(result.stats.totalAdditions).toBe(0);
    expect(result.stats.totalDeletions).toBe(0);
    expect(result.stats.totalModifications).toBe(0);
    expect(result.stats.semanticShiftScore).toBe(0);
    expect(result.level2Entities).toHaveLength(0);
    expect(result.level3Attributes).toHaveLength(0);
  });

  it('detects changes across all canonical sections and item reordering using persistent UUIDs', () => {
    const base = makeBaselineSnapshot();
    const target: ResumeData = structuredClone(base);

    // Profile, summary, links
    target.personalInfo.headline = 'Principal Systems Architect';
    target.summary = 'Principal architect building low-latency database clusters.';
    target.links.push({ id: '33333333-3333-4333-8333-333333333333', label: 'Website', url: 'https://alice.dev' });

    // Reorder experience + add quantified highlight bullet
    target.experience = [target.experience[1], target.experience[0]];
    target.experience[1].highlights.push('Cut p99 replication tail latency by 45%');

    // Add certification, remove achievement, modify education GPA
    target.education[0].grade = '4.0';
    target.achievements = [];
    target.certifications.push({
      id: '44444444-4444-4444-8444-444444444444',
      name: 'AWS Solutions Architect',
      issuer: 'AWS',
    });

    const result = diffSvc.computeStructuralDiff(base, target, {
      fromCommitId: 'c1',
      toCommitId: 'c2',
      fromBranchName: 'main',
      toBranchName: 'staff-arch',
    });

    expect(result.fromBranchName).toBe('main');
    expect(result.toBranchName).toBe('staff-arch');
    expect(result.stats.totalAdditions).toBeGreaterThanOrEqual(2);
    expect(result.stats.totalDeletions).toBe(1);
    expect(result.stats.totalModifications).toBeGreaterThanOrEqual(3);
    expect(result.stats.semanticShiftScore).toBeGreaterThan(0);

    // Persistent UUID tracking checks
    const modifiedCoreDb = result.level2Entities.find((e) => e.entityId === base.experience[0].id);
    expect(modifiedCoreDb?.status).toBe('modified');

    const removedAch = result.level2Entities.find((e) => e.entityId === base.achievements[0].id);
    expect(removedAch?.status).toBe('removed');

    const addedCert = result.level2Entities.find(
      (e) => e.entityId === '44444444-4444-4444-8444-444444444444'
    );
    expect(addedCert?.status).toBe('added');

    expect(result.level3Attributes.some((a) => a.attributeName === 'Headline / Title')).toBe(true);
    expect(result.level3Attributes.some((a) => a.attributeName === 'Grade / GPA')).toBe(true);
    expect(result.level4SemanticMeaning.some((l4) => l4.interpretation.includes('Reprioritized'))).toBe(
      true
    );
    expect(result.level4SemanticMeaning.some((l4) => l4.interpretation.includes('quantified'))).toBe(
      true
    );
  });
});

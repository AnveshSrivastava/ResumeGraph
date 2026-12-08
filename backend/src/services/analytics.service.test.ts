import { describe, it, expect } from 'vitest';
import {
  buildApplicationHistoriesMap,
  CANONICAL_DIFF_SECTION_KEYS,
  computeApplicationFunnel,
  computeBranchOutcomes,
  computeResumeEvolution,
  computeSkillCoverageAndAlignment,
  extractDocumentedSkills,
} from './analytics.service';
import type {
  ApplicationEventSelect,
  BranchSelect,
  CommitParentSelect,
  CommitSelect,
  JdAnalysisSelect,
  JobApplicationSelect,
} from '../db/schema';
import type { ResumeData } from '../types/resume';

function baseSnapshot(overrides: Partial<ResumeData> = {}): ResumeData {
  return {
    schemaVersion: 2,
    personalInfo: {
      fullName: 'Ada Lovelace',
      headline: 'Systems Engineer',
      email: 'ada@example.org',
      phone: '',
      location: 'London',
    },
    summary: 'Systems engineer focused on distributed storage.',
    links: [],
    experience: [
      {
        id: 'exp-1',
        company: 'Lab A',
        position: 'Engineer',
        location: 'London',
        startDate: '2020-01',
        isCurrent: true,
        highlights: ['Built engine'],
        technologies: ['Go', 'PostgreSQL'],
      },
    ],
    education: [],
    projects: [],
    skillCategories: [
      {
        id: 'cat-1',
        category: 'Core',
        skills: [{ id: 'sk-1', name: 'TypeScript', level: 'Expert' }],
      },
    ],
    certifications: [],
    achievements: [],
    publications: [],
    customSections: [],
    sectionOrder: ['summary', 'experience', 'projects', 'skills', 'education'],
    visibleSections: {
      summary: true,
      experience: true,
      projects: true,
      skills: true,
      education: true,
      certifications: true,
      achievements: true,
      publications: true,
    },
    ...overrides,
  };
}

function makeBranch(
  id: string,
  name: string,
  displayName: string,
  headCommitId: string | null,
  isDefault = false
): BranchSelect {
  return {
    id,
    resumeId: 'res-1',
    name,
    displayName,
    color: '#121212',
    description: '',
    headCommitId,
    isDefault,
    createdAt: new Date('2026-03-01T00:00:00Z'),
    updatedAt: new Date('2026-03-01T00:00:00Z'),
  };
}

function makeCommit(
  id: string,
  branchId: string | null,
  category: string,
  snapshot: ResumeData,
  createdAt: string
): CommitSelect {
  return {
    id,
    resumeId: 'res-1',
    branchId,
    message: `${category} commit ${id}`,
    category,
    schemaVersion: 2,
    snapshot,
    createdAt: new Date(createdAt),
  };
}

function makeApp(overrides: Partial<JobApplicationSelect> & { id: string; status: string }): JobApplicationSelect {
  return {
    resumeId: 'res-1',
    company: 'Acme',
    jobTitle: 'Engineer',
    location: null,
    salaryRange: null,
    jobUrl: null,
    notes: '',
    branchId: null,
    submittedBranchName: null,
    commitId: null,
    jdAnalysisId: null,
    jdAlignmentScoreSnapshot: null,
    jdEvaluatedSnapshotHash: null,
    jdAnalysisAlgorithmVersion: null,
    jdAnalyzedAt: null,
    jdLinkedAt: null,
    jdLinkedContext: null,
    appliedDate: null,
    submittedAt: null,
    version: 1,
    createdAt: new Date('2026-03-01T00:00:00Z'),
    updatedAt: new Date('2026-03-01T00:00:00Z'),
    ...overrides,
  };
}

function makeEv(
  overrides: Partial<ApplicationEventSelect> &
    Pick<ApplicationEventSelect, 'id' | 'applicationId' | 'sequenceNumber' | 'eventType' | 'toStatus'>
): ApplicationEventSelect {
  return {
    resumeId: 'res-1',
    applicationVersion: overrides.sequenceNumber,
    fromStatus: null,
    eventDate: '2026-03-05',
    note: '',
    isCorrection: false,
    correctsEventId: null,
    createdAt: new Date('2026-03-05T00:00:00Z'),
    ...overrides,
  };
}

describe('AnalyticsService Deterministic Aggregation Unit Tests', () => {
  it('handles zero submissions and zero editing commits cleanly with null rates', () => {
    const cRoot = makeCommit('c-root', 'b-main', 'initial', baseSnapshot(), '2026-03-01T00:00:00Z');
    const brMain = makeBranch('b-main', 'main', 'Main', 'c-root', true);

    const histories = buildApplicationHistoriesMap([], []);
    const funnel = computeApplicationFunnel([], histories);
    expect(funnel.sampleSizeStatus).toBe('empty');
    expect(funnel.submittedTotalCount).toBe(0);
    expect(funnel.progressionMetrics.interviewRatePercent).toBeNull();
    expect(funnel.progressionMetrics.offerRatePercent).toBeNull();
    expect(funnel.stageProgression.every((s) => s.rateOverSubmittedPercent === null)).toBe(true);

    const evolution = computeResumeEvolution([brMain], [cRoot], []);
    expect(evolution.totalCommits).toBe(1);
    expect(evolution.analyzedEditingCommitsCount).toBe(0);
    expect(evolution.aiOptimizationShareOfNonInitialPercent).toBeNull();
    expect(evolution.sectionModificationFrequencyStatus).toBe('no_editing_commits');
    expect(evolution.sectionModificationFrequency).toHaveLength(CANONICAL_DIFF_SECTION_KEYS.length);
    expect(evolution.sectionModificationFrequency.every((s) => s.modificationRatePercent === null)).toBe(true);
  });

  it('excludes saved->withdrawn, excludes corrected offers, counts repeated rounds accurately without correction inflation, and tracks reopened apps', () => {
    const apps: JobApplicationSelect[] = [
      // App 1: saved (unsubmitted) -> excluded from denominator
      makeApp({ id: 'a1', status: 'saved', submittedAt: null }),
      // App 2: saved -> withdrawn (unsubmitted) -> excluded from denominator
      makeApp({ id: 'a2', status: 'withdrawn', submittedAt: null }),
      // App 3: submitted -> 2 real interview rounds -> accidental offer -> corrected back to interview -> rejected -> reopened screening
      makeApp({
        id: 'a3',
        status: 'screening',
        branchId: 'b-main',
        submittedBranchName: 'main-renamed',
        commitId: 'c1',
        appliedDate: '2026-03-02',
        submittedAt: new Date('2026-03-02T10:00:00Z'),
      }),
      // App 4: submitted -> skipped directly applied -> offer -> accepted
      makeApp({
        id: 'a4',
        status: 'accepted',
        branchId: null,
        submittedBranchName: 'deleted-branch-x',
        commitId: 'c1',
        appliedDate: '2026-03-03',
        submittedAt: new Date('2026-03-03T10:00:00Z'),
      }),
      // App 5: submitted -> intentionally branchless, rejected
      makeApp({
        id: 'a5',
        status: 'rejected',
        branchId: null,
        submittedBranchName: null,
        commitId: 'c1',
        appliedDate: '2026-03-04',
        submittedAt: new Date('2026-03-04T10:00:00Z'),
      }),
    ];

    const events: ApplicationEventSelect[] = [
      makeEv({ id: 'e1-1', applicationId: 'a1', sequenceNumber: 1, eventType: 'created', toStatus: 'saved' }),
      makeEv({ id: 'e2-1', applicationId: 'a2', sequenceNumber: 1, eventType: 'created', toStatus: 'saved' }),
      makeEv({ id: 'e2-2', applicationId: 'a2', sequenceNumber: 2, eventType: 'stage_transition', fromStatus: 'saved', toStatus: 'withdrawn' }),

      // a3 events
      makeEv({ id: 'e3-1', applicationId: 'a3', sequenceNumber: 1, eventType: 'created', toStatus: 'applied' }),
      makeEv({ id: 'e3-2', applicationId: 'a3', sequenceNumber: 2, eventType: 'stage_transition', fromStatus: 'applied', toStatus: 'interview' }),
      makeEv({ id: 'e3-3', applicationId: 'a3', sequenceNumber: 3, eventType: 'stage_transition', fromStatus: 'interview', toStatus: 'interview' }),
      makeEv({ id: 'e3-4', applicationId: 'a3', sequenceNumber: 4, eventType: 'stage_transition', fromStatus: 'interview', toStatus: 'offer' }),
      makeEv({
        id: 'e3-5',
        applicationId: 'a3',
        sequenceNumber: 5,
        eventType: 'stage_correction',
        fromStatus: 'offer',
        toStatus: 'interview',
        isCorrection: true,
        correctsEventId: 'e3-4',
        note: 'Accidental offer click',
      }),
      makeEv({ id: 'e3-6', applicationId: 'a3', sequenceNumber: 6, eventType: 'stage_transition', fromStatus: 'interview', toStatus: 'rejected' }),
      makeEv({ id: 'e3-7', applicationId: 'a3', sequenceNumber: 7, eventType: 'stage_transition', fromStatus: 'rejected', toStatus: 'screening' }),

      // a4 events (skipped screening/interview)
      makeEv({ id: 'e4-1', applicationId: 'a4', sequenceNumber: 1, eventType: 'created', toStatus: 'applied' }),
      makeEv({ id: 'e4-2', applicationId: 'a4', sequenceNumber: 2, eventType: 'stage_transition', fromStatus: 'applied', toStatus: 'offer' }),
      makeEv({ id: 'e4-3', applicationId: 'a4', sequenceNumber: 3, eventType: 'stage_transition', fromStatus: 'offer', toStatus: 'accepted' }),

      // a5 events
      makeEv({ id: 'e5-1', applicationId: 'a5', sequenceNumber: 1, eventType: 'created', toStatus: 'applied' }),
      makeEv({ id: 'e5-2', applicationId: 'a5', sequenceNumber: 2, eventType: 'stage_transition', fromStatus: 'applied', toStatus: 'rejected' }),
    ];

    const histories = buildApplicationHistoriesMap(apps, events);
    const funnel = computeApplicationFunnel(apps, histories);

    // Denominator is 3 submitted apps (a3, a4, a5); a1 and a2 strictly excluded
    expect(funnel.submittedTotalCount).toBe(3);
    expect(funnel.sampleSizeStatus).toBe('small_sample');
    expect(funnel.unsubmittedSummary).toEqual({
      totalUnsubmittedCount: 2,
      savedCount: 1,
      withdrawnBeforeApplyCount: 1,
    });
    expect(funnel.correctedTransitionsExcludedCount).toBe(1);
    expect(funnel.progressionMetrics.reopenedApplicationsCount).toBe(1); // a3 reopened from rejected -> screening

    // Offer reached: ONLY a4 (1 of 3 = 33.3%), a3's corrected offer is EXCLUDED
    expect(funnel.progressionMetrics.offerReachedCount).toBe(1);
    expect(funnel.progressionMetrics.offerRatePercent).toBe(33.3);

    // Interview: ONLY a3 reached interview (a4 skipped directly to offer -> NOT inferred as interview!)
    const interviewRow = funnel.stageProgression.find((r) => r.stage === 'interview')!;
    expect(interviewRow.uniqueApplicationsReachedCount).toBe(1);
    // Repeated occurrences = 2 genuine rounds (e3-2, e3-3); correction e3-5 NOT counted as 3rd round!
    expect(interviewRow.totalEffectiveOccurrencesCount).toBe(2);

    // Branch outcomes separate active branch (even if renamed vs saved name), detached historical branch, and branchless
    const brMain = makeBranch('b-main', 'main-current-renamed', 'Main Current', 'c1', true);
    const branchesOut = computeBranchOutcomes([brMain], apps, histories);
    expect(branchesOut.totalSubmittedApplications).toBe(3);
    expect(branchesOut.buckets.map((b) => b.kind)).toEqual([
      'active_branch',
      'detached_historical_branch',
      'branchless_commit',
    ]);
    expect(branchesOut.buckets[0].branchName).toBe('main-current-renamed');
    expect(branchesOut.buckets[0].unsubmittedSavedCount).toBe(0);
    expect(branchesOut.buckets[1].observedHistoricalBranchNames).toEqual(['deleted-branch-x']);
    expect(branchesOut.buckets[2].submittedCount).toBe(1);
  });

  it('excludes initial/merge/restore from section editing rates, allows multi-section sums > 100%, and tracks default-branch skill ancestry without branch interleaving', () => {
    const s0 = baseSnapshot();
    // Edit 1 (feat): modifies summary, experience, skills, customSections, layout, personalInfo
    const s1 = baseSnapshot({
      personalInfo: { ...s0.personalInfo, headline: 'Principal Distributed Architect' },
      summary: 'Updated architectural focus.',
      experience: [
        {
          ...s0.experience[0],
          technologies: ['Go', 'PostgreSQL', 'Kubernetes'],
        },
      ],
      skillCategories: [
        {
          id: 'cat-1',
          category: 'Core',
          skills: [{ id: 'sk-1', name: 'Rust', level: 'Expert' }], // TypeScript removed, Rust added
        },
      ],
      customSections: [{ id: 'cs-1', title: 'Talks', entries: [] }],
      sectionOrder: ['experience', 'summary', 'projects', 'skills', 'education'],
    });
    // Edit 2 (ai-opt) on sibling branch: adds PyTorch (must NOT appear in default-branch linear timeline!)
    const sSibling = baseSnapshot({
      experience: [
        {
          ...s0.experience[0],
          technologies: ['Go', 'PostgreSQL', 'PyTorch'],
        },
      ],
    });
    // Merge / Restore commits
    const sMerge = s1;
    const sRestore = s0;

    const commitRows: CommitSelect[] = [
      makeCommit('c0', 'b-main', 'initial', s0, '2026-03-01T00:00:00Z'),
      makeCommit('c1', 'b-main', 'feat', s1, '2026-03-02T00:00:00Z'),
      makeCommit('c-sib', 'b-feat', 'ai-opt', sSibling, '2026-03-03T00:00:00Z'),
      makeCommit('c-merge', 'b-main', 'merge', sMerge, '2026-03-04T00:00:00Z'),
      makeCommit('c-restore', 'b-main', 'restore', sRestore, '2026-03-05T00:00:00Z'),
    ];
    const parentRows: CommitParentSelect[] = [
      { resumeId: 'res-1', commitId: 'c1', parentCommitId: 'c0', position: 0 },
      { resumeId: 'res-1', commitId: 'c-sib', parentCommitId: 'c0', position: 0 },
      { resumeId: 'res-1', commitId: 'c-merge', parentCommitId: 'c1', position: 0 },
      { resumeId: 'res-1', commitId: 'c-merge', parentCommitId: 'c-sib', position: 1 },
      { resumeId: 'res-1', commitId: 'c-restore', parentCommitId: 'c-merge', position: 0 },
    ];
    const branches = [
      makeBranch('b-main', 'main', 'Main', 'c-merge', true),
      makeBranch('b-feat', 'feat', 'Feature', 'c-sib', false),
    ];

    const evolution = computeResumeEvolution(branches, commitRows, parentRows);
    expect(evolution.totalCommits).toBe(5);
    expect(evolution.countsByCategory).toEqual({
      initial: 1,
      feat: 1,
      fix: 0,
      refactor: 0,
      aiOpt: 1,
      merge: 1,
      restore: 1,
    });
    expect(evolution.analyzedEditingCommitsCount).toBe(2); // c1 (feat) + c-sib (ai-opt); initial/merge/restore excluded
    expect(evolution.excludedCommitCounts).toEqual({
      initial: 1,
      merge: 1,
      restore: 1,
      missingParent: 0,
    });
    // Percentages across independent sections sum > 100%
    const sumPercent = evolution.sectionModificationFrequency.reduce(
      (acc, r) => acc + (r.modificationRatePercent ?? 0),
      0
    );
    expect(sumPercent).toBeGreaterThan(100);
    expect(evolution.sectionModificationFrequency.find((r) => r.sectionKey === 'layout')?.commitsTouchingSection).toBe(1);
    expect(evolution.sectionModificationFrequency.find((r) => r.sectionKey === 'customSections')?.commitsTouchingSection).toBe(1);
    expect(evolution.sectionModificationFrequency.find((r) => r.sectionKey === 'personalInfo')?.commitsTouchingSection).toBe(1);

    // Skill coverage walks primary-parent lineage of default branch ONLY (c0 -> c1 -> c-merge), ignoring c-sib's PyTorch
    const skillAndJd = computeSkillCoverageAndAlignment(
      { defaultBranchId: 'b-main' },
      branches,
      commitRows,
      parentRows,
      [],
      []
    );
    expect(skillAndJd.documentedSkillCoverage.defaultBranchAncestryTimeline.map((t) => t.commitId)).toEqual([
      'c0',
      'c1',
      'c-merge',
    ]);
    expect(skillAndJd.documentedSkillCoverage.addedInDefaultHead.map((s) => s.displayName)).toEqual([
      'Kubernetes',
      'Rust',
    ]);
    expect(skillAndJd.documentedSkillCoverage.removedFromDefaultHead.map((s) => s.displayName)).toEqual([
      'TypeScript',
    ]);
    // Union across b-main ({Go, PostgreSQL, Kubernetes, Rust}) + b-feat ({Go, PostgreSQL, TypeScript, PyTorch}) = 6
    expect(skillAndJd.documentedSkillCoverage.unionAcrossBranchHeadsCount).toBe(6);
  });

  it('handles JD provenance cohorts, separate algorithm versions, nullable scores, negative exclusions, and single-count missing terms', () => {
    const s0 = baseSnapshot();
    const c0 = makeCommit('c0', 'b-main', 'initial', s0, '2026-03-01T00:00:00Z');
    const brMain = makeBranch('b-main', 'main', 'Main', 'c0', true);

    const apps: JobApplicationSelect[] = [
      // Pre-submission + at-submission -> combined Available at Submission (75 and 85 on v1)
      makeApp({
        id: 'app-pre',
        status: 'applied',
        submittedAt: new Date('2026-03-02T00:00:00Z'),
        commitId: 'c0',
        jdAnalysisId: 'j1',
        jdAlignmentScoreSnapshot: 75,
        jdEvaluatedSnapshotHash: 'h1',
        jdAnalysisAlgorithmVersion: 'jd-alignment-v1',
        jdAnalyzedAt: new Date('2026-03-01T00:00:00Z'),
        jdLinkedAt: new Date('2026-03-01T12:00:00Z'),
        jdLinkedContext: 'pre_submission',
      }),
      makeApp({
        id: 'app-sub-deleted',
        status: 'interview',
        submittedAt: new Date('2026-03-03T00:00:00Z'),
        commitId: 'c0',
        jdAnalysisId: null, // deleted full analysis!
        jdAlignmentScoreSnapshot: 85,
        jdEvaluatedSnapshotHash: 'h2',
        jdAnalysisAlgorithmVersion: 'jd-alignment-v1',
        jdAnalyzedAt: new Date('2026-03-02T00:00:00Z'),
        jdLinkedAt: new Date('2026-03-03T00:00:00Z'),
        jdLinkedContext: 'submission',
      }),
      // Retrospective link (must NEVER enter Available at Submission!)
      makeApp({
        id: 'app-retro',
        status: 'rejected',
        submittedAt: new Date('2026-03-04T00:00:00Z'),
        commitId: 'c0',
        jdAnalysisId: 'j2',
        jdAlignmentScoreSnapshot: 40,
        jdEvaluatedSnapshotHash: 'h3',
        jdAnalysisAlgorithmVersion: 'jd-alignment-v1',
        jdAnalyzedAt: new Date('2026-03-06T00:00:00Z'),
        jdLinkedAt: new Date('2026-03-06T01:00:00Z'),
        jdLinkedContext: 'retrospective',
      }),
      // Nullable insufficient score at submission (never coerced to 0)
      makeApp({
        id: 'app-null-jd',
        status: 'applied',
        submittedAt: new Date('2026-03-05T00:00:00Z'),
        commitId: 'c0',
        jdAnalysisId: 'j3',
        jdAlignmentScoreSnapshot: null,
        jdEvaluatedSnapshotHash: 'h4',
        jdAnalysisAlgorithmVersion: 'jd-alignment-v2',
        jdAnalyzedAt: new Date('2026-03-05T00:00:00Z'),
        jdLinkedAt: new Date('2026-03-05T00:00:00Z'),
        jdLinkedContext: 'submission',
      }),
    ];

    const jdRows: JdAnalysisSelect[] = [
      {
        id: 'j1',
        resumeId: 'res-1',
        targetType: 'commit',
        branchId: 'b-main',
        commitId: 'c0',
        draftBaseCommitId: null,
        evaluatedSnapshot: null,
        evaluatedSnapshotHash: 'h1',
        evaluatedAt: new Date('2026-03-01T00:00:00Z'),
        algorithmVersion: 'jd-alignment-v1',
        providerName: 'claude',
        modelId: 'haiku',
        fallbackReason: null,
        company: 'Stripe',
        jobTitle: 'Eng',
        rawText: 'Need Kubernetes and Kubernetes',
        requirements: [],
        alignmentScore: 75,
        scoreBreakdown: { insufficientRequirements: false },
        matchingBreakdown: [
          {
            requirementId: 'r1',
            text: 'Kubernetes required',
            priority: 'required',
            kind: 'positive',
            operator: 'SINGLE',
            category: 'technical_skill',
            weight: 2,
            status: 'missing',
            strength: 'not_found',
            credit: 0,
            matchedTerms: [],
            missingTerms: ['Kubernetes'],
            evidenceSources: [],
          },
          {
            requirementId: 'r2',
            text: 'Also mentions Kubernetes in second requirement',
            priority: 'preferred',
            kind: 'positive',
            operator: 'SINGLE',
            category: 'technical_skill',
            weight: 1,
            status: 'missing',
            strength: 'not_found',
            credit: 0,
            matchedTerms: [],
            missingTerms: ['kubernetes'], // duplicate normalized term inside same analysis run!
            evidenceSources: [],
          },
          {
            requirementId: 'r3',
            text: 'No PHP experience',
            priority: 'required',
            kind: 'negative',
            operator: 'SINGLE',
            category: 'technical_skill',
            weight: 2,
            status: 'missing',
            strength: 'negative_clear',
            credit: 1,
            matchedTerms: [],
            missingTerms: ['PHP'], // negative requirement MUST NOT appear in missing terms!
            evidenceSources: [],
          },
        ],
        suggestions: [],
        createdAt: new Date('2026-03-01T00:00:00Z'),
      },
      {
        id: 'j3',
        resumeId: 'res-1',
        targetType: 'draft',
        branchId: 'b-main',
        commitId: null,
        draftBaseCommitId: 'c0',
        evaluatedSnapshot: s0,
        evaluatedSnapshotHash: 'h4',
        evaluatedAt: new Date('2026-03-05T00:00:00Z'),
        algorithmVersion: 'jd-alignment-v2',
        providerName: 'claude',
        modelId: 'haiku',
        fallbackReason: null,
        company: 'SmallCo',
        jobTitle: 'Eng',
        rawText: 'Short JD',
        requirements: [],
        alignmentScore: null,
        scoreBreakdown: { insufficientRequirements: true },
        matchingBreakdown: [],
        suggestions: [],
        createdAt: new Date('2026-03-05T00:00:00Z'),
      },
    ];

    const out = computeSkillCoverageAndAlignment(
      { defaultBranchId: 'b-main' },
      [brMain],
      [c0],
      [],
      apps,
      jdRows
    );

    // Cohort separation
    expect(out.applicationJdAttribution.availableAtSubmission.totalApplications).toBe(3);
    expect(out.applicationJdAttribution.availableAtSubmission.preSubmissionCount).toBe(1);
    expect(out.applicationJdAttribution.availableAtSubmission.atSubmissionCount).toBe(2);
    expect(out.applicationJdAttribution.availableAtSubmission.deletedAnalysisRecordCount).toBe(1);
    expect(out.applicationJdAttribution.availableAtSubmission.insufficientRequirementsCount).toBe(1);
    expect(out.applicationJdAttribution.availableAtSubmission.byAlgorithmVersion).toEqual([
      {
        algorithmVersion: 'jd-alignment-v1',
        scoredCount: 2,
        averageScore: 80, // (75 + 85) / 2 — does NOT include retrospective 40 or nullable j3!
        minScore: 75,
        maxScore: 85,
      },
    ]);

    expect(out.applicationJdAttribution.retrospectivePostSubmission.totalApplications).toBe(1);
    expect(out.applicationJdAttribution.retrospectivePostSubmission.byAlgorithmVersion[0].averageScore).toBe(40);

    // Algorithm version & targetType counts
    expect(out.jdAlignmentSummary.commitTargetRunsCount).toBe(1);
    expect(out.jdAlignmentSummary.draftTargetRunsCount).toBe(1);
    expect(out.jdAlignmentSummary.insufficientRequirementsRunsCount).toBe(1);
    expect(out.jdAlignmentSummary.byAlgorithmVersion).toHaveLength(1); // only j1 scored; j3 nullable is not coerced to 0

    // Missing terms & negative exclusion
    expect(out.requirementCoverage.eligibleAnalysisRunsDenominator).toBe(1);
    expect(out.requirementCoverage.negativeRequirementsExcludedCount).toBe(1);
    expect(out.requirementCoverage.topRecurringMissingTerms).toEqual([
      {
        normalizedTerm: 'kubernetes',
        displayTerm: 'Kubernetes',
        analysisRunsCount: 1, // counted once even though matched twice in j1!
        shareOfEligibleRunsPercent: 100,
      },
    ]);
  });

  it('extracts documented skills cleanly across all 4 canonical resume sections', () => {
    const snap = baseSnapshot({
      skillCategories: [{ id: 'c1', category: 'Langs', skills: [{ id: 's1', name: ' TypeScript  ' }] }],
      experience: [{ ...baseSnapshot().experience[0], technologies: ['typescript', 'Go'] }],
      projects: [
        {
          id: 'p1',
          name: 'Proj',
          highlights: [],
          technologies: ['PostgreSQL'],
          metrics: [],
          isCurrent: false,
        },
      ],
      customSections: [
        {
          id: 'cs1',
          title: 'OSS',
          entries: [
            {
              id: 'e1',
              title: 'Contrib',
              highlights: [],
              technologies: ['Rust'],
              links: [],
            },
          ],
        },
      ],
    });

    const skills = extractDocumentedSkills(snap);
    expect(skills.map((s) => s.normalizedKey)).toEqual(['go', 'postgresql', 'rust', 'typescript']);
    expect(skills.find((s) => s.normalizedKey === 'typescript')?.sources).toEqual([
      'skill_category',
      'experience',
    ]);
  });

  it('flags exceeds_inline_diff_limit and returns null section modification rates above MAX_ANALYTICS_INLINE_DIFF_COMMITS without silent truncation', () => {
    const brMain = makeBranch('b-main', 'main', 'Main', 'c1000', true);
    const rootSnap = baseSnapshot();
    const commits: CommitSelect[] = [
      makeCommit('c0', 'b-main', 'initial', rootSnap, '2026-01-01T00:00:00Z'),
    ];
    const parents: CommitParentSelect[] = [];
    for (let i = 1; i <= 1000; i++) {
      const ts = new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString();
      commits.push(makeCommit(`c${i}`, 'b-main', 'feat', rootSnap, ts));
      parents.push({
        resumeId: brMain.resumeId,
        commitId: `c${i}`,
        parentCommitId: `c${i - 1}`,
        position: 0,
      });
    }

    expect(commits.length).toBe(1001);
    const evolution = computeResumeEvolution([brMain], commits, parents);
    expect(evolution.totalCommits).toBe(1001);
    expect(evolution.sectionModificationFrequencyStatus).toBe('exceeds_inline_diff_limit');
    expect(evolution.analyzedEditingCommitsCount).toBe(0);
    expect(evolution.excludedCommitCounts.missingParent).toBe(0);
    expect(evolution.sectionModificationFrequency.every((s) => s.modificationRatePercent === null)).toBe(true);
  });
});

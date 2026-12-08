import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AnalyticsDashboard } from './AnalyticsDashboard';
import type { ApiResumeAnalyticsReport } from '../types/api';

function makeSampleReport(
  overrides: Partial<ApiResumeAnalyticsReport> = {}
): ApiResumeAnalyticsReport {
  return {
    resumeId: 'res-1',
    resumeTitle: 'Systems Architect Resume',
    computedAt: '2026-12-08T12:00:00.000Z',
    reportCompleteness: {
      isComplete: true,
      totalCommits: 4,
      totalApplications: 5,
      totalJdAnalyses: 2,
      notes: [],
    },
    funnel: {
      sampleSizeStatus: 'small_sample',
      smallSampleThreshold: 5,
      submittedTotalCount: 3,
      unsubmittedSummary: {
        totalUnsubmittedCount: 2,
        savedCount: 1,
        withdrawnBeforeApplyCount: 1,
      },
      progressionMetrics: {
        anyProgressBeyondAppliedCount: 2,
        anyProgressRatePercent: 66.7,
        interviewReachedCount: 1,
        interviewRatePercent: 33.3,
        offerReachedCount: 0,
        offerRatePercent: 0,
        acceptedCount: 0,
        acceptedRatePercent: 0,
        rejectedCount: 1,
        withdrawnAfterSubmitCount: 0,
        activeInPipelineCount: 2,
        reopenedApplicationsCount: 0,
      },
      stageProgression: [
        {
          stage: 'applied',
          uniqueApplicationsReachedCount: 3,
          currentStatusCount: 1,
          totalEffectiveOccurrencesCount: 3,
          rateOverSubmittedPercent: 100,
        },
        {
          stage: 'screening',
          uniqueApplicationsReachedCount: 1,
          currentStatusCount: 1,
          totalEffectiveOccurrencesCount: 1,
          rateOverSubmittedPercent: 33.3,
        },
        {
          stage: 'online_assessment',
          uniqueApplicationsReachedCount: 0,
          currentStatusCount: 0,
          totalEffectiveOccurrencesCount: 0,
          rateOverSubmittedPercent: 0,
        },
        {
          stage: 'interview',
          uniqueApplicationsReachedCount: 1,
          currentStatusCount: 0,
          totalEffectiveOccurrencesCount: 2,
          rateOverSubmittedPercent: 33.3,
        },
        {
          stage: 'offer',
          uniqueApplicationsReachedCount: 0,
          currentStatusCount: 0,
          totalEffectiveOccurrencesCount: 0,
          rateOverSubmittedPercent: 0,
        },
        {
          stage: 'accepted',
          uniqueApplicationsReachedCount: 0,
          currentStatusCount: 0,
          totalEffectiveOccurrencesCount: 0,
          rateOverSubmittedPercent: 0,
        },
        {
          stage: 'rejected',
          uniqueApplicationsReachedCount: 1,
          currentStatusCount: 1,
          totalEffectiveOccurrencesCount: 1,
          rateOverSubmittedPercent: 33.3,
        },
        {
          stage: 'withdrawn',
          uniqueApplicationsReachedCount: 0,
          currentStatusCount: 0,
          totalEffectiveOccurrencesCount: 0,
          rateOverSubmittedPercent: 0,
        },
      ],
      correctedTransitionsExcludedCount: 1,
      disclaimer:
        'Based on currently retained records using effective stage history (superseded accidental transitions excluded).',
    },
    branchOutcomes: {
      totalSubmittedApplications: 3,
      buckets: [
        {
          bucketKey: 'branch:b1',
          kind: 'active_branch',
          branchId: 'b1',
          branchName: 'main',
          displayName: 'Main',
          color: '#121212',
          isDefault: true,
          observedHistoricalBranchNames: [],
          submittedCount: 2,
          sampleSizeStatus: 'small_sample',
          screeningCount: 1,
          onlineAssessmentCount: 0,
          interviewCount: 1,
          offerCount: 0,
          acceptedCount: 0,
          rejectedCount: 1,
          withdrawnCount: 0,
          activeCount: 1,
          interviewRatePercent: 50,
          offerRatePercent: 0,
          unsubmittedSavedCount: 1,
        },
        {
          bucketKey: '__detached_historical__',
          kind: 'detached_historical_branch',
          branchId: null,
          branchName: null,
          displayName: 'Detached Historical Branches (Branch Deleted)',
          color: '#946B12',
          isDefault: false,
          observedHistoricalBranchNames: ['legacy-ml'],
          submittedCount: 1,
          sampleSizeStatus: 'small_sample',
          screeningCount: 0,
          onlineAssessmentCount: 0,
          interviewCount: 0,
          offerCount: 0,
          acceptedCount: 0,
          rejectedCount: 0,
          withdrawnCount: 0,
          activeCount: 1,
          interviewRatePercent: 0,
          offerRatePercent: 0,
          unsubmittedSavedCount: 0,
        },
      ],
      attributionNotes: ['Active branches group by immutable UUID.'],
      disclaimer: 'Observed outcomes do not establish causality.',
    },
    evolution: {
      totalCommits: 4,
      countsByCategory: {
        initial: 1,
        feat: 1,
        fix: 0,
        refactor: 0,
        aiOpt: 1,
        merge: 0,
        restore: 1,
      },
      aiOptimizationShareOfNonInitialPercent: 33.3,
      analyzedEditingCommitsCount: 2,
      excludedCommitCounts: {
        initial: 1,
        merge: 0,
        restore: 1,
        missingParent: 0,
      },
      sectionModificationFrequencyStatus: 'complete',
      sectionModificationFrequency: [
        {
          sectionKey: 'summary',
          sectionName: 'Executive Summary',
          commitsTouchingSection: 2,
          modificationRatePercent: 100,
          totalEntityChanges: 2,
        },
        {
          sectionKey: 'experience',
          sectionName: 'Work Experience',
          commitsTouchingSection: 1,
          modificationRatePercent: 50,
          totalEntityChanges: 3,
        },
      ],
      commitActivityByDate: [{ date: '2026-12-08', totalCommits: 4, aiOptCommits: 1 }],
      branches: [
        {
          branchId: 'b1',
          name: 'main',
          displayName: 'Main',
          color: '#121212',
          isDefault: true,
          headCommitId: 'c4',
          directCommitCount: 4,
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
      evolutionNotes: ['Excluded initial, merge, and restore commits from editing frequency.'],
    },
    skillCoverageAndAlignment: {
      documentedSkillCoverage: {
        initialCommitId: 'c1',
        defaultBranchId: 'b1',
        defaultBranchName: 'main',
        defaultBranchHeadCommitId: 'c4',
        initialUniqueSkillsCount: 2,
        defaultHeadUniqueSkillsCount: 3,
        unionAcrossBranchHeadsCount: 3,
        addedInDefaultHead: [
          {
            normalizedKey: 'rust',
            displayName: 'Rust',
            sources: ['skill_category'],
          },
        ],
        removedFromDefaultHead: [],
        defaultHeadSkills: [],
        branchHeadCoverage: [],
        defaultBranchAncestryTimeline: [
          {
            commitId: 'c1',
            createdAt: '2026-12-01T00:00:00Z',
            category: 'initial',
            uniqueSkillsCount: 2,
            addedCountSinceParent: 0,
            removedCountSinceParent: 0,
          },
        ],
        coverageNote: 'Documented skill coverage only.',
      },
      jdAlignmentSummary: {
        totalAnalysisRuns: 2,
        commitTargetRunsCount: 1,
        draftTargetRunsCount: 1,
        scoredRunsCount: 1,
        insufficientRequirementsRunsCount: 1,
        byAlgorithmVersion: [
          {
            algorithmVersion: 'jd-alignment-v1',
            scoredCount: 1,
            averageScore: 78,
            minScore: 78,
            maxScore: 78,
          },
        ],
        analysesTimeline: [],
        methodologyNote: 'Analysis runs (not unique postings).',
      },
      applicationJdAttribution: {
        availableAtSubmission: {
          totalApplications: 2,
          preSubmissionCount: 1,
          atSubmissionCount: 1,
          scoredCount: 1,
          insufficientRequirementsCount: 1,
          deletedAnalysisRecordCount: 1,
          byAlgorithmVersion: [
            {
              algorithmVersion: 'jd-alignment-v1',
              scoredCount: 1,
              averageScore: 78,
              minScore: 78,
              maxScore: 78,
            },
          ],
        },
        retrospectivePostSubmission: {
          totalApplications: 1,
          scoredCount: 1,
          insufficientRequirementsCount: 0,
          deletedAnalysisRecordCount: 0,
          byAlgorithmVersion: [
            {
              algorithmVersion: 'jd-alignment-v1',
              scoredCount: 1,
              averageScore: 42,
              minScore: 42,
              maxScore: 42,
            },
          ],
        },
        unlinkedSubmittedCount: 0,
      },
      requirementCoverage: {
        eligibleAnalysisRunsDenominator: 1,
        negativeRequirementsExcludedCount: 1,
        totalPositiveRequirementsEvaluated: 3,
        required: { total: 2, matched: 1, partial: 0, missing: 1 },
        preferred: { total: 1, matched: 1, partial: 0, missing: 0 },
        topRecurringMissingTerms: [
          {
            normalizedTerm: 'kubernetes',
            displayTerm: 'Kubernetes',
            analysisRunsCount: 1,
            shareOfEligibleRunsPercent: 100,
          },
        ],
        note: 'Counted at most once per run.',
      },
    },
    ...overrides,
  };
}

describe('AnalyticsDashboard Component Tests', () => {
  it('renders loading, error retry, and empty unavailable rates honestly without zero coercion', () => {
    const onRefresh = vi.fn(async () => {});
    const { rerender } = render(
      <AnalyticsDashboard report={null} isLoading={true} error={null} onRefresh={onRefresh} />
    );
    expect(screen.getByText(/Computing empirical ledger from PostgreSQL snapshot/i)).toBeInTheDocument();

    rerender(
      <AnalyticsDashboard
        report={null}
        isLoading={false}
        error="Database timeout"
        onRefresh={onRefresh}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Database timeout');
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // Empty submission & empty editing commits report renders "Unavailable", never fake 0%
    const emptyReport = makeSampleReport({
      funnel: {
        ...makeSampleReport().funnel,
        sampleSizeStatus: 'empty',
        submittedTotalCount: 0,
        progressionMetrics: {
          ...makeSampleReport().funnel.progressionMetrics,
          interviewReachedCount: 0,
          interviewRatePercent: null,
          offerReachedCount: 0,
          offerRatePercent: null,
          acceptedRatePercent: null,
          anyProgressRatePercent: null,
        },
      },
      evolution: {
        ...makeSampleReport().evolution,
        analyzedEditingCommitsCount: 0,
        sectionModificationFrequencyStatus: 'no_editing_commits',
      },
    });

    rerender(
      <AnalyticsDashboard report={emptyReport} isLoading={false} error={null} onRefresh={onRefresh} />
    );
    expect(screen.getByText(/No Retained Submissions \(n = 0\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/No eligible editing commits yet/i)).toBeInTheDocument();
  });

  it('displays exact denominators, non-causality notices, separated JD cohorts, detached branch disclosures, and no mock values', () => {
    const report = makeSampleReport();
    render(
      <AnalyticsDashboard report={report} isLoading={false} error={null} onRefresh={vi.fn(async () => {})} />
    );

    // Explicit non-causality and correction audit notices
    expect(
      screen.getByText(/Descriptive Empirical Observations Only/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/1 corrected excluded/i)).toBeInTheDocument();
    expect(screen.getByText(/1 of 3 submitted/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Small Sample \(n = 3 < 5\)/i).length).toBeGreaterThan(0);

    // Separated retrospective vs submission cohorts (78% vs 42%, never blended)
    expect(screen.getByText(/pre_submission: 1, at_submission: 1/i)).toBeInTheDocument();
    expect(screen.getByText(/Retrospective \(Post-Submission Only — Never Blended\)/i)).toBeInTheDocument();
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.getAllByText('78%').length).toBeGreaterThan(0);

    // Detached branch bucket preserves historical name disclosure
    expect(screen.getByText(/legacy-ml/i)).toBeInTheDocument();

    // Recurring missing term + skill delta
    expect(screen.getByText(/\+ Rust/i)).toBeInTheDocument();
    expect(screen.getByText(/Kubernetes: 1\/1 runs \(100%\)/i)).toBeInTheDocument();

    // Ensure old mock numbers were completely purged
    expect(screen.queryByText(/PyTorch \/ CUDA/i)).toBeNull();
    expect(screen.queryByText(/Raft \/ Consensus/i)).toBeNull();
  });
});

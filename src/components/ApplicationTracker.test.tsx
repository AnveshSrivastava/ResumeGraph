import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ApplicationTracker } from './ApplicationTracker';
import { ApiError } from '../services/apiClient';
import type {
  ApiCompatibleJdAnalysis,
  ApiJobApplicationDetail,
  ApiJobApplicationSummary,
} from '../types/api';
import type { ResumeBranch, ResumeData, ResumeVersion } from '../types/resume';
import { getReachableCommitsForBranch } from './tracker/trackerHelpers';

const emptyResumeData: ResumeData = {
  id: 'res-1',
  versionId: 'c1',
  branchId: 'b-main',
  profile: {
    fullName: 'Ada Lovelace',
    title: 'Systems Architect',
    email: 'ada@example.org',
    phone: '',
    location: 'London',
  },
  summary: { text: 'Summary' },
  links: [],
  experience: [],
  education: [],
  projects: [],
  skillCategories: [],
  certifications: [],
  achievements: [],
  publications: [],
  customSections: [],
  sectionOrder: ['summary', 'experience', 'projects', 'education', 'skills'],
  visibleSections: {
    summary: true,
    experience: true,
    projects: true,
    education: true,
    skills: true,
    certifications: true,
    achievements: true,
    publications: true,
  },
};

const branches: ResumeBranch[] = [
  {
    id: 'b-main',
    name: 'main',
    displayName: 'Main',
    color: '#121212',
    description: '',
    targetRole: '',
    headVersionId: 'c2',
    createdAt: '2026-03-01T00:00:00Z',
  },
  {
    id: 'b-feat',
    name: 'feature-x',
    displayName: 'Feature X',
    color: '#264634',
    description: '',
    targetRole: '',
    headVersionId: 'c3',
    createdAt: '2026-03-02T00:00:00Z',
  },
];

const versions: ResumeVersion[] = [
  {
    id: 'c1',
    branchId: 'b-main',
    parentVersionIds: [],
    timestamp: '2026-03-01T00:00:00Z',
    author: 'Ada',
    commitMessage: 'Initial C1',
    changeSummary: [],
    changeCategory: 'initial',
    resumeData: emptyResumeData,
  },
  {
    id: 'c2',
    branchId: 'b-main',
    parentVersionIds: ['c1'],
    timestamp: '2026-03-02T00:00:00Z',
    author: 'Ada',
    commitMessage: 'Commit C2 on main',
    changeSummary: [],
    changeCategory: 'feat',
    resumeData: emptyResumeData,
  },
  {
    id: 'c3',
    branchId: 'b-feat',
    parentVersionIds: ['c1'],
    timestamp: '2026-03-03T00:00:00Z',
    author: 'Ada',
    commitMessage: 'Commit C3 feature only',
    changeSummary: [],
    changeCategory: 'feat',
    resumeData: emptyResumeData,
  },
];

function makeDetail(overrides: Partial<ApiJobApplicationDetail> = {}): ApiJobApplicationDetail {
  return {
    id: 'app-1',
    resumeId: 'res-1',
    company: 'Stripe',
    jobTitle: 'Staff Engineer',
    location: null,
    salaryRange: null,
    jobUrl: 'https://stripe.com/jobs/123',
    notes: '',
    status: 'applied',
    branchId: 'b-main',
    submittedBranchName: 'main',
    branchDisplayName: 'Main',
    isBranchDetached: false,
    commitId: 'c1',
    commitMessage: 'Initial C1',
    commitCategory: 'initial',
    commitCreatedAt: '2026-03-01T00:00:00Z',
    jdAnalysisId: null,
    jdAlignmentScoreSnapshot: null,
    jdEvaluatedSnapshotHash: null,
    jdAnalysisAlgorithmVersion: null,
    jdAnalyzedAt: null,
    jdLinkedAt: null,
    jdLinkedContext: null,
    isJdAnalysisDeleted: false,
    appliedDate: '2026-03-05',
    submittedAt: '2026-03-05T10:00:00Z',
    hasSubmitted: true,
    version: 1,
    createdAt: '2026-03-05T10:00:00Z',
    updatedAt: '2026-03-05T10:00:00Z',
    events: [
      {
        id: 'ev-1',
        resumeId: 'res-1',
        applicationId: 'app-1',
        sequenceNumber: 1,
        applicationVersion: 1,
        eventType: 'created',
        fromStatus: null,
        toStatus: 'applied',
        eventDate: '2026-03-05',
        note: 'Submitted.',
        isCorrection: false,
        correctsEventId: null,
        supersededByEventId: null,
        createdAt: '2026-03-05T10:00:00Z',
      },
    ],
    effectiveEvents: [],
    effectiveReachedStatuses: ['applied'],
    ...overrides,
  };
}

describe('ApplicationTracker Component Tests', () => {
  it('filters commits strictly by DAG branch ancestry', () => {
    const mainCommits = getReachableCommitsForBranch('b-main', branches, versions);
    expect(mainCommits.map((v) => v.id)).toEqual(['c1', 'c2']);

    const featCommits = getReachableCommitsForBranch('b-feat', branches, versions);
    expect(featCommits.map((v) => v.id)).toEqual(['c1', 'c3']);

    const detached = getReachableCommitsForBranch(null, branches, versions);
    expect(detached.map((v) => v.id)).toEqual(['c1', 'c2', 'c3']);
  });

  it('creates a saved opportunity with zero fabricated defaults and lists only compatible JD analyses', async () => {
    const compatibleForC2: ApiCompatibleJdAnalysis[] = [
      {
        id: 'jd-c2',
        resumeId: 'res-1',
        targetType: 'commit',
        branchId: 'b-main',
        commitId: 'c2',
        evaluatedSnapshotHash: 'hash-c2',
        evaluatedAt: '2026-03-04T00:00:00Z',
        algorithmVersion: 'jd-alignment-v1',
        company: 'Linear',
        jobTitle: 'Product Infra',
        alignmentScore: 78,
        insufficientRequirements: false,
        compatibilityReason: 'exact_commit_match',
        createdAt: '2026-03-04T00:00:00Z',
      },
    ];

    const fetchCompat = vi.fn(async (commitId: string) =>
      commitId === 'c2' ? compatibleForC2 : []
    );
    const onCreate = vi.fn(async (req) => makeDetail({ company: req.company, jobTitle: req.jobTitle, status: 'saved', hasSubmitted: false, appliedDate: null, submittedAt: null }));

    render(
      <ApplicationTracker
        resumeId="res-1"
        branches={branches}
        versions={versions}
        activeBranchId="b-main"
        activeHeadCommitId="c2"
        hasUncommittedChanges={true}
        hasUnknownDraftBase={false}
        applications={[]}
        isLoadingList={false}
        listError={null}
        onRefreshList={vi.fn(async () => {})}
        onLoadApplicationDetail={vi.fn(async () => makeDetail())}
        onFetchCompatibleAnalyses={fetchCompat}
        onCreateApplication={onCreate}
        onUpdateApplication={vi.fn(async () => makeDetail())}
        onTransitionApplication={vi.fn(async () => makeDetail())}
        onDeleteApplication={vi.fn(async () => {})}
        onInspectSubmittedResume={vi.fn()}
        onRequestCommitDraftFirst={vi.fn()}
      />
    );

    expect(screen.getByText(/You have uncommitted working draft edits/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Log Application/i }));

    await waitFor(() => expect(fetchCompat).toHaveBeenCalledWith('c2', expect.any(AbortSignal)));
    const jdSelect = screen.getByLabelText(/Compatible JD analysis picker/i);
    expect(jdSelect).toHaveTextContent(/Linear — Product Infra \(78% JD Alignment\)/i);

    fireEvent.change(document.getElementById('app-company-input')!, { target: { value: 'Figma' } });
    fireEvent.change(document.getElementById('app-role-input')!, { target: { value: 'Core Eng' } });
    fireEvent.click(screen.getByRole('button', { name: /Save to Pipeline/i }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const [submittedPayload] = onCreate.mock.calls[0];
    // Must not inject fake '$160,000', fake 'Remote', or fake notes
    expect(submittedPayload.location).toBeNull();
    expect(submittedPayload.salaryRange).toBeNull();
    expect(submittedPayload.notes).toBe('');
    expect(submittedPayload.status).toBe('saved');
  });

  it('locks provenance after submission, supports accidental correction mode, and preserves edits during stale-version recovery', async () => {
    const offerMistakeDetail = makeDetail({
      version: 2,
      status: 'offer',
      events: [
        {
          id: 'ev-1',
          resumeId: 'res-1',
          applicationId: 'app-1',
          sequenceNumber: 1,
          applicationVersion: 1,
          eventType: 'created',
          fromStatus: null,
          toStatus: 'applied',
          eventDate: '2026-03-05',
          note: 'Submitted.',
          isCorrection: false,
          correctsEventId: null,
          supersededByEventId: null,
          createdAt: '2026-03-05T10:00:00Z',
        },
        {
          id: 'ev-2',
          resumeId: 'res-1',
          applicationId: 'app-1',
          sequenceNumber: 2,
          applicationVersion: 2,
          eventType: 'stage_transition',
          fromStatus: 'applied',
          toStatus: 'offer',
          eventDate: '2026-03-08',
          note: 'Clicked offer by mistake',
          isCorrection: false,
          correctsEventId: null,
          supersededByEventId: null,
          createdAt: '2026-03-08T10:00:00Z',
        },
      ],
      effectiveReachedStatuses: ['applied', 'offer'],
    });

    const refreshedV3 = makeDetail({
      ...offerMistakeDetail,
      version: 3,
      notes: 'Server updated note elsewhere',
    });

    const onLoadDetail = vi
      .fn()
      .mockResolvedValueOnce(offerMistakeDetail)
      .mockResolvedValueOnce(refreshedV3);

    const onUpdate = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(409, 'STALE_APPLICATION_VERSION', 'Stale version'))
      .mockResolvedValueOnce({ ...refreshedV3, version: 4, notes: 'My unsaved local note!' });

    const onTransition = vi.fn(async (_id, req) =>
      makeDetail({
        ...refreshedV3,
        version: 5,
        status: req.toStatus,
      })
    );

    const apps: ApiJobApplicationSummary[] = [offerMistakeDetail];

    render(
      <ApplicationTracker
        resumeId="res-1"
        branches={branches}
        versions={versions}
        activeBranchId="b-main"
        activeHeadCommitId="c2"
        hasUncommittedChanges={false}
        hasUnknownDraftBase={false}
        applications={apps}
        isLoadingList={false}
        listError={null}
        onRefreshList={vi.fn(async () => {})}
        onLoadApplicationDetail={onLoadDetail}
        onFetchCompatibleAnalyses={vi.fn(async () => [])}
        onCreateApplication={vi.fn(async () => offerMistakeDetail)}
        onUpdateApplication={onUpdate}
        onTransitionApplication={onTransition}
        onDeleteApplication={vi.fn(async () => {})}
        onInspectSubmittedResume={vi.fn()}
        onRequestCommitDraftFirst={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Manage/i }));
    await waitFor(() =>
      expect(screen.getByText(/Locked Resume Submission Provenance/i)).toBeInTheDocument()
    );

    // Submitted provenance is locked (no editable Target Commit select in drawer)
    expect(screen.queryByLabelText(/Target commit/i)).toBeNull();

    // User types a note and saves, hitting 409 STALE_APPLICATION_VERSION
    const noteArea = document.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(noteArea, { target: { value: 'My unsaved local note!' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Details \(v2\)/i }));

    await waitFor(() =>
      expect(screen.getByText(/Concurrent Update Detected \(Refreshed to v3\)/i)).toBeInTheDocument()
    );
    // Unsaved typed note was preserved across refresh
    expect(screen.getByDisplayValue('My unsaved local note!')).toBeInTheDocument();

    // User acknowledges and retries against v3 -> succeeds
    fireEvent.click(screen.getByRole('button', { name: /Acknowledge & Continue Editing/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Details \(v3\)/i }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));

    // Record accidental stage correction targeting ev-2
    fireEvent.click(screen.getByLabelText(/Correct Latest Accidental Transition/i));
    fireEvent.change(screen.getByLabelText(/Next application stage/i), {
      target: { value: 'rejected' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/Explain why the latest transition is being corrected/i),
      { target: { value: 'Misclicked offer instead of rejected' } }
    );
    fireEvent.click(screen.getByRole('button', { name: /Record Correction/i }));

    await waitFor(() => expect(onTransition).toHaveBeenCalledTimes(1));
    expect(onTransition.mock.calls[0][1]).toMatchObject({
      isCorrection: true,
      correctsEventId: 'ev-2',
      toStatus: 'rejected',
    });
  });
});

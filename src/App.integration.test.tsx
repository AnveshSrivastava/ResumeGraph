import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { authApi } from './services/authApi';
import { resumeApi } from './services/resumeApi';
import { ApiResumeWithGraph } from './types/api';
import { MASTER_RESUME_DATA } from './data/initialData';
import { buildDraftStorageKey, saveUnsavedDraft } from './utils/draftStorage';
import { ApiError } from './services/apiClient';

function makeGraph(
  userId: string,
  resumeId: string,
  branchId: string,
  title: string,
  summaryText: string
): ApiResumeWithGraph {
  return {
    resume: {
      id: resumeId,
      userId,
      title,
      defaultBranchId: branchId,
      deletedAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    branches: [
      {
        id: branchId,
        resumeId,
        name: 'main',
        displayName: 'Main',
        color: '#121212',
        description: 'Canonical main branch',
        headCommitId: 'commit-1111',
        isDefault: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
    activeBranch: {
      id: branchId,
      resumeId,
      name: 'main',
      displayName: 'Main',
      color: '#121212',
      description: 'Canonical main branch',
      headCommitId: 'commit-1111',
      isDefault: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    headCommit: {
      id: 'commit-1111',
      resumeId,
      branchId,
      parentCommitIds: [],
      message: 'Initial commit',
      category: 'initial',
      schemaVersion: 2,
      createdAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        schemaVersion: 2,
        personalInfo: { fullName: title, headline: 'Software Engineer' },
        summary: summaryText,
        links: [],
        experience: [],
        education: [],
        projects: [],
        skillCategories: [],
        certifications: [],
        achievements: [],
        publications: [],
        customSections: [],
        sectionOrder: [
          'summary',
          'links',
          'experience',
          'education',
          'projects',
          'skills',
          'certifications',
          'achievements',
          'publications',
        ],
        visibleSections: { summary: true },
      },
    },
  };
}

describe('Protected App Integration Workflow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('blocks unauthenticated demo workspace even when legacy localStorage profile keys exist', async () => {
    window.localStorage.setItem('resumeflow_has_profile', 'true');
    window.localStorage.setItem('resumeflow_branches', '[{"id":"legacy"}]');
    vi.spyOn(authApi, 'me').mockResolvedValueOnce(null);
    const listSpy = vi.spyOn(resumeApi, 'listResumes');

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/Create Free Account/i)).toBeInTheDocument());
    expect(screen.queryByText(/explore with pre-loaded/i)).toBeNull();
    expect(listSpy).not.toHaveBeenCalled();
    // Legacy keys must not be silently deleted
    expect(window.localStorage.getItem('resumeflow_has_profile')).toBe('true');
  });

  it('loads owned PostgreSQL resumes, restores defaultBranchId-scoped draft, saves new copy, and deletes cleanly', async () => {
    const aliceId = 'user-alice';
    const resumeId = 'res-alice-1';
    const defaultBranchId = 'branch-default-1';
    const graph = makeGraph(aliceId, resumeId, defaultBranchId, 'Alice Resume', 'Saved PG summary');

    // Seed an unsaved draft scoped with backend defaultBranchId
    saveUnsavedDraft(aliceId, resumeId, defaultBranchId, {
      ...MASTER_RESUME_DATA,
      id: resumeId,
      branchId: defaultBranchId,
      profile: { ...MASTER_RESUME_DATA.profile, fullName: 'Alice Resume' },
      summary: { text: 'Unsaved edited summary from cache' },
    });

    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: aliceId, email: 'alice@example.com', fullName: 'Alice' },
      csrfToken: 'csrf-alice',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes')
      .mockResolvedValueOnce([graph.resume])
      .mockResolvedValueOnce([
        graph.resume,
        { ...graph.resume, id: 'res-alice-2', title: 'Alice Copy' },
      ])
      .mockResolvedValueOnce([]);
    vi.spyOn(resumeApi, 'getResume').mockResolvedValueOnce(graph);

    const graph2 = makeGraph(
      aliceId,
      'res-alice-2',
      'branch-default-2',
      'Alice Copy',
      'Unsaved edited summary from cache'
    );
    const createSpy = vi.spyOn(resumeApi, 'createResume').mockResolvedValueOnce(graph2);
    const deleteSpy = vi.spyOn(resumeApi, 'deleteResume').mockResolvedValueOnce();

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    // Restores workspace & detects unsaved draft under defaultBranchId key
    await waitFor(() =>
      expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument()
    );
    expect(
      window.localStorage.getItem(buildDraftStorageKey(aliceId, resumeId, defaultBranchId))
    ).not.toBeNull();

    // Open explicit Save as New Independent Resume modal and confirm creation
    fireEvent.click(screen.getByRole('button', { name: 'Create New Resume from Draft' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/brand-new, separate resume/i);
    const titleInput = screen.getByLabelText(/New Resume Title/i);
    fireEvent.change(titleInput, { target: { value: 'Alice Copy' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Independent Resume/i }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    // Edit resume summary -> creates UNSAVED LOCAL DRAFT cached under active user + resume + defaultBranchId
    const summaryTab = screen.getByRole('button', { name: /Summary/i });
    fireEvent.click(summaryTab);
    const summaryTextarea = screen.getByDisplayValue('Unsaved edited summary from cache');
    fireEvent.change(summaryTextarea, { target: { value: 'Fresh local unsaved edit' } });
    await waitFor(() => expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument());

    // Delete current resume from header dropdown -> transitions cleanly to OnboardingWizard when 0 remain
    fireEvent.click(screen.getByTitle(/Switch active PostgreSQL resume/i));
    fireEvent.click(screen.getByText(/Delete Current Resume/i));
    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith('res-alice-2'));
    await waitFor(() =>
      expect(screen.getByText(/Building Your Personal Resume Engine/i)).toBeInTheDocument()
    );
  });

  it('keeps unsaved drafts strictly isolated when switching between resumes', async () => {
    const aliceId = 'user-alice';
    const graphA = makeGraph(aliceId, 'res-a', 'br-a', 'Resume Alpha', 'Saved Alpha summary');
    const graphB = makeGraph(aliceId, 'res-b', 'br-b', 'Resume Beta', 'Saved Beta summary');

    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: aliceId, email: 'alice@example.com', fullName: 'Alice' },
      csrfToken: 'csrf-alice',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValueOnce([graphA.resume, graphB.resume]);
    const getSpy = vi
      .spyOn(resumeApi, 'getResume')
      .mockResolvedValueOnce(graphA)
      .mockResolvedValueOnce(graphB)
      .mockResolvedValueOnce(graphA);

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    // Edit Resume A summary
    fireEvent.click(screen.getByRole('button', { name: /Summary/i }));
    fireEvent.change(screen.getByDisplayValue('Saved Alpha summary'), {
      target: { value: 'Unsaved Alpha Edit' },
    });
    await waitFor(() => expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument());

    // Switch to Resume B -> must show clean Saved Beta summary and SYNCED status
    fireEvent.click(screen.getByTitle(/Switch active PostgreSQL resume/i));
    fireEvent.click(screen.getByText('Resume Beta'));
    await waitFor(() => expect(screen.getByDisplayValue('Saved Beta summary')).toBeInTheDocument());
    expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument();

    // Switch back to Resume A -> restores A's unsaved draft cleanly
    fireEvent.click(screen.getByTitle(/Switch active PostgreSQL resume/i));
    fireEvent.click(screen.getByText('Resume Alpha'));
    await waitFor(() => expect(screen.getByDisplayValue('Unsaved Alpha Edit')).toBeInTheDocument());
    expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument();
    expect(getSpy).toHaveBeenCalledTimes(3);
  });

  it('imports PDF/DOCX in onboarding and isolates drafts when Alice logs out and Bob logs in', async () => {
    const aliceId = 'user-alice';
    const bobId = 'user-bob';
    const aliceGraph = makeGraph(aliceId, 'res-alice', 'br-alice', 'Alice Imported', 'Alice text');
    const bobGraph = makeGraph(bobId, 'res-bob', 'br-bob', 'Bob Server Resume', 'Bob server text');

    saveUnsavedDraft(aliceId, 'res-alice', 'br-alice', {
      ...MASTER_RESUME_DATA,
      summary: { text: 'Alice cached draft' },
    });
    saveUnsavedDraft(bobId, 'res-bob', 'br-bob', {
      ...MASTER_RESUME_DATA,
      summary: { text: 'Bob cached draft' },
    });

    vi.spyOn(authApi, 'me')
      .mockResolvedValueOnce({
        user: { id: aliceId, email: 'alice@example.com', fullName: 'Alice' },
        csrfToken: 'csrf-a',
        expiresAt: '2026-12-31T00:00:00.000Z',
      });
    vi.spyOn(resumeApi, 'listResumes')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([aliceGraph.resume]);
    const ingestSpy = vi.spyOn(resumeApi, 'ingestResumeFile').mockResolvedValueOnce(aliceGraph);
    vi.spyOn(authApi, 'logout').mockResolvedValueOnce();

    const { unmount } = render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByText(/Building Your Personal Resume Engine/i)).toBeInTheDocument()
    );

    // Import PDF file during onboarding
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4'], 'alice.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await waitFor(() => expect(ingestSpy).toHaveBeenCalledWith(pdfFile));
    await waitFor(() => expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument());

    // Logout Alice -> clears Alice's drafts while preserving Bob's
    fireEvent.click(screen.getByTitle(/Profile & Workspace Settings/i));
    fireEvent.click(screen.getByText('Sign Out'));
    await waitFor(() => expect(screen.getByText(/Create Free Account/i)).toBeInTheDocument());
    expect(window.localStorage.getItem(buildDraftStorageKey(aliceId, 'res-alice', 'br-alice'))).toBeNull();
    expect(window.localStorage.getItem(buildDraftStorageKey(bobId, 'res-bob', 'br-bob'))).not.toBeNull();

    unmount();

    // Now Bob logs in -> sees only Bob's resume & draft
    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: bobId, email: 'bob@example.com', fullName: 'Bob' },
      csrfToken: 'csrf-b',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValueOnce([bobGraph.resume]);
    vi.spyOn(resumeApi, 'getResume').mockResolvedValueOnce(bobGraph);

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getAllByText(/Bob Server Resume/i).length).toBeGreaterThanOrEqual(1)
    );
    expect(screen.queryByText(/Alice Imported/i)).toBeNull();
  });

  it('commits edits, handles 409 STALE_HEAD by preserving draft, creates/switches branches, views DAG & diff, and keeps Merge disabled', async () => {
    const aliceId = 'user-alice';
    const resumeId = 'res-vc-1';
    const mainBranchId = 'branch-main-1';
    const aiBranchId = 'branch-ai-1';
    const c1Graph = makeGraph(aliceId, resumeId, mainBranchId, 'Alice VC', 'Initial summary');
    const c2Graph: ApiResumeWithGraph = {
      ...c1Graph,
      branches: [
        { ...c1Graph.activeBranch, headCommitId: 'commit-2222' },
      ],
      activeBranch: { ...c1Graph.activeBranch, headCommitId: 'commit-2222' },
      headCommit: {
        ...c1Graph.headCommit,
        id: 'commit-2222',
        parentCommitIds: ['commit-1111'],
        message: 'Second remote commit',
        category: 'feat',
        snapshot: {
          ...c1Graph.headCommit.snapshot,
          summary: 'Remote summary from another tab',
        },
      },
    };
    const c3Graph: ApiResumeWithGraph = {
      ...c2Graph,
      branches: [
        { ...c2Graph.activeBranch, headCommitId: 'commit-3333' },
      ],
      activeBranch: { ...c2Graph.activeBranch, headCommitId: 'commit-3333' },
      headCommit: {
        ...c2Graph.headCommit,
        id: 'commit-3333',
        parentCommitIds: ['commit-2222'],
        message: 'Committed after refresh',
        category: 'ai-opt',
        snapshot: {
          ...c1Graph.headCommit.snapshot,
          summary: 'Alice local draft edit',
        },
      },
    };
    const aiBranchEntity = {
      id: aiBranchId,
      resumeId,
      name: 'ai-ml',
      displayName: 'AI / ML',
      color: '#264634',
      description: 'AI track',
      headCommitId: 'commit-3333',
      isDefault: false,
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    };
    const aiBranchGraph: ApiResumeWithGraph = {
      ...c3Graph,
      branches: [c3Graph.activeBranch, aiBranchEntity],
      activeBranch: aiBranchEntity,
    };

    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: aliceId, email: 'alice@example.com', fullName: 'Alice' },
      csrfToken: 'csrf-alice',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValueOnce([c1Graph.resume]);
    vi.spyOn(resumeApi, 'getResume')
      .mockResolvedValueOnce(c1Graph)
      .mockResolvedValueOnce(c2Graph) // refresh stale head
      .mockResolvedValueOnce(c3Graph) // post-commit reload
      .mockResolvedValueOnce(aiBranchGraph); // branch creation load
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValue({
      resume: c3Graph.resume,
      branches: [c3Graph.activeBranch, aiBranchEntity],
      rootCommitId: 'commit-1111',
      commits: [
        {
          id: 'commit-1111',
          resumeId,
          branchId: mainBranchId,
          parentCommitIds: [],
          message: 'Initial commit',
          category: 'initial',
          schemaVersion: 2,
          entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'commit-3333',
          resumeId,
          branchId: mainBranchId,
          parentCommitIds: ['commit-2222'],
          message: 'Committed after refresh',
          category: 'ai-opt',
          schemaVersion: 2,
          entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
          createdAt: '2026-12-02T00:00:00.000Z',
        },
      ],
    });
    const commitSpy = vi
      .spyOn(resumeApi, 'createCommit')
      .mockRejectedValueOnce(
        new ApiError(409, 'STALE_HEAD', 'Branch head has moved.', {
          expectedHeadCommitId: 'commit-1111',
          actualHeadCommitId: 'commit-2222',
        })
      )
      .mockResolvedValueOnce({
        branch: c3Graph.activeBranch,
        commit: c3Graph.headCommit,
      });
    const createBranchSpy = vi
      .spyOn(resumeApi, 'createBranch')
      .mockResolvedValueOnce(aiBranchEntity);
    const diffSpy = vi.spyOn(resumeApi, 'diffCommits').mockResolvedValueOnce({
      fromCommitId: 'commit-1111',
      toCommitId: 'commit-3333',
      fromBranchName: 'main',
      toBranchName: 'main',
      level1Sections: [
        {
          sectionKey: 'summary',
          sectionName: 'Executive Summary',
          status: 'modified',
          changeCount: 1,
          summary: 'Summary narrative updated',
        },
      ],
      level2Entities: [],
      level3Attributes: [
        {
          sectionKey: 'summary',
          entityTitle: 'Executive Summary',
          attributeName: 'Summary Text',
          oldValue: 'Initial summary',
          newValue: 'Alice local draft edit',
          type: 'text',
        },
      ],
      level4SemanticMeaning: [],
      stats: { totalAdditions: 0, totalDeletions: 0, totalModifications: 1, semanticShiftScore: 15 },
    });

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    // Confirm Three-way Merge remains disabled for Phase 5
    const mergeBtn = screen.getByRole('button', { name: /Merge/i });
    expect(mergeBtn).toBeDisabled();

    // Edit summary -> creates local draft
    fireEvent.click(screen.getByRole('button', { name: /Summary/i }));
    fireEvent.change(screen.getByDisplayValue('Initial summary'), {
      target: { value: 'Alice local draft edit' },
    });
    await waitFor(() => expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument());

    // Open CommitModal -> first attempt hits 409 STALE_HEAD
    fireEvent.click(screen.getByRole('button', { name: /Commit \*/i }));
    fireEvent.change(screen.getByLabelText(/Commit Message/i), {
      target: { value: 'Committed after refresh' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Snapshot & Commit/i }));

    await waitFor(() => expect(screen.getByText(/Stale Head Detected/i)).toBeInTheDocument());

    // Refresh Branch Head -> preserves local edit intact and clears stale warning
    fireEvent.click(screen.getByRole('button', { name: /Refresh Branch Head \(Keep Draft\)/i }));
    await waitFor(() => expect(screen.queryByText(/Stale Head Detected/i)).toBeNull());
    expect(screen.getByDisplayValue('Alice local draft edit')).toBeInTheDocument();

    // Retry commit onto refreshed HEAD (commit-2222)
    fireEvent.change(screen.getByLabelText(/Commit Message/i), {
      target: { value: 'Committed after refresh' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Snapshot & Commit/i }));
    await waitFor(() => expect(commitSpy).toHaveBeenCalledTimes(2));
    expect(commitSpy.mock.calls[1][2].expectedHeadCommitId).toBe('commit-2222');
    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    // Create new branch via Header branch menu -> Manage / Fork
    fireEvent.click(screen.getByTitle(/Switch active branch or fork a new branch/i));
    fireEvent.click(screen.getByText(/Manage \/ Fork/i));
    fireEvent.change(screen.getByLabelText(/Branch Slug/i), { target: { value: 'ai-ml' } });
    fireEvent.change(screen.getByLabelText(/Display Title/i), { target: { value: 'AI / ML' } });
    fireEvent.click(screen.getByRole('button', { name: /Create & Checkout Branch/i }));
    await waitFor(() => expect(createBranchSpy).toHaveBeenCalledTimes(1));

    // Open History Graph modal -> Diff vs HEAD -> opens SemanticDiffViewer powered by diffCommits API
    fireEvent.click(screen.getByTitle(/Open Version History Graph/i));
    await waitFor(() => expect(screen.getByText(/Resume Version Control Graph/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Diff vs HEAD/i }));
    await waitFor(() => expect(diffSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/Hierarchical Semantic Diff Engine/i)).toBeInTheDocument();
  });

  it('protects unsaved draft during historical checkout/restore AND migrates draft cleanly on Stale Head Fork Branch from My Base', async () => {
    const aliceId = 'user-alice';
    const resumeId = 'res-stale-fork';
    const mainBranchId = 'branch-main-1';
    const forkedBranchId = 'branch-fork-1';

    const c1Graph = makeGraph(aliceId, resumeId, mainBranchId, 'Alice Fork', 'C1 base summary');
    const c2MainGraph: ApiResumeWithGraph = {
      ...c1Graph,
      branches: [{ ...c1Graph.activeBranch, headCommitId: 'commit-2222' }],
      activeBranch: { ...c1Graph.activeBranch, headCommitId: 'commit-2222' },
      headCommit: {
        ...c1Graph.headCommit,
        id: 'commit-2222',
        parentCommitIds: ['commit-1111'],
        message: 'Remote main update',
        category: 'feat',
        snapshot: { ...c1Graph.headCommit.snapshot, summary: 'Remote C2 summary' },
      },
    };
    const forkedBranchEntity = {
      id: forkedBranchId,
      resumeId,
      name: 'my-rescue-branch',
      displayName: 'Rescue Branch',
      color: '#264634',
      description: 'Forked from C1',
      headCommitId: 'commit-1111',
      isDefault: false,
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    };
    const forkedGraph: ApiResumeWithGraph = {
      ...c1Graph,
      branches: [c2MainGraph.activeBranch, forkedBranchEntity],
      activeBranch: forkedBranchEntity,
    };

    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: aliceId, email: 'alice@example.com', fullName: 'Alice' },
      csrfToken: 'csrf-alice',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValueOnce([c1Graph.resume]);
    vi.spyOn(resumeApi, 'getResume')
      .mockResolvedValueOnce(c1Graph)
      .mockResolvedValueOnce(forkedGraph)
      .mockResolvedValueOnce(c2MainGraph);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValue({
      resume: c1Graph.resume,
      branches: [c1Graph.activeBranch],
      rootCommitId: 'commit-1111',
      commits: [
        {
          id: 'commit-1111',
          resumeId,
          branchId: mainBranchId,
          parentCommitIds: [],
          message: 'Initial commit',
          category: 'initial',
          schemaVersion: 2,
          entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    });
    const getCommitSpy = vi.spyOn(resumeApi, 'getCommit');
    const restoreSpy = vi.spyOn(resumeApi, 'restoreCommit');
    vi.spyOn(resumeApi, 'createCommit').mockRejectedValueOnce(
      new ApiError(409, 'STALE_HEAD', 'Branch head has moved.', {
        expectedHeadCommitId: 'commit-1111',
        actualHeadCommitId: 'commit-2222',
      })
    );
    const createBranchSpy = vi
      .spyOn(resumeApi, 'createBranch')
      .mockResolvedValueOnce(forkedBranchEntity);

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    // Edit summary -> creates local draft on main
    fireEvent.click(screen.getByRole('button', { name: /Summary/i }));
    fireEvent.change(screen.getByDisplayValue('C1 base summary'), {
      target: { value: 'Unsaved work on C1' },
    });
    await waitFor(() => expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument());

    // Open History Graph -> Load into Draft -> triggers Unsaved Local Draft Protection confirmation; cancelling keeps edit!
    fireEvent.click(screen.getByTitle(/Open Version History Graph/i));
    await waitFor(() => expect(screen.getByText(/Resume Version Control Graph/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Load into Draft/i }));
    expect(screen.getByText(/Unsaved Local Draft Protection/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancel \(Keep Draft\)/i }));
    expect(getCommitSpy).not.toHaveBeenCalled();
    expect(restoreSpy).not.toHaveBeenCalled();

    // Close VersionTreeModal via its X button
    const modalHeaders = screen.getAllByRole('dialog');
    const closeBtn = modalHeaders[0].querySelector('button');
    if (closeBtn) fireEvent.click(closeBtn);
    expect(screen.getByDisplayValue('Unsaved work on C1')).toBeInTheDocument();

    // Try commit -> hits 409 STALE_HEAD -> click "Fork Branch from My Base (commit-1)"
    fireEvent.click(screen.getByRole('button', { name: /Commit \*/i }));
    fireEvent.change(screen.getByLabelText(/Commit Message/i), { target: { value: 'My edits' } });
    fireEvent.click(screen.getByRole('button', { name: /Snapshot & Commit/i }));
    await waitFor(() => expect(screen.getByText(/Stale Head Detected/i)).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Fork Branch from My Base/i }));
    fireEvent.change(screen.getByLabelText(/Branch Slug/i), {
      target: { value: 'my-rescue-branch' },
    });
    fireEvent.change(screen.getByLabelText(/Display Title/i), {
      target: { value: 'Rescue Branch' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create & Checkout Branch/i }));

    await waitFor(() =>
      expect(createBranchSpy).toHaveBeenCalledWith(
        resumeId,
        expect.objectContaining({
          name: 'my-rescue-branch',
          sourceCommitId: 'commit-1111',
        })
      )
    );

    // Preserved draft migrated cleanly to forkedBranchId & cleared from mainBranchId
    await waitFor(() => expect(screen.getByDisplayValue('Unsaved work on C1')).toBeInTheDocument());
    expect(
      window.localStorage.getItem(buildDraftStorageKey(aliceId, resumeId, forkedBranchId))
    ).not.toBeNull();
    expect(
      window.localStorage.getItem(buildDraftStorageKey(aliceId, resumeId, mainBranchId))
    ).toBeNull();

    // Switching back to main shows clean Remote C2 summary (no stale duplicate draft)
    fireEvent.click(screen.getByTitle(/Switch active branch or fork a new branch/i));
    fireEvent.click(screen.getByText('main'));
    await waitFor(() => expect(screen.getByDisplayValue('Remote C2 summary')).toBeInTheDocument());
  });
});

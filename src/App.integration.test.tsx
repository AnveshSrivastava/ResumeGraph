import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { authApi } from './services/authApi';
import { resumeApi } from './services/resumeApi';
import { ApiCommitEntity, ApiResumeWithGraph } from './types/api';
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
    await waitFor(() =>
      expect(screen.getAllByText(/UNSAVED LOCAL DRAFT/i).length).toBeGreaterThan(0)
    );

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
    await waitFor(() =>
      expect(screen.getAllByText(/UNSAVED LOCAL DRAFT/i).length).toBeGreaterThan(0)
    );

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
    const previewSpy = vi.spyOn(resumeApi, 'previewResumeImport').mockResolvedValueOnce({
      fileName: 'alice.pdf',
      mimeType: 'application/pdf',
      characterCount: 42,
      extractedText: 'Alice\nSoftware Engineer',
      suggestedTitle: 'Alice Resume',
      draft: aliceGraph.headCommit.snapshot,
      unmappedLines: [],
      warnings: [],
    });
    const createSpy = vi.spyOn(resumeApi, 'createResume').mockResolvedValueOnce(aliceGraph);
    vi.spyOn(authApi, 'logout').mockResolvedValueOnce();

    const { unmount } = render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByText(/Building Your Personal Resume Engine/i)).toBeInTheDocument()
    );

    // Import PDF file during onboarding -> opens isolated ImportReviewModal WITHOUT persisting yet
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4'], 'alice.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await waitFor(() => expect(previewSpy).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByText(/Review Structured Import: alice.pdf/i)).toBeInTheDocument()
    );
    expect(createSpy).not.toHaveBeenCalled();

    // Explicit confirm persists via createResume with stable Idempotency-Key
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Save Resume/i }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getAllByText(/UNSAVED LOCAL DRAFT/i).length).toBeGreaterThan(0)
    );

    // Logout Alice -> explicit Sign Out confirmation dialog offers Keep vs Erase; choose Erase for shared device
    fireEvent.click(await screen.findByTitle(/Profile & Workspace Settings/i));
    fireEvent.click(await screen.findByText('Sign Out'));
    fireEvent.click(await screen.findByRole('button', { name: /Sign Out & Erase Drafts/i }));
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
    await waitFor(() =>
      expect(screen.getAllByText(/UNSAVED LOCAL DRAFT/i).length).toBeGreaterThan(0)
    );

    // Open CommitModal -> first attempt hits 409 STALE_HEAD
    fireEvent.click(screen.getByRole('button', { name: /Commit \*/i }));
    fireEvent.change(await screen.findByLabelText(/Commit Message/i), {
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
    fireEvent.change(await screen.findByLabelText(/Branch Slug/i), { target: { value: 'ai-ml' } });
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
    await waitFor(() =>
      expect(screen.getAllByText(/UNSAVED LOCAL DRAFT/i).length).toBeGreaterThan(0)
    );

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
    fireEvent.change(await screen.findByLabelText(/Branch Slug/i), {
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

  it('runs SemanticMergeModal conflict resolution, handles 409 AMBIGUOUS_MERGE_BASE & 409 STALE_HEAD, and renders 2-parent merge commit in VersionTreeModal', async () => {
    const aliceId = 'user-alice-p5-merge';
    const resumeId = 'res-p5-merge';
    const mainBranchId = 'branch-main-p5';
    const featBranchId = 'branch-feat-p5';

    const mainHeadId = 'commit-main-2222';
    const featHeadId = 'commit-feat-3333';
    const mergeCommitId = 'commit-merge-4444';

    const initialGraph = makeGraph(aliceId, resumeId, mainBranchId, 'Alice Merge', 'Main summary');
    initialGraph.branches = [
      { ...initialGraph.branches[0], headCommitId: mainHeadId },
      {
        id: featBranchId,
        resumeId,
        name: 'ml-role',
        displayName: 'ML Role',
        color: '#264634',
        description: 'ML tailored resume',
        headCommitId: featHeadId,
        isDefault: false,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T01:00:00.000Z',
      },
    ];
    initialGraph.activeBranch = initialGraph.branches[0];
    initialGraph.headCommit.id = mainHeadId;

    const mergedGraph: ApiResumeWithGraph = {
      ...initialGraph,
      branches: [
        { ...initialGraph.branches[0], headCommitId: mergeCommitId },
        initialGraph.branches[1],
      ],
      activeBranch: { ...initialGraph.branches[0], headCommitId: mergeCommitId },
      headCommit: {
        ...initialGraph.headCommit,
        id: mergeCommitId,
        parentCommitIds: [mainHeadId, featHeadId],
        message: "Merge branch 'ml-role' into 'main'",
        category: 'merge',
        snapshot: {
          ...initialGraph.headCommit.snapshot,
          summary: 'Custom combined summary',
        },
      },
    };

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: { id: aliceId, email: 'alice@resumeflow.dev', fullName: 'Alice' },
      csrfToken: 'csrf-alice',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([initialGraph.resume]);
    vi.spyOn(resumeApi, 'getResume')
      .mockResolvedValueOnce(initialGraph)
      .mockResolvedValueOnce(initialGraph)
      .mockResolvedValueOnce(mergedGraph);
    vi.spyOn(resumeApi, 'getHistory')
      .mockResolvedValueOnce({
        resume: initialGraph.resume,
        branches: initialGraph.branches,
        rootCommitId: 'commit-1111',
        commits: [
          {
            id: mainHeadId,
            resumeId,
            branchId: mainBranchId,
            parentCommitIds: ['commit-1111'],
            message: 'Main update',
            category: 'feat',
            schemaVersion: 2,
            entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
            createdAt: '2026-12-01T00:10:00.000Z',
          },
          {
            id: featHeadId,
            resumeId,
            branchId: featBranchId,
            parentCommitIds: ['commit-1111'],
            message: 'ML update',
            category: 'feat',
            schemaVersion: 2,
            entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
            createdAt: '2026-12-01T00:20:00.000Z',
          },
        ],
      })
      .mockResolvedValue({
        resume: mergedGraph.resume,
        branches: mergedGraph.branches,
        rootCommitId: 'commit-1111',
        commits: [
          {
            id: mergeCommitId,
            resumeId,
            branchId: mainBranchId,
            parentCommitIds: [mainHeadId, featHeadId],
            message: "Merge branch 'ml-role' into 'main'",
            category: 'merge',
            schemaVersion: 2,
            entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
            createdAt: '2026-12-01T02:00:00.000Z',
          },
          {
            id: mainHeadId,
            resumeId,
            branchId: mainBranchId,
            parentCommitIds: ['commit-1111'],
            message: 'Main update',
            category: 'feat',
            schemaVersion: 2,
            entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
            createdAt: '2026-12-01T00:10:00.000Z',
          },
        ],
      });

    const lcaCommitSummary = {
      id: 'commit-1111',
      resumeId,
      branchId: mainBranchId,
      parentCommitIds: [],
      message: 'Initial commit',
      category: 'initial' as const,
      schemaVersion: 2,
      entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    const previewSpy = vi
      .spyOn(resumeApi, 'previewMerge')
      .mockRejectedValueOnce(
        new ApiError(
          409,
          'AMBIGUOUS_MERGE_BASE',
          'Criss-cross DAG detected: 2 incomparable common ancestors.',
          { maximalCommonAncestors: ['commit-a111', 'commit-b222'] }
        )
      )
      .mockResolvedValueOnce({
        status: 'conflicts',
        isFastForwardEligible: false,
        lcaCommit: lcaCommitSummary,
        sourceBranch: initialGraph.branches[1],
        targetBranch: initialGraph.branches[0],
        sourceHeadCommitId: featHeadId,
        targetHeadCommitId: mainHeadId,
        autoMergedEntities: [],
        conflicts: [
          {
            id: 'scalar:summary',
            sectionKey: 'summary',
            entityId: 'summary',
            fieldPath: 'summary',
            title: 'Summary',
            type: 'summary_divergence',
            valueKind: 'required_string',
            description: 'Both branches modified Summary differently.',
            baseValue: 'Base summary',
            targetValue: 'Main summary',
            sourceValue: 'ML summary',
          },
        ],
      });

    const executeSpy = vi
      .spyOn(resumeApi, 'executeMerge')
      .mockRejectedValueOnce(
        new ApiError(409, 'STALE_HEAD', 'Branch heads moved concurrently.', {
          expectedTargetHeadCommitId: mainHeadId,
          actualTargetHeadCommitId: 'commit-main-new',
        })
      )
      .mockResolvedValueOnce({
        commit: mergedGraph.headCommit,
        branch: mergedGraph.activeBranch,
      });

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    // Open Merge Studio
    fireEvent.click(screen.getByRole('button', { name: /^Merge$/i }));

    // 1st preview hits 409 AMBIGUOUS_MERGE_BASE
    await waitFor(() =>
      expect(
        screen.getByText(/409 AMBIGUOUS_MERGE_BASE — Criss-Cross History Detected/i)
      ).toBeInTheDocument()
    );
    expect(screen.getByText(/commit-a/)).toBeInTheDocument();

    // Recompute preview -> loads conflict
    fireEvent.click(screen.getByRole('button', { name: /Recompute Preview/i }));
    await waitFor(() =>
      expect(screen.getByText(/Conflicting Changes Requiring Resolution \(1\)/i)).toBeInTheDocument()
    );

    // Resolve scalar conflict via Custom Resolution
    fireEvent.click(screen.getByRole('button', { name: /Custom Resolution/i }));
    const customInput = screen.getByDisplayValue('Main summary');
    fireEvent.change(customInput, { target: { value: 'Custom combined summary' } });

    // Submit -> 409 STALE_HEAD
    fireEvent.click(screen.getByRole('button', { name: /Commit 3-Way Merge/i }));
    await waitFor(() =>
      expect(
        screen.getByText(/409 STALE_HEAD — Branch Head Advanced During Merge/i)
      ).toBeInTheDocument()
    );

    // Prepare mock for reload preview
    previewSpy.mockResolvedValueOnce({
      status: 'conflicts',
      isFastForwardEligible: false,
      lcaCommit: lcaCommitSummary,
      sourceBranch: initialGraph.branches[1],
      targetBranch: initialGraph.branches[0],
      sourceHeadCommitId: featHeadId,
      targetHeadCommitId: mainHeadId,
      autoMergedEntities: [],
      conflicts: [
        {
          id: 'scalar:summary',
          sectionKey: 'summary',
          entityId: 'summary',
          fieldPath: 'summary',
          title: 'Summary',
          type: 'summary_divergence',
          valueKind: 'required_string',
          description: 'Both branches modified Summary differently.',
          baseValue: 'Base summary',
          targetValue: 'Main summary',
          sourceValue: 'ML summary',
        },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: /Reload Branch Heads & Recompute Preview/i }));
    await waitFor(() =>
      expect(screen.getByText(/Conflicting Changes Requiring Resolution \(1\)/i)).toBeInTheDocument()
    );

    // Submit again -> succeeds (custom input preserves user's typed text across reload!)
    fireEvent.click(screen.getByRole('button', { name: /Custom Resolution/i }));
    fireEvent.change(screen.getByLabelText(/Custom Value/i), {
      target: { value: 'Custom combined summary' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Commit 3-Way Merge/i }));

    await waitFor(() =>
      expect(executeSpy).toHaveBeenLastCalledWith(
        resumeId,
        expect.objectContaining({
          sourceBranchId: featBranchId,
          targetBranchId: mainBranchId,
          expectedSourceHeadCommitId: featHeadId,
          expectedTargetHeadCommitId: mainHeadId,
          resolutions: [
            {
              conflictId: 'scalar:summary',
              choice: 'custom',
              customValue: 'Custom combined summary',
            },
          ],
        })
      )
    );

    fireEvent.click(screen.getByRole('button', { name: /Summary/i }));
    await waitFor(() => expect(screen.getByDisplayValue('Custom combined summary')).toBeInTheDocument());

    // Open VersionTreeModal and verify 2-parent merge commit badge and parent labels render
    fireEvent.click(screen.getByTitle(/Open Version History Graph/i));
    await waitFor(() => expect(screen.getByText(/Resume Version Control Graph/i)).toBeInTheDocument());
    expect(screen.getByText('merge')).toBeInTheDocument();
    expect(screen.getAllByText(/Merge Parents:/i).length).toBeGreaterThan(0);
  });

  it('detects Outdated Draft Base (T_old != C_merge), reconciles via 3-way DraftRecoveryModal without clearing draft on failure, and clears only on 201', async () => {
    const aliceId = 'user-alice-p5-recovery';
    const resumeId = 'res-p5-recovery';
    const mainBranchId = 'branch-main-rec';
    const tOldId = 'commit-told-1111';
    const cMergeId = 'commit-merge-9999';
    const recoveredCommitId = 'commit-rec-5555';

    const cMergeGraph = makeGraph(aliceId, resumeId, mainBranchId, 'Alice Recovery', 'Merged target summary');
    cMergeGraph.branches[0].headCommitId = cMergeId;
    cMergeGraph.activeBranch.headCommitId = cMergeId;
    cMergeGraph.headCommit.id = cMergeId;
    cMergeGraph.headCommit.parentCommitIds = [tOldId, 'commit-feat-2222'];
    cMergeGraph.headCommit.category = 'merge';

    const recoveredGraph: ApiResumeWithGraph = {
      ...cMergeGraph,
      branches: [{ ...cMergeGraph.branches[0], headCommitId: recoveredCommitId }],
      activeBranch: { ...cMergeGraph.activeBranch, headCommitId: recoveredCommitId },
      headCommit: {
        ...cMergeGraph.headCommit,
        id: recoveredCommitId,
        parentCommitIds: [cMergeId],
        category: 'fix',
        snapshot: {
          ...cMergeGraph.headCommit.snapshot,
          summary: 'Reconciled summary keeping merged context + draft',
        },
      },
    };

    const tOldSnapshot = {
      ...cMergeGraph.headCommit.snapshot,
      summary: 'Old base T_old summary',
    };

    // Seed localStorage draft whose baseCommitId is T_old while PostgreSQL HEAD is now C_merge
    saveUnsavedDraft(
      aliceId,
      resumeId,
      mainBranchId,
      {
        ...MASTER_RESUME_DATA,
        summary: { text: 'My unsaved draft summary from T_old' },
      },
      {
        baseCommitId: tOldId,
        baseSnapshot: tOldSnapshot,
        preserveExistingBase: false,
      }
    );

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: { id: aliceId, email: 'alice@resumeflow.dev', fullName: 'Alice' },
      csrfToken: 'csrf-alice',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([cMergeGraph.resume]);
    vi.spyOn(resumeApi, 'getResume')
      .mockResolvedValueOnce(cMergeGraph)
      .mockResolvedValueOnce(recoveredGraph);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValue({
      resume: cMergeGraph.resume,
      branches: cMergeGraph.branches,
      rootCommitId: tOldId,
      commits: [],
    });

    vi.spyOn(resumeApi, 'previewDraftRecovery').mockResolvedValueOnce({
      status: 'conflicts',
      baseCommit: {
        id: tOldId,
        resumeId,
        branchId: mainBranchId,
        parentCommitIds: [],
        message: 'T_old base commit',
        category: 'initial',
        schemaVersion: 2,
        entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
        createdAt: '2026-12-01T00:00:00.000Z',
      },
      targetBranch: cMergeGraph.activeBranch,
      targetHeadCommitId: cMergeId,
      autoMergedEntities: [],
      conflicts: [
        {
          id: 'scalar:summary',
          sectionKey: 'summary',
          entityId: 'summary',
          fieldPath: 'summary',
          title: 'Summary',
          type: 'summary_divergence',
          valueKind: 'required_string',
          description: 'Draft summary conflicts with merged target summary.',
          baseValue: 'Old base T_old summary',
          targetValue: 'Merged target summary',
          sourceValue: 'My unsaved draft summary from T_old',
        },
      ],
    });

    const commitRecoverySpy = vi
      .spyOn(resumeApi, 'commitDraftRecovery')
      .mockRejectedValueOnce(new ApiError(500, 'SERVER_ERROR', 'Transient failure'))
      .mockResolvedValueOnce({
        commit: recoveredGraph.headCommit,
        branch: recoveredGraph.activeBranch,
      });

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    // Status bar MUST flag OUTDATED DRAFT BASE (not normal synced or normal commit)
    await waitFor(() =>
      expect(screen.getByText(/OUTDATED DRAFT BASE/i)).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: /Summary/i }));
    expect(screen.getByDisplayValue('My unsaved draft summary from T_old')).toBeInTheDocument();

    // Open 3-Way DraftRecoveryModal
    fireEvent.click(screen.getByRole('button', { name: /Reconcile & Commit \(3-Way\)/i }));
    await waitFor(() =>
      expect(screen.getByText(/Reconcile Outdated Draft onto main/i)).toBeInTheDocument()
    );

    // Choose Custom Edit for summary conflict
    fireEvent.click(await screen.findByRole('button', { name: /Custom Edit/i }));
    fireEvent.change(screen.getByDisplayValue('Merged target summary'), {
      target: { value: 'Reconciled summary keeping merged context + draft' },
    });

    // 1st submit fails -> draft MUST remain intact in localStorage!
    fireEvent.click(screen.getByRole('button', { name: /Commit Reconciled Draft/i }));
    await waitFor(() => expect(screen.getByText('Transient failure')).toBeInTheDocument());
    expect(
      window.localStorage.getItem(buildDraftStorageKey(aliceId, resumeId, mainBranchId))
    ).not.toBeNull();

    // 2nd submit succeeds -> clears draft and updates editor to reconciled HEAD
    fireEvent.click(screen.getByRole('button', { name: /Commit Reconciled Draft/i }));
    await waitFor(() => expect(commitRecoverySpy).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.getByDisplayValue('Reconciled summary keeping merged context + draft')
      ).toBeInTheDocument()
    );
    expect(
      window.localStorage.getItem(buildDraftStorageKey(aliceId, resumeId, mainBranchId))
    ).toBeNull();
  });

  it('never silently stamps latest HEAD as historical base on legacy Phase 4 CachedDraftRecord lacking baseCommitId/baseSnapshot', async () => {
    const aliceId = 'user-alice-legacy';
    const resumeId = 'res-legacy-draft';
    const mainBranchId = 'branch-main-legacy';
    const latestCommitId = 'commit-latest-8888';

    const latestGraph = makeGraph(aliceId, resumeId, mainBranchId, 'Legacy User', 'Server HEAD v8');
    latestGraph.branches[0].headCommitId = latestCommitId;
    latestGraph.activeBranch.headCommitId = latestCommitId;
    latestGraph.headCommit.id = latestCommitId;

    // Seed Phase 4 legacy localStorage record (NO baseCommitId, NO baseSnapshot)
    const key = buildDraftStorageKey(aliceId, resumeId, mainBranchId);
    window.localStorage.setItem(
      key,
      JSON.stringify({
        savedAt: '2026-12-01T10:00:00.000Z',
        resumeData: {
          ...MASTER_RESUME_DATA,
          summary: { text: 'Legacy Phase 4 draft text' },
        },
      })
    );

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: { id: aliceId, email: 'alice@legacy.dev', fullName: 'Alice Legacy' },
      csrfToken: 'csrf-legacy',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([latestGraph.resume]);
    vi.spyOn(resumeApi, 'getResume').mockResolvedValueOnce(latestGraph);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValue({
      resume: latestGraph.resume,
      branches: latestGraph.branches,
      rootCommitId: latestCommitId,
      commits: [],
    });

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByText(/UNSAVED LOCAL DRAFT \(UNKNOWN BASE/i)).toBeInTheDocument()
    );

    // Edit legacy draft further -> localStorage must STILL retain NO baseCommitId / baseSnapshot
    fireEvent.click(screen.getByRole('button', { name: /Summary/i }));
    fireEvent.change(screen.getByDisplayValue('Legacy Phase 4 draft text'), {
      target: { value: 'Edited legacy draft without fabricated base' },
    });

    await waitFor(() => {
      const stored = JSON.parse(window.localStorage.getItem(key) ?? '{}');
      expect(stored.resumeData?.summary?.text).toBe('Edited legacy draft without fabricated base');
      expect(stored.baseCommitId).toBeUndefined();
      expect(stored.baseSnapshot).toBeUndefined();
    });

    // Attempting normal Commit must refuse to silently overwrite remote HEAD
    fireEvent.click(screen.getByRole('button', { name: /Commit \*/i }));
    expect(
      screen.getByText(/Legacy local draft has no recorded base commit/i)
    ).toBeInTheDocument();
  });

  it('supports resolution-dependent modify_delete -> KEEP -> ordering_conflict in DraftRecoveryModal and requires explicit reconfirmation after 409 STALE_HEAD', async () => {
    const aliceId = 'user-alice-dep-rec';
    const resumeId = 'res-dep-rec';
    const mainBranchId = 'branch-main-dep';
    const tOldId = 'commit-told-1000';
    const cMergeId1 = 'commit-merge-2000';
    const cMergeId2 = 'commit-merge-3000';
    const cRecId = 'commit-rec-4000';

    const gMerge1 = makeGraph(aliceId, resumeId, mainBranchId, 'Dep Rec', 'Summary 1');
    gMerge1.branches[0].headCommitId = cMergeId1;
    gMerge1.activeBranch.headCommitId = cMergeId1;
    gMerge1.headCommit.id = cMergeId1;

    const gMerge2: ApiResumeWithGraph = {
      ...gMerge1,
      branches: [{ ...gMerge1.branches[0], headCommitId: cMergeId2 }],
      activeBranch: { ...gMerge1.activeBranch, headCommitId: cMergeId2 },
      headCommit: { ...gMerge1.headCommit, id: cMergeId2 },
    };
    const gRec: ApiResumeWithGraph = {
      ...gMerge2,
      branches: [{ ...gMerge2.branches[0], headCommitId: cRecId }],
      activeBranch: { ...gMerge2.activeBranch, headCommitId: cRecId },
      headCommit: { ...gMerge2.headCommit, id: cRecId, summary: 'Final' } as unknown as typeof gMerge2.headCommit,
    };

    const tOldSnap = { ...gMerge1.headCommit.snapshot, summary: 'Old base' };
    saveUnsavedDraft(
      aliceId,
      resumeId,
      mainBranchId,
      { ...MASTER_RESUME_DATA, summary: { text: 'Draft diff summary' } },
      { baseCommitId: tOldId, baseSnapshot: tOldSnap, preserveExistingBase: false }
    );

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: { id: aliceId, email: 'alice@dep.dev', fullName: 'Alice' },
      csrfToken: 'csrf-dep',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([gMerge1.resume]);
    vi.spyOn(resumeApi, 'getResume')
      .mockResolvedValueOnce(gMerge1)
      .mockResolvedValueOnce(gMerge2)
      .mockResolvedValueOnce(gRec);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValue({
      resume: gMerge1.resume,
      branches: gMerge1.branches,
      rootCommitId: tOldId,
      commits: [],
    });

    const baseCommitSummary = {
      id: tOldId,
      resumeId,
      branchId: mainBranchId,
      parentCommitIds: [],
      message: 'T_old',
      category: 'initial' as const,
      schemaVersion: 2,
      entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    const mdConflict = {
      id: 'md:experience:exp-2',
      sectionKey: 'experience',
      entityId: 'exp-2',
      fieldPath: 'experience',
      title: 'BetaCorp (Engineer)',
      type: 'modify_delete_conflict' as const,
      valueKind: 'entity_object' as const,
      description: 'Draft deleted BetaCorp while merged HEAD modified it.',
      baseValue: { id: 'exp-2', company: 'BetaCorp', position: 'Eng', isCurrent: false, highlights: [], technologies: [] },
      sourceValue: null,
      targetValue: { id: 'exp-2', company: 'BetaCorp', position: 'Senior Eng', isCurrent: false, highlights: [], technologies: [] },
    };
    const orderConflict = {
      id: 'order:experience',
      sectionKey: 'experience',
      entityId: 'experience',
      fieldPath: 'experience.order',
      title: 'Experience Ordering Conflict',
      type: 'ordering_conflict' as const,
      valueKind: 'ordered_id_array' as const,
      allowedIds: ['exp-1', 'exp-2', 'exp-draft-add'],
      description: 'Keeping BetaCorp leaves ambiguous ordering with draft addition.',
      baseValue: ['exp-1', 'exp-2'],
      sourceValue: ['exp-1', 'exp-draft-add', 'exp-2'],
      targetValue: ['exp-1', 'exp-2', 'exp-draft-add'],
    };

    const drPreviewSpy = vi
      .spyOn(resumeApi, 'previewDraftRecovery')
      .mockResolvedValueOnce({
        status: 'conflicts',
        baseCommit: baseCommitSummary,
        targetBranch: gMerge1.activeBranch,
        targetHeadCommitId: cMergeId1,
        autoMergedEntities: [],
        conflicts: [mdConflict],
      })
      .mockResolvedValueOnce({
        status: 'conflicts',
        baseCommit: baseCommitSummary,
        targetBranch: gMerge1.activeBranch,
        targetHeadCommitId: cMergeId1,
        autoMergedEntities: [],
        conflicts: [mdConflict, orderConflict],
      })
      .mockResolvedValueOnce({
        status: 'conflicts',
        baseCommit: baseCommitSummary,
        targetBranch: gMerge2.activeBranch,
        targetHeadCommitId: cMergeId2,
        autoMergedEntities: [],
        conflicts: [
          {
            ...mdConflict,
            description: 'Updated target BetaCorp (Lead Eng) on new HEAD!',
            targetValue: { id: 'exp-2', company: 'BetaCorp', position: 'Lead Eng', isCurrent: false, highlights: [], technologies: [] },
          },
        ],
      })
      .mockResolvedValueOnce({
        status: 'conflicts',
        baseCommit: baseCommitSummary,
        targetBranch: gMerge2.activeBranch,
        targetHeadCommitId: cMergeId2,
        autoMergedEntities: [],
        conflicts: [mdConflict, orderConflict],
      });

    const drCommitSpy = vi
      .spyOn(resumeApi, 'commitDraftRecovery')
      .mockRejectedValueOnce(new ApiError(409, 'STALE_HEAD', 'Target branch moved again.'))
      .mockResolvedValueOnce({
        commit: gRec.headCommit,
        branch: gRec.activeBranch,
      });

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/OUTDATED DRAFT BASE/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Reconcile & Commit \(3-Way\)/i }));
    await waitFor(() => expect(screen.getByText(/Draft vs Merged HEAD Conflicts \(1\)/i)).toBeInTheDocument());

    // Selecting target (KEEP) triggers partialRePreview -> surfaces order:experience!
    fireEvent.click(screen.getByRole('button', { name: /Keep Merged HEAD/i }));
    await waitFor(() => expect(drPreviewSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText(/Draft vs Merged HEAD Conflicts \(2\)/i)).toBeInTheDocument());
    expect(screen.getByText(/Experience Ordering Conflict/i)).toBeInTheDocument();

    // Commit button stays disabled until new ordering_conflict is ALSO resolved
    const submitBtn = screen.getByRole('button', { name: /Commit Reconciled Draft/i });
    expect(submitBtn).toBeDisabled();

    // Pick ordering choice -> submit -> hits 409 STALE_HEAD
    const draftChoiceButtons = screen.getAllByRole('button', { name: /Use My Preserved Draft/i });
    fireEvent.click(draftChoiceButtons[1]);
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => expect(screen.getByText(/Branch HEAD Moved During Recovery/i)).toBeInTheDocument());

    // Reload New HEAD -> clears prior choices, requiring explicit reconfirmation!
    fireEvent.click(screen.getByRole('button', { name: /Reload New HEAD & Recompute/i }));
    await waitFor(() => expect(screen.getByText(/Updated target BetaCorp \(Lead Eng\)/i)).toBeInTheDocument());
    expect(screen.getByText(/Action Required/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Commit Reconciled Draft/i })).toBeDisabled();

    // Reconfirm md:experience KEEP -> surfaces ordering -> resolve ordering -> commits cleanly!
    fireEvent.click(screen.getByRole('button', { name: /Keep Merged HEAD/i }));
    await waitFor(() => expect(screen.getByText(/Experience Ordering Conflict/i)).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole('button', { name: /Use My Preserved Draft/i })[1]);
    fireEvent.click(screen.getByRole('button', { name: /Commit Reconciled Draft/i }));

    await waitFor(() => expect(drCommitSpy).toHaveBeenCalledTimes(2));
  });

  it('runs authenticated JD Alignment, separates applicable vs gap suggestions, preserves draft base, and commits via CommitModal (ai-opt)', async () => {
    const aliceId = 'user-alice-jd';
    const resumeId = 'res-jd-1';
    const branchId = 'branch-jd-1';
    const c1Id = 'commit-jd-1111';
    const c2Id = 'commit-jd-2222';

    const g1 = makeGraph(aliceId, resumeId, branchId, 'Alice JD', 'Initial backend summary.');
    g1.branches[0].headCommitId = c1Id;
    g1.activeBranch.headCommitId = c1Id;
    g1.headCommit.id = c1Id;

    const g2: ApiResumeWithGraph = {
      ...g1,
      branches: [{ ...g1.branches[0], headCommitId: c2Id }],
      activeBranch: { ...g1.activeBranch, headCommitId: c2Id },
      headCommit: {
        ...g1.headCommit,
        id: c2Id,
        parentCommitIds: [c1Id],
        category: 'ai-opt',
        message: 'Tailor summary for Stripe',
        snapshot: {
          ...g1.headCommit.snapshot,
          summary: 'Backend systems engineer experienced in Go and PostgreSQL.',
        },
      },
    };

    const jdResult = {
      id: 'jd-analysis-1',
      resumeId,
      targetType: 'commit' as const,
      branchId,
      commitId: c1Id,
      draftBaseCommitId: null,
      evaluatedSnapshot: null,
      evaluatedSnapshotHash: 'abc123hash',
      evaluatedAt: '2026-12-07T00:00:00.000Z',
      algorithmVersion: 'jd-alignment-v1',
      providerName: 'deterministic',
      modelId: 'deterministic-fallback-v1',
      fallbackReason: 'api_key_missing' as const,
      company: 'Stripe',
      jobTitle: 'Staff Infrastructure Engineer',
      rawText: 'Required: Go, PostgreSQL\nPreferred: Rust',
      alignmentScore: 67,
      requirements: [],
      scoreBreakdown: {
        algorithmVersion: 'jd-alignment-v1',
        disclaimer: 'Heuristic JD requirement alignment score, not a commercial ATS score.',
        insufficientRequirements: false,
        requiredWeight: 2 as const,
        preferredWeight: 1 as const,
        requiredTotal: 1,
        requiredMatched: 1,
        requiredPartial: 0,
        preferredTotal: 1,
        preferredMatched: 0,
        preferredPartial: 0,
        demonstratedCount: 1,
        mentionedOnlyCount: 0,
        weightedNumerator: 2,
        weightedDenominator: 3,
        overallScore: 67,
      },
      matchingBreakdown: [
        {
          requirementId: 'req-1',
          text: 'Go and PostgreSQL',
          priority: 'required' as const,
          kind: 'positive' as const,
          operator: 'AND' as const,
          category: 'technical_skill' as const,
          weight: 2,
          status: 'matched' as const,
          strength: 'demonstrated' as const,
          credit: 1,
          matchedTerms: ['Go', 'PostgreSQL'],
          missingTerms: [],
          evidenceSources: ['Summary'],
        },
      ],
      suggestions: [
        {
          id: 'sugg-applicable-1',
          applicability: 'applicable' as const,
          kind: 'rephrase' as const,
          sectionKey: 'summary' as const,
          entityId: 'summary',
          fieldPath: 'summary.text',
          expectedOriginalValue: 'Initial backend summary.',
          proposedValue: 'Backend systems engineer experienced in Go and PostgreSQL.',
          supportingEvidence: [
            { sectionKey: 'summary' as const, entityId: 'summary', quote: 'Initial backend summary.' },
          ],
          rationale: 'Highlights verified Go and PostgreSQL systems work.',
          addressedRequirements: ['Go', 'PostgreSQL'],
          groundingStatus: 'verified_quote' as const,
        },
        {
          id: 'sugg-overlap-2',
          applicability: 'applicable' as const,
          kind: 'emphasis' as const,
          sectionKey: 'summary' as const,
          entityId: 'summary',
          fieldPath: 'summary.text',
          expectedOriginalValue: 'Initial backend summary.',
          proposedValue: 'Conflicting second summary option.',
          supportingEvidence: [
            { sectionKey: 'summary' as const, entityId: 'summary', quote: 'Initial backend summary.' },
          ],
          rationale: 'Alternative wording on same summary field.',
          addressedRequirements: ['Go'],
          groundingStatus: 'verified_quote' as const,
        },
        {
          id: 'sugg-gap-3',
          applicability: 'informational_gap' as const,
          kind: 'missing_skill' as const,
          sectionKey: null,
          entityId: null,
          fieldPath: null,
          expectedOriginalValue: null,
          proposedValue: null,
          supportingEvidence: [],
          rationale: 'Rust was not found in snapshot.',
          addressedRequirements: ['Rust'],
          groundingStatus: 'informational_only' as const,
        },
      ],
      createdAt: '2026-12-07T00:00:00.000Z',
    };

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: { id: aliceId, email: 'alice@jd.dev', fullName: 'Alice JD' },
      csrfToken: 'csrf-jd',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([g1.resume]);
    vi.spyOn(resumeApi, 'getResume').mockResolvedValueOnce(g1).mockResolvedValueOnce(g2);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValue({
      resume: g1.resume,
      branches: g1.branches,
      rootCommitId: c1Id,
      commits: [],
    });
    vi.spyOn(resumeApi, 'listJdAnalyses').mockResolvedValue([]);
    vi.spyOn(resumeApi, 'createJdAnalysis').mockResolvedValueOnce(jdResult);
    const commitSpy = vi.spyOn(resumeApi, 'createCommit').mockResolvedValueOnce({
      commit: g2.headCommit,
      branch: g2.activeBranch,
    });

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    fireEvent.click(screen.getByTitle(/AI Job Description Alignment/i));
    await waitFor(() =>
      expect(screen.getByText(/JD Alignment & Grounded Suggestion Studio/i)).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole('button', { name: /Analyze JD Alignment/i }));
    await waitFor(() => expect(screen.getByText('67%')).toBeInTheDocument());
    expect(screen.getByText(/Fallback: api_key_missing/i)).toBeInTheDocument();
    expect(screen.getByText(/Heuristic JD requirement alignment score/i)).toBeInTheDocument();
    expect(screen.getByText(/Rust was not found in snapshot/i)).toBeInTheDocument();

    // Apply 1st summary suggestion -> 2nd overlapping summary suggestion becomes Stale!
    const applyBtns = screen.getAllByRole('button', { name: /Apply to Working Draft/i });
    fireEvent.click(applyBtns[0]);

    await waitFor(() => expect(screen.getAllByText(/Staged in Draft/i).length).toBeGreaterThan(0));
    expect(screen.getByText(/Stale — Target Edited/i)).toBeInTheDocument();

    // Preserves draft baseCommitId = c1Id in localStorage
    await waitFor(() => {
      const stored = JSON.parse(
        window.localStorage.getItem(buildDraftStorageKey(aliceId, resumeId, branchId)) ?? '{}'
      );
      expect(stored.baseCommitId).toBe(c1Id);
    });

    // Proceed to explicit CommitModal pre-set to `ai-opt`
    fireEvent.click(screen.getByRole('button', { name: /Commit Tailored Draft \(ai-opt\)/i }));
    await waitFor(() => expect(screen.getByLabelText(/Commit Message/i)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/Commit Message/i), {
      target: { value: 'Tailor summary for Stripe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Snapshot & Commit/i }));

    await waitFor(() =>
      expect(commitSpy).toHaveBeenCalledWith(
        resumeId,
        branchId,
        expect.objectContaining({
          category: 'ai-opt',
          expectedHeadCommitId: c1Id,
        })
      )
    );
  });

  it('prevents delayed JD analysis response from Resume A from modifying or appearing inside Resume B workspace after switching', async () => {
    const aliceId = 'user-alice-async';
    const gA = makeGraph(aliceId, 'res-async-a', 'br-a', 'Resume Alpha', 'Alpha Summary');
    const gB = makeGraph(aliceId, 'res-async-b', 'br-b', 'Resume Beta', 'Beta Summary');

    let resolveDelayedA!: (val: any) => void;
    const delayedPromiseA = new Promise((resolve) => {
      resolveDelayedA = resolve;
    });

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: { id: aliceId, email: 'alice@async.dev', fullName: 'Alice Async' },
      csrfToken: 'csrf-async',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([gA.resume, gB.resume]);
    vi.spyOn(resumeApi, 'getResume').mockResolvedValueOnce(gA).mockResolvedValueOnce(gB);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValue({
      resume: gA.resume,
      branches: gA.branches,
      rootCommitId: 'commit-1111',
      commits: [],
    });
    vi.spyOn(resumeApi, 'listJdAnalyses').mockResolvedValue([]);
    vi.spyOn(resumeApi, 'createJdAnalysis').mockReturnValueOnce(delayedPromiseA as any);

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/SYNCED WITH POSTGRESQL/i)).toBeInTheDocument());

    // Open JD modal on Resume A and launch analysis (remains in flight)
    fireEvent.click(screen.getByTitle(/AI Job Description Alignment/i));
    fireEvent.click(screen.getByRole('button', { name: /Analyze JD Alignment/i }));
    await waitFor(() => expect(screen.getByText(/Computing JD Alignment/i)).toBeInTheDocument());

    // Close modal & switch workspace to Resume B while Resume A request is still in flight
    fireEvent.click(screen.getByLabelText(/Close JD Alignment Studio/i));
    fireEvent.click(screen.getByTitle(/Switch active PostgreSQL resume/i));
    fireEvent.click(screen.getByText('Resume Beta'));
    await waitFor(() => expect(screen.getAllByText('Resume Beta').length).toBeGreaterThan(0));

    // Reopen JD modal on Resume B
    fireEvent.click(screen.getByTitle(/AI Job Description Alignment/i));

    // Delayed response for Resume A resolves NOW
    resolveDelayedA({
      id: 'jd-delayed-a',
      resumeId: 'res-async-a',
      targetType: 'commit',
      branchId: 'br-a',
      commitId: 'commit-1111',
      draftBaseCommitId: null,
      evaluatedSnapshot: null,
      evaluatedSnapshotHash: 'hash-a',
      evaluatedAt: '2026-12-07T00:00:00.000Z',
      algorithmVersion: 'jd-alignment-v1',
      providerName: 'deterministic',
      modelId: 'deterministic-fallback-v1',
      fallbackReason: 'api_key_missing',
      company: 'StaleDelayedCompanyFromA',
      jobTitle: 'StaleRoleFromA',
      rawText: 'Required: Go',
      alignmentScore: 99,
      requirements: [],
      scoreBreakdown: {
        algorithmVersion: 'jd-alignment-v1',
        disclaimer: 'Heuristic score',
        insufficientRequirements: false,
        requiredWeight: 2,
        preferredWeight: 1,
        requiredTotal: 1,
        requiredMatched: 1,
        requiredPartial: 0,
        preferredTotal: 0,
        preferredMatched: 0,
        preferredPartial: 0,
        demonstratedCount: 1,
        mentionedOnlyCount: 0,
        weightedNumerator: 2,
        weightedDenominator: 2,
        overallScore: 99,
      },
      matchingBreakdown: [],
      suggestions: [],
      createdAt: '2026-12-07T00:00:00.000Z',
    });

    // Give microtask queue a tick and assert Resume A's delayed payload NEVER appears inside Resume B's modal!
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/StaleDelayedCompanyFromA/i)).toBeNull();
    expect(screen.queryByText('99%')).toBeNull();
  });

  it('Phase 7: preserves workspace & unsaved drafts on import cancel, preserves raw text on AI failure, and toggles Draft vs Immutable Commit in Preview without mutating draft', async () => {
    const userId = 'u-p7-1';
    const commit1Graph = makeGraph(
      userId,
      'res-p7',
      'br-p7',
      'Systems Engineer',
      'Original committed summary.'
    );
    const historicalCommit: ApiCommitEntity = {
      ...commit1Graph.headCommit,
      id: 'commit-p7-old',
      message: 'Earlier baseline commit',
      snapshot: {
        ...commit1Graph.headCommit.snapshot,
        summary: 'Historical baseline summary only.',
      },
    };

    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: userId, email: 'p7@example.com', fullName: 'Ada User' },
      csrfToken: 'csrf-p7',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValueOnce([commit1Graph.resume]);
    vi.spyOn(resumeApi, 'getResume').mockResolvedValueOnce(commit1Graph);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValueOnce({
      resume: commit1Graph.resume,
      branches: commit1Graph.branches,
      rootCommitId: historicalCommit.id,
      commits: [
        {
          id: commit1Graph.headCommit.id,
          resumeId: 'res-p7',
          branchId: 'br-p7',
          parentCommitIds: [historicalCommit.id],
          message: commit1Graph.headCommit.message,
          category: 'feat',
          schemaVersion: 2,
          entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
          createdAt: commit1Graph.headCommit.createdAt,
        },
        {
          id: historicalCommit.id,
          resumeId: 'res-p7',
          branchId: 'br-p7',
          parentCommitIds: [],
          message: historicalCommit.message,
          category: 'initial',
          schemaVersion: 2,
          entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
          createdAt: historicalCommit.createdAt,
        },
      ],
    });
    const getCommitSpy = vi.spyOn(resumeApi, 'getCommit').mockResolvedValueOnce(historicalCommit);

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/PostgreSQL Record:/i)).toBeInTheDocument());

    // Make an unsaved local edit to summary
    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    const summaryBox = document.getElementById('resume-summary-textarea') as HTMLTextAreaElement;
    fireEvent.change(summaryBox, { target: { value: 'Unsaved local draft edit MUST survive!' } });
    await waitFor(() =>
      expect(screen.getAllByText(/UNSAVED LOCAL DRAFT/i).length).toBeGreaterThan(0)
    );

    // Trigger import where extraction succeeds but AI provider is unconfigured -> shows raw text + retry/manual fallback
    vi.spyOn(resumeApi, 'previewResumeImport').mockRejectedValueOnce(
      new ApiError(503, 'AI_PROVIDER_UNCONFIGURED', 'Anthropic API key is not configured.', {
        extractionSucceeded: true,
        extractedText: 'Preserved raw resume text for manual review',
        pageCount: 1,
      })
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4'], 'new-cv.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() =>
      expect(screen.getByText(/Text Extracted, AI Structuring Failed/i)).toBeInTheDocument()
    );
    expect(screen.getByText(/Preserved raw resume text for manual review/i)).toBeInTheDocument();

    // Cancel import -> active resume and unsaved draft remain untouched!
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() =>
      expect(screen.queryByText(/Text Extracted, AI Structuring Failed/i)).toBeNull()
    );
    expect(
      (document.getElementById('resume-summary-textarea') as HTMLTextAreaElement).value
    ).toBe('Unsaved local draft edit MUST survive!');

    // Open Preview -> shows Working Draft initially, then switch to Immutable Commit and load historical commit without mutating draft
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/i }));
    expect(screen.getByText(/Unsaved local draft edit MUST survive!/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Immutable Commit/i }));
    expect(screen.getByText(/Original committed summary\./i)).toBeInTheDocument();

    const commitSelect = screen.getByLabelText(/Select immutable commit snapshot to preview/i);
    fireEvent.change(commitSelect, { target: { value: historicalCommit.id } });
    await waitFor(() => expect(getCommitSpy).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByText(/Historical baseline summary only\./i)).toBeInTheDocument()
    );

    // Return to Editor -> working draft is STILL completely intact!
    fireEvent.click(screen.getByRole('button', { name: /^Editor$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    expect(
      (document.getElementById('resume-summary-textarea') as HTMLTextAreaElement).value
    ).toBe('Unsaved local draft edit MUST survive!');
  });

  it('Phase 8: mounts ApplicationTracker, keeps Analytics placeholder untouched, inspects submitted commit without mutating draft, and isolates resume switching', async () => {
    const resumeA = makeGraph(
      'app-user-1',
      '11111111-1111-4111-8111-111111111111',
      'br-a',
      'Resume A',
      'ORIGINAL SUBMITTED C1 SUMMARY ONLY'
    );
    const c1Commit: ApiCommitEntity = {
      ...resumeA.headCommit,
      id: 'aaaa1111-1111-4111-8111-111111111111',
      message: 'Historical C1 Snapshot',
      snapshot: {
        ...resumeA.headCommit.snapshot,
        summary: 'ORIGINAL SUBMITTED C1 SUMMARY ONLY',
      },
    };
    const c2HeadCommit: ApiCommitEntity = {
      ...resumeA.headCommit,
      id: 'aaaa2222-2222-4111-8111-111111111111',
      parentCommitIds: [c1Commit.id],
      message: 'Newer C2 Head',
      snapshot: {
        ...resumeA.headCommit.snapshot,
        summary: 'NEWER HEAD C2 SUMMARY',
      },
    };
    resumeA.headCommit = c2HeadCommit;
    resumeA.activeBranch.headCommitId = c2HeadCommit.id;
    resumeA.branches[0].headCommitId = c2HeadCommit.id;

    const resumeB = makeGraph(
      'app-user-1',
      '22222222-2222-4222-8222-222222222222',
      'br-b',
      'Resume B',
      'Resume B Summary'
    );

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: {
        id: 'app-user-1',
        email: 'tracker@example.com',
        fullName: 'Ada Tracker',
        createdAt: '2026-03-01T00:00:00Z',
      },
      csrfToken: 'csrf-tracker',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([resumeA.resume, resumeB.resume]);
    vi.spyOn(resumeApi, 'getResume').mockImplementation(async (id) =>
      id === resumeB.resume.id ? resumeB : resumeA
    );
    vi.spyOn(resumeApi, 'getHistory').mockImplementation(async (id) => ({
      resume: id === resumeB.resume.id ? resumeB.resume : resumeA.resume,
      branches: id === resumeB.resume.id ? resumeB.branches : resumeA.branches,
      commits:
        id === resumeB.resume.id
          ? [
              {
                id: resumeB.headCommit.id,
                resumeId: resumeB.resume.id,
                branchId: resumeB.activeBranch.id,
                parentCommitIds: [],
                message: resumeB.headCommit.message,
                category: 'initial',
                schemaVersion: 2,
                entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
                createdAt: resumeB.headCommit.createdAt,
              },
            ]
          : [
              {
                id: c1Commit.id,
                resumeId: resumeA.resume.id,
                branchId: resumeA.activeBranch.id,
                parentCommitIds: [],
                message: c1Commit.message,
                category: 'initial',
                schemaVersion: 2,
                entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
                createdAt: c1Commit.createdAt,
              },
              {
                id: c2HeadCommit.id,
                resumeId: resumeA.resume.id,
                branchId: resumeA.activeBranch.id,
                parentCommitIds: [c1Commit.id],
                message: c2HeadCommit.message,
                category: 'feat',
                schemaVersion: 2,
                entityCounts: { experience: 0, projects: 0, skills: 0, education: 0 },
                createdAt: c2HeadCommit.createdAt,
              },
            ],
      rootCommitId: id === resumeB.resume.id ? resumeB.headCommit.id : c1Commit.id,
    }));

    const submittedAppForA = {
      id: 'app-a-1',
      resumeId: resumeA.resume.id,
      company: 'Stripe',
      jobTitle: 'Staff Engineer',
      location: 'Remote',
      salaryRange: null,
      jobUrl: null,
      notes: '',
      status: 'applied' as const,
      branchId: resumeA.activeBranch.id,
      submittedBranchName: 'main',
      branchDisplayName: 'Main',
      isBranchDetached: false,
      commitId: c1Commit.id,
      commitMessage: c1Commit.message,
      commitCategory: 'initial',
      commitCreatedAt: c1Commit.createdAt,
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
    };

    vi.spyOn(resumeApi, 'listApplications').mockImplementation(async (id) =>
      id === resumeA.resume.id ? [submittedAppForA] : []
    );
    vi.spyOn(resumeApi, 'getCommit').mockResolvedValue(c1Commit);

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByText(/PostgreSQL Record:/i)).toBeInTheDocument());

    // Make an uncommitted local draft edit BEFORE inspecting submitted resume
    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    const summaryInput = document.getElementById('resume-summary-textarea') as HTMLTextAreaElement;
    fireEvent.change(summaryInput, { target: { value: 'UNSAVED WORKSPACE DRAFT MUST SURVIVE' } });

    // Switch to Applications tab -> renders live ApplicationTracker with Stripe app
    fireEvent.click(screen.getByRole('button', { name: /Applications/i }));
    await waitFor(() => expect(screen.getByText(/Application Pipeline Ledger/i)).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('Stripe')).toBeInTheDocument());

    // Inspect Submitted Resume -> renders exact historical C1 snapshot inside SubmittedResumeModal
    fireEvent.click(screen.getByRole('button', { name: /Inspect Submitted Resume/i }));
    await waitFor(() =>
      expect(screen.getByText(/Submitted Resume Inspection — Stripe/i)).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(screen.getByText(/ORIGINAL SUBMITTED C1 SUMMARY ONLY/i)).toBeInTheDocument()
    );
    expect(screen.queryByText(/UNSAVED WORKSPACE DRAFT MUST SURVIVE/i)).toBeNull();

    // Close inspection modal and return to Editor -> uncommitted draft is STILL intact
    fireEvent.click(screen.getByRole('button', { name: /Close Inspection/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Editor$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    expect(
      (document.getElementById('resume-summary-textarea') as HTMLTextAreaElement).value
    ).toBe('UNSAVED WORKSPACE DRAFT MUST SURVIVE');

    // Verify Analytics tab mounts live Phase 9 empirical AnalyticsDashboard cleanly
    vi.spyOn(resumeApi, 'getAnalytics').mockResolvedValue({
      resumeId: resumeA.resume.id,
      resumeTitle: 'Resume A',
      computedAt: '2026-12-08T12:00:00.000Z',
      reportCompleteness: {
        isComplete: true,
        totalCommits: 2,
        totalApplications: 1,
        totalJdAnalyses: 0,
        notes: [],
      },
      funnel: {
        sampleSizeStatus: 'small_sample',
        smallSampleThreshold: 5,
        submittedTotalCount: 1,
        unsubmittedSummary: {
          totalUnsubmittedCount: 0,
          savedCount: 0,
          withdrawnBeforeApplyCount: 0,
        },
        progressionMetrics: {
          anyProgressBeyondAppliedCount: 0,
          anyProgressRatePercent: 0,
          interviewReachedCount: 0,
          interviewRatePercent: 0,
          offerReachedCount: 0,
          offerRatePercent: 0,
          acceptedCount: 0,
          acceptedRatePercent: 0,
          rejectedCount: 0,
          withdrawnAfterSubmitCount: 0,
          activeInPipelineCount: 1,
          reopenedApplicationsCount: 0,
        },
        stageProgression: [],
        correctedTransitionsExcludedCount: 0,
        disclaimer: 'Based on currently retained records.',
      },
      branchOutcomes: {
        totalSubmittedApplications: 1,
        buckets: [],
        attributionNotes: [],
        disclaimer: 'Descriptive.',
      },
      evolution: {
        totalCommits: 2,
        countsByCategory: {
          initial: 1,
          feat: 1,
          fix: 0,
          refactor: 0,
          aiOpt: 0,
          merge: 0,
          restore: 0,
        },
        aiOptimizationShareOfNonInitialPercent: 0,
        analyzedEditingCommitsCount: 1,
        excludedCommitCounts: {
          initial: 1,
          merge: 0,
          restore: 0,
          missingParent: 0,
        },
        sectionModificationFrequencyStatus: 'complete',
        sectionModificationFrequency: [],
        commitActivityByDate: [],
        branches: [],
        evolutionNotes: [],
      },
      skillCoverageAndAlignment: {
        documentedSkillCoverage: {
          initialCommitId: null,
          defaultBranchId: null,
          defaultBranchName: 'main',
          defaultBranchHeadCommitId: null,
          initialUniqueSkillsCount: 0,
          defaultHeadUniqueSkillsCount: 0,
          unionAcrossBranchHeadsCount: 0,
          addedInDefaultHead: [],
          removedFromDefaultHead: [],
          defaultHeadSkills: [],
          branchHeadCoverage: [],
          defaultBranchAncestryTimeline: [],
          coverageNote: 'Documented skill coverage only.',
        },
        jdAlignmentSummary: {
          totalAnalysisRuns: 0,
          commitTargetRunsCount: 0,
          draftTargetRunsCount: 0,
          scoredRunsCount: 0,
          insufficientRequirementsRunsCount: 0,
          byAlgorithmVersion: [],
          analysesTimeline: [],
          methodologyNote: 'Runs only.',
        },
        applicationJdAttribution: {
          availableAtSubmission: {
            totalApplications: 0,
            preSubmissionCount: 0,
            atSubmissionCount: 0,
            scoredCount: 0,
            insufficientRequirementsCount: 0,
            deletedAnalysisRecordCount: 0,
            byAlgorithmVersion: [],
          },
          retrospectivePostSubmission: {
            totalApplications: 0,
            scoredCount: 0,
            insufficientRequirementsCount: 0,
            deletedAnalysisRecordCount: 0,
            byAlgorithmVersion: [],
          },
          unlinkedSubmittedCount: 1,
        },
        requirementCoverage: {
          eligibleAnalysisRunsDenominator: 0,
          negativeRequirementsExcludedCount: 0,
          totalPositiveRequirementsEvaluated: 0,
          required: { total: 0, matched: 0, partial: 0, missing: 0 },
          preferred: { total: 0, matched: 0, partial: 0, missing: 0 },
          topRecurringMissingTerms: [],
          note: 'Once per run.',
        },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: /Analytics/i }));
    await waitFor(() =>
      expect(screen.getByText(/Resume & Application Analytics — Resume A/i)).toBeInTheDocument()
    );

    // Switch back to Applications and then switch to Resume B -> Stripe from Resume A must vanish
    fireEvent.click(screen.getByRole('button', { name: /Applications/i }));
    await waitFor(() => expect(screen.getByText('Stripe')).toBeInTheDocument());
    fireEvent.click(screen.getByTitle(/Switch active PostgreSQL resume/i));
    fireEvent.click(screen.getByText('Resume B'));
    await waitFor(() => expect(screen.queryByText('Stripe')).toBeNull());
  });

  it('Phase 9: blocks delayed getAnalytics response from Resume A from overwriting Resume B workspace and preserves working draft', async () => {
    const resA = makeGraph('u-p9', 'res-p9-a', 'br-p9-a', 'Track Alpha', 'Draft Summary A');
    const resB = makeGraph('u-p9', 'res-p9-b', 'br-p9-b', 'Track Beta', 'Draft Summary B');

    vi.spyOn(authApi, 'me').mockResolvedValue({
      user: {
        id: 'u-p9',
        email: 'p9race@example.com',
        fullName: 'Race Checker',
        createdAt: '2026-12-01T00:00:00Z',
      },
      csrfToken: 'csrf-p9',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValue([resA.resume, resB.resume]);
    vi.spyOn(resumeApi, 'getResume').mockImplementation(async (id) =>
      id === resB.resume.id ? resB : resA
    );
    vi.spyOn(resumeApi, 'getHistory').mockImplementation(async (id) => ({
      resume: id === resB.resume.id ? resB.resume : resA.resume,
      branches: id === resB.resume.id ? resB.branches : resA.branches,
      commits: [],
      rootCommitId: id === resB.resume.id ? resB.headCommit.id : resA.headCommit.id,
    }));

    let resolveDelayedA!: (val: any) => void;
    const delayedPromiseA = new Promise((resolve) => {
      resolveDelayedA = resolve;
    });

    const analyticsReportB = {
      resumeId: resB.resume.id,
      resumeTitle: 'Track Beta',
      computedAt: '2026-12-08T12:00:00.000Z',
      reportCompleteness: {
        isComplete: true,
        totalCommits: 1,
        totalApplications: 0,
        totalJdAnalyses: 0,
        notes: [],
      },
      funnel: {
        sampleSizeStatus: 'empty' as const,
        smallSampleThreshold: 5,
        submittedTotalCount: 0,
        unsubmittedSummary: {
          totalUnsubmittedCount: 0,
          savedCount: 0,
          withdrawnBeforeApplyCount: 0,
        },
        progressionMetrics: {
          anyProgressBeyondAppliedCount: 0,
          anyProgressRatePercent: null,
          interviewReachedCount: 0,
          interviewRatePercent: null,
          offerReachedCount: 0,
          offerRatePercent: null,
          acceptedCount: 0,
          acceptedRatePercent: null,
          rejectedCount: 0,
          withdrawnAfterSubmitCount: 0,
          activeInPipelineCount: 0,
          reopenedApplicationsCount: 0,
        },
        stageProgression: [],
        correctedTransitionsExcludedCount: 0,
        disclaimer: 'Based on currently retained records.',
      },
      branchOutcomes: {
        totalSubmittedApplications: 0,
        buckets: [],
        attributionNotes: [],
        disclaimer: 'Descriptive.',
      },
      evolution: {
        totalCommits: 1,
        countsByCategory: {
          initial: 1,
          feat: 0,
          fix: 0,
          refactor: 0,
          aiOpt: 0,
          merge: 0,
          restore: 0,
        },
        aiOptimizationShareOfNonInitialPercent: null,
        analyzedEditingCommitsCount: 0,
        excludedCommitCounts: {
          initial: 1,
          merge: 0,
          restore: 0,
          missingParent: 0,
        },
        sectionModificationFrequencyStatus: 'no_editing_commits' as const,
        sectionModificationFrequency: [],
        commitActivityByDate: [],
        branches: [],
        evolutionNotes: [],
      },
      skillCoverageAndAlignment: {
        documentedSkillCoverage: {
          initialCommitId: null,
          defaultBranchId: null,
          defaultBranchName: 'main',
          defaultBranchHeadCommitId: null,
          initialUniqueSkillsCount: 0,
          defaultHeadUniqueSkillsCount: 0,
          unionAcrossBranchHeadsCount: 0,
          addedInDefaultHead: [],
          removedFromDefaultHead: [],
          defaultHeadSkills: [],
          branchHeadCoverage: [],
          defaultBranchAncestryTimeline: [],
          coverageNote: '',
        },
        jdAlignmentSummary: {
          totalAnalysisRuns: 0,
          commitTargetRunsCount: 0,
          draftTargetRunsCount: 0,
          scoredRunsCount: 0,
          insufficientRequirementsRunsCount: 0,
          byAlgorithmVersion: [],
          analysesTimeline: [],
          methodologyNote: '',
        },
        applicationJdAttribution: {
          availableAtSubmission: {
            totalApplications: 0,
            preSubmissionCount: 0,
            atSubmissionCount: 0,
            scoredCount: 0,
            insufficientRequirementsCount: 0,
            deletedAnalysisRecordCount: 0,
            byAlgorithmVersion: [],
          },
          retrospectivePostSubmission: {
            totalApplications: 0,
            scoredCount: 0,
            insufficientRequirementsCount: 0,
            deletedAnalysisRecordCount: 0,
            byAlgorithmVersion: [],
          },
          unlinkedSubmittedCount: 0,
        },
        requirementCoverage: {
          eligibleAnalysisRunsDenominator: 0,
          negativeRequirementsExcludedCount: 0,
          totalPositiveRequirementsEvaluated: 0,
          required: { total: 0, matched: 0, partial: 0, missing: 0 },
          preferred: { total: 0, matched: 0, partial: 0, missing: 0 },
          topRecurringMissingTerms: [],
          note: '',
        },
      },
    };

    vi.spyOn(resumeApi, 'getAnalytics').mockImplementation(async (id) => {
      if (id === resA.resume.id) {
        return delayedPromiseA as Promise<any>;
      }
      return analyticsReportB;
    });

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );
    await waitFor(() => expect(screen.getByText(/PostgreSQL Record:/i)).toBeInTheDocument());

    // Add unsaved draft edit on Resume A
    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    fireEvent.change(document.getElementById('resume-summary-textarea')!, {
      target: { value: 'KEEP UNSAVED DRAFT ACROSS ANALYTICS' },
    });

    // Click Analytics on Resume A (request stays in flight)
    fireEvent.click(screen.getByRole('button', { name: /Analytics/i }));
    expect(
      await screen.findByText(/Computing empirical ledger from PostgreSQL snapshot/i)
    ).toBeInTheDocument();

    // Switch to Resume B while Resume A analytics are still loading
    fireEvent.click(screen.getByTitle(/Switch active PostgreSQL resume/i));
    fireEvent.click(screen.getByText('Track Beta'));
    await waitFor(() => expect(screen.getAllByText('Track Beta').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: /Analytics/i }));
    await waitFor(() =>
      expect(screen.getByText(/Resume & Application Analytics — Track Beta/i)).toBeInTheDocument()
    );

    // Resolve delayed response for Resume A with a distinct sentinel title
    resolveDelayedA({ ...analyticsReportB, resumeId: resA.resume.id, resumeTitle: 'STALE LEAKED RESUME A' });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/STALE LEAKED RESUME A/i)).toBeNull();

    // Switch back to Resume A Editor -> unsaved local draft survived cleanly
    fireEvent.click(screen.getByTitle(/Switch active PostgreSQL resume/i));
    fireEvent.click(screen.getByText('Track Alpha'));
    await waitFor(() =>
      expect(screen.getByText(/UNSAVED LOCAL DRAFT/i)).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    await waitFor(() =>
      expect(
        (document.getElementById('resume-summary-textarea') as HTMLTextAreaElement).value
      ).toBe('KEEP UNSAVED DRAFT ACROSS ANALYTICS')
    );
  });

  it('Phase 10: preserves local drafts across Sign Out & Keep Drafts and warns cleanly when localStorage quota fails', async () => {
    const aliceId = 'user-alice-p10';
    const graphA = makeGraph(aliceId, 'res-p10', 'br-p10', 'Draft Safe Resume', 'Initial summary');

    vi.spyOn(authApi, 'me').mockResolvedValueOnce({
      user: { id: aliceId, email: 'alice@example.com', fullName: 'Alice' },
      csrfToken: 'csrf-p10',
      expiresAt: '2026-12-31T00:00:00.000Z',
    });
    vi.spyOn(resumeApi, 'listResumes').mockResolvedValueOnce([graphA.resume]);
    vi.spyOn(resumeApi, 'getResume').mockResolvedValueOnce(graphA);
    vi.spyOn(resumeApi, 'getHistory').mockResolvedValueOnce({
      resume: graphA.resume,
      branches: graphA.branches,
      commits: [],
      rootCommitId: graphA.headCommit.id,
    });
    vi.spyOn(authApi, 'logout').mockResolvedValueOnce();

    render(
      <AuthProvider>
        <App />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText(/PostgreSQL Record:/i)).toBeInTheDocument());

    // Simulate quota error during edit -> warning banner renders without crashing
    const quotaSpy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      const e = new Error('QuotaExceededError');
      (e as { name: string }).name = 'QuotaExceededError';
      throw e;
    });

    fireEvent.click(screen.getByRole('button', { name: /Executive Summary/i }));
    fireEvent.change(document.getElementById('resume-summary-textarea')!, {
      target: { value: 'Unsaved summary edit 1' },
    });

    await waitFor(() =>
      expect(screen.getByText(/Browser storage quota exceeded/i)).toBeInTheDocument()
    );
    quotaSpy.mockRestore();

    // Edit again with healthy storage -> warning clears and draft caches with baseCommitId
    fireEvent.change(document.getElementById('resume-summary-textarea')!, {
      target: { value: 'Unsaved summary persisted locally' },
    });
    await waitFor(() =>
      expect(screen.queryByText(/Browser storage quota exceeded/i)).toBeNull()
    );

    // Click Sign Out -> choose "Sign Out & Keep Drafts" -> draft remains intact in localStorage
    fireEvent.click(screen.getByTitle(/Profile & Workspace Settings/i));
    fireEvent.click(screen.getByText('Sign Out'));
    fireEvent.click(await screen.findByRole('button', { name: /Sign Out & Keep Drafts/i }));
    await waitFor(() => expect(screen.getByText(/Create Free Account/i)).toBeInTheDocument());

    const cachedRaw = window.localStorage.getItem(
      buildDraftStorageKey(aliceId, graphA.resume.id, graphA.activeBranch.id)
    );
    expect(cachedRaw).not.toBeNull();
    const parsedCached = JSON.parse(cachedRaw!) as {
      baseCommitId?: string;
      resumeData?: { summary?: { text?: string } };
    };
    expect(parsedCached.baseCommitId).toBe(graphA.headCommit.id);
    expect(parsedCached.resumeData?.summary?.text).toBe('Unsaved summary persisted locally');
  });
});

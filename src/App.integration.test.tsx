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
});

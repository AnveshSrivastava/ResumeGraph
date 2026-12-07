import React, { useCallback, useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { AlertCircle, CheckCircle2, Clock, Loader2, RotateCcw, Save } from 'lucide-react';
import { Header } from './components/Header';
import { ResumeEditor } from './components/ResumeEditor';
import { ResumePreview } from './components/ResumePreview';
import { JdOptimizerModal } from './components/JdOptimizerModal';
import { ResearchInsightsModal } from './components/ResearchInsightsModal';
import { OnboardingModal } from './components/OnboardingModal';
import { LandingPage } from './components/LandingPage';
import { OnboardingWizard } from './components/OnboardingWizard';
import { RobotCompanion } from './components/RobotCompanion';
import { MilestoneInfoModal } from './components/MilestoneInfoModal';
import { AuthModal } from './components/AuthModal';
import { useAuth } from './context/AuthContext';
import { resumeApi } from './services/resumeApi';
import { ApiError } from './services/apiClient';
import { fromApiResumeGraph, toApiCreateResumeInput } from './utils/resumeAdapter';
import {
  clearUnsavedDraft,
  loadUnsavedDraft,
  saveUnsavedDraft,
} from './utils/draftStorage';
import type { MilestoneId } from './config/milestone';
import type { ApiResumeSummary, ApiResumeWithGraph } from './types/api';
import type { ResumeBranch, ResumeData, ResumeVersion } from './types/resume';

function getDraftBranchId(graph: ApiResumeWithGraph): string {
  return graph.resume.defaultBranchId || graph.activeBranch.id;
}

export default function App() {
  const { status: authStatus, user, authNotice, logout, logoutAll } = useAuth();

  // Protected View State: 'landing' | 'onboarding' | 'workspace'
  const [appMode, setAppMode] = useState<'landing' | 'onboarding' | 'workspace'>('landing');
  const [activeView, setActiveView] = useState<
    'editor' | 'preview' | 'diff' | 'tracker' | 'analytics'
  >('editor');

  // Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  // PostgreSQL-backed Resume State (source of truth)
  const [resumeList, setResumeList] = useState<ApiResumeSummary[]>([]);
  const [activeGraph, setActiveGraph] = useState<ApiResumeWithGraph | null>(null);
  const [branches, setBranches] = useState<ResumeBranch[]>([]);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [savedResumeData, setSavedResumeData] = useState<ResumeData | null>(null);
  const [draftResume, setDraftResume] = useState<ResumeData | null>(null);

  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceStatusMsg, setWorkspaceStatusMsg] = useState<string | null>(null);

  // Modals & UI Preferences
  const [milestone, setMilestone] = useState<MilestoneId>('showcase-1');
  const [isMilestoneModalOpen, setIsMilestoneModalOpen] = useState(false);
  const [isJdModalOpen, setIsJdModalOpen] = useState(false);
  const [isResearchModalOpen, setIsResearchModalOpen] = useState(false);
  const [isOnboardingGuideOpen, setIsOnboardingGuideOpen] = useState(false);
  const [isSaveAsNewModalOpen, setIsSaveAsNewModalOpen] = useState(false);
  const [newResumeTitle, setNewResumeTitle] = useState('');

  const applyGraphToWorkspace = useCallback(
    (graph: ApiResumeWithGraph, currentUserId: string) => {
      const mapped = fromApiResumeGraph(graph);
      const branchIdForDraft = getDraftBranchId(graph);
      const cachedDraft = loadUnsavedDraft(currentUserId, graph.resume.id, branchIdForDraft);

      setActiveGraph(graph);
      setBranches(mapped.branches);
      setVersions(mapped.versions);
      setSavedResumeData(mapped.resumeData);
      setDraftResume(
        cachedDraft
          ? cachedDraft.resumeData
          : (JSON.parse(JSON.stringify(mapped.resumeData)) as ResumeData)
      );
      setAppMode('workspace');
      setActiveView('editor');
    },
    []
  );

  const loadAuthenticatedWorkspace = useCallback(
    async (currentUserId: string, signal?: AbortSignal) => {
      setIsLoadingWorkspace(true);
      setWorkspaceError(null);
      try {
        const list = await resumeApi.listResumes({ signal });
        setResumeList(list);

        if (list.length === 0) {
          setActiveGraph(null);
          setBranches([]);
          setVersions([]);
          setSavedResumeData(null);
          setDraftResume(null);
          setAppMode('onboarding');
          return;
        }

        const firstGraph = await resumeApi.getResume(list[0].id, { signal });
        applyGraphToWorkspace(firstGraph, currentUserId);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg =
          err instanceof ApiError
            ? err.message
            : 'Failed to load your resumes from the server.';
        setWorkspaceError(msg);
      } finally {
        setIsLoadingWorkspace(false);
      }
    },
    [applyGraphToWorkspace]
  );

  // Sync workspace strictly with authenticated session state
  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      setResumeList([]);
      setActiveGraph(null);
      setBranches([]);
      setVersions([]);
      setSavedResumeData(null);
      setDraftResume(null);
      setWorkspaceError(null);
      setWorkspaceStatusMsg(null);
      setAppMode('landing');
      if (authNotice) {
        setAuthModalMode('login');
        setIsAuthModalOpen(true);
      }
      return;
    }

    if (authStatus === 'authenticated' && user) {
      setIsAuthModalOpen(false);
      const controller = new AbortController();
      void loadAuthenticatedWorkspace(user.id, controller.signal);
      return () => controller.abort();
    }
  }, [authStatus, user?.id, authNotice, loadAuthenticatedWorkspace]);

  const hasUncommittedChanges = Boolean(
    savedResumeData &&
      draftResume &&
      JSON.stringify(draftResume) !== JSON.stringify(savedResumeData)
  );

  // Persist ONLY unsaved edits into user- + resume- + defaultBranchId-scoped localStorage
  useEffect(() => {
    if (authStatus !== 'authenticated' || !user || !activeGraph || !draftResume || !savedResumeData) {
      return;
    }
    const branchIdForDraft = getDraftBranchId(activeGraph);
    if (JSON.stringify(draftResume) !== JSON.stringify(savedResumeData)) {
      saveUnsavedDraft(user.id, activeGraph.resume.id, branchIdForDraft, draftResume);
    } else {
      clearUnsavedDraft(user.id, activeGraph.resume.id, branchIdForDraft);
    }
  }, [authStatus, user, activeGraph, draftResume, savedResumeData]);

  const handleSelectResume = async (resumeId: string) => {
    if (!user) return;
    setIsMutating(true);
    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    try {
      const graph = await resumeApi.getResume(resumeId);
      applyGraphToWorkspace(graph, user.id);
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Failed to load selected resume.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleCompleteOnboardingWizard = async (
    userResume: ResumeData,
    targetRoleBranch: string
  ) => {
    if (!user) return;
    const title = `${userResume.profile.fullName || user.fullName} — ${targetRoleBranch}`.slice(
      0,
      255
    );
    const createdGraph = await resumeApi.createResume({
      title,
      data: toApiCreateResumeInput(userResume),
      initialCommitMessage: `Initial commit: ${targetRoleBranch}`,
    });

    const refreshedList = await resumeApi.listResumes();
    setResumeList(refreshedList);
    applyGraphToWorkspace(createdGraph, user.id);
    setWorkspaceStatusMsg(`Created "${createdGraph.resume.title}" in PostgreSQL.`);

    try {
      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.6 },
      });
    } catch {
      // Ignore if canvas confetti is unavailable in headless environments
    }
  };

  const handleImportResumeFile = async (file: File) => {
    if (!user) return;
    setIsMutating(true);
    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    try {
      const ingestedGraph = await resumeApi.ingestResumeFile(file);
      const refreshedList = await resumeApi.listResumes();
      setResumeList(refreshedList);
      applyGraphToWorkspace(ingestedGraph, user.id);
      setWorkspaceStatusMsg(`Imported "${ingestedGraph.resume.title}" into PostgreSQL.`);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Failed to import and structure resume file.';
      setWorkspaceError(msg);
      throw err;
    } finally {
      setIsMutating(false);
    }
  };

  const openSaveAsNewModal = () => {
    if (!activeGraph) return;
    const baseTitle = activeGraph.resume.title.replace(/\s*\(Copy.*\)$/, '');
    setNewResumeTitle(`${baseTitle} (Copy)`.slice(0, 255));
    setIsSaveAsNewModalOpen(true);
  };

  const handleConfirmSaveAsNewResume = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !draftResume || !activeGraph) return;
    const trimmedTitle = newResumeTitle.trim();
    if (!trimmedTitle) {
      setWorkspaceError('Please provide a title for the new resume.');
      return;
    }

    setIsMutating(true);
    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    try {
      const created = await resumeApi.createResume({
        title: trimmedTitle.slice(0, 255),
        data: toApiCreateResumeInput(draftResume),
        initialCommitMessage: `Initial commit (created as new resume from "${activeGraph.resume.title}")`,
      });

      clearUnsavedDraft(user.id, activeGraph.resume.id, getDraftBranchId(activeGraph));
      const refreshedList = await resumeApi.listResumes();
      setResumeList(refreshedList);
      applyGraphToWorkspace(created, user.id);
      setIsSaveAsNewModalOpen(false);
      setWorkspaceStatusMsg(`Created independent resume "${created.resume.title}" in PostgreSQL.`);
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Failed to create new resume in PostgreSQL.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleDiscardDraft = () => {
    if (!user || !activeGraph || !savedResumeData) return;
    clearUnsavedDraft(user.id, activeGraph.resume.id, getDraftBranchId(activeGraph));
    setDraftResume(JSON.parse(JSON.stringify(savedResumeData)) as ResumeData);
    setWorkspaceStatusMsg('Unsaved local draft discarded; restored PostgreSQL snapshot.');
  };

  const handleDeleteCurrentResume = async () => {
    if (!user || !activeGraph) return;
    setIsMutating(true);
    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    try {
      const targetId = activeGraph.resume.id;
      const targetBranchId = getDraftBranchId(activeGraph);
      await resumeApi.deleteResume(targetId);
      clearUnsavedDraft(user.id, targetId, targetBranchId);

      const remaining = await resumeApi.listResumes();
      setResumeList(remaining);
      if (remaining.length === 0) {
        setActiveGraph(null);
        setBranches([]);
        setVersions([]);
        setSavedResumeData(null);
        setDraftResume(null);
        setAppMode('onboarding');
      } else {
        const nextGraph = await resumeApi.getResume(remaining[0].id);
        applyGraphToWorkspace(nextGraph, user.id);
      }
      setWorkspaceStatusMsg('Resume deleted.');
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to delete resume.');
    } finally {
      setIsMutating(false);
    }
  };

  const openAuthModal = (mode: 'login' | 'register') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  // 1. Loading Screen while restoring session via GET /api/auth/me
  if (authStatus === 'loading' || (authStatus === 'authenticated' && isLoadingWorkspace && !activeGraph && appMode !== 'onboarding')) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F4F1EA] text-[#121212] p-6">
        <div className="bg-[#FAF8F5] border border-[#121212] shadow-[6px_6px_0px_0px_#121212] px-8 py-6 flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-[#264634]" />
          <span className="font-sans text-xs font-bold uppercase tracking-[0.2em]">
            Restoring ResumeFlow Workspace...
          </span>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated View (Protected Guard: landing + AuthModal ONLY)
  if (authStatus !== 'authenticated' || !user || appMode === 'landing') {
    return (
      <div className="min-h-screen flex flex-col bg-[#F4F1EA] text-[#121212]">
        <LandingPage
          isAuthenticated={authStatus === 'authenticated'}
          onReturnToWorkspace={() =>
            setAppMode(activeGraph ? 'workspace' : 'onboarding')
          }
          onOpenAuth={openAuthModal}
          onOpenResearch={() => setIsResearchModalOpen(true)}
          milestone={milestone}
          onOpenMilestoneInfo={() => setIsMilestoneModalOpen(true)}
        />

        {authStatus !== 'authenticated' && (
          <AuthModal
            isOpen={isAuthModalOpen}
            initialMode={authModalMode}
            onClose={() => setIsAuthModalOpen(false)}
          />
        )}

        <RobotCompanion
          userName={user?.fullName || 'there'}
          currentView="landing"
          onOpenOnboarding={() =>
            authStatus === 'authenticated'
              ? setAppMode('onboarding')
              : openAuthModal('register')
          }
        />

        <ResearchInsightsModal
          isOpen={isResearchModalOpen}
          onClose={() => setIsResearchModalOpen(false)}
        />

        <MilestoneInfoModal
          isOpen={isMilestoneModalOpen}
          onClose={() => setIsMilestoneModalOpen(false)}
          currentMilestone={milestone}
          onSelectMilestone={setMilestone}
        />
      </div>
    );
  }

  // 3. Authenticated Onboarding Wizard (creates real PostgreSQL resume via API)
  if (appMode === 'onboarding' || !activeGraph || !draftResume || !savedResumeData) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F4F1EA] text-[#121212]">
        {workspaceError && (
          <div className="bg-[#FEF2F2] border-b border-[#991B1B] px-6 py-2.5 text-xs text-[#991B1B] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{workspaceError}</span>
            </div>
            <button
              type="button"
              onClick={() => setWorkspaceError(null)}
              className="font-mono underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        <OnboardingWizard
          initialFullName={user.fullName}
          initialEmail={user.email}
          canCancel={resumeList.length > 0 && Boolean(activeGraph)}
          onComplete={handleCompleteOnboardingWizard}
          onImportFile={handleImportResumeFile}
          onCancel={() => {
            if (activeGraph) setAppMode('workspace');
          }}
        />

        <ResearchInsightsModal
          isOpen={isResearchModalOpen}
          onClose={() => setIsResearchModalOpen(false)}
        />

        <MilestoneInfoModal
          isOpen={isMilestoneModalOpen}
          onClose={() => setIsMilestoneModalOpen(false)}
          currentMilestone={milestone}
          onSelectMilestone={setMilestone}
        />
      </div>
    );
  }

  const currentBranch = branches[0] ?? {
    id: activeGraph.activeBranch.id,
    name: activeGraph.activeBranch.name,
    displayName: activeGraph.activeBranch.displayName,
    color: activeGraph.activeBranch.color,
    description: activeGraph.activeBranch.description,
    targetRole: activeGraph.resume.title,
    headVersionId: activeGraph.headCommit.id,
    createdAt: activeGraph.activeBranch.createdAt,
  };

  const currentVersion = versions[0] ?? {
    id: activeGraph.headCommit.id,
    branchId: activeGraph.activeBranch.id,
    parentVersionIds: activeGraph.headCommit.parentCommitIds,
    timestamp: activeGraph.headCommit.createdAt,
    author: user.fullName,
    commitMessage: activeGraph.headCommit.message,
    changeSummary: [],
    changeCategory: 'initial' as const,
    resumeData: savedResumeData,
  };

  // 4. Protected Main Workspace (PostgreSQL-backed)
  return (
    <div className="min-h-screen flex flex-col bg-[#F4F1EA] text-[#121212] font-sans selection:bg-[#121212] selection:text-[#F4F1EA]">
      <Header
        userName={user.fullName}
        userEmail={user.email}
        candidateTitle={draftResume.profile.title || 'Candidate'}
        resumes={resumeList}
        activeResumeId={activeGraph.resume.id}
        onSelectResume={handleSelectResume}
        onSaveAsNewResume={openSaveAsNewModal}
        onImportResumeFile={handleImportResumeFile}
        onDeleteCurrentResume={handleDeleteCurrentResume}
        onLogout={() => {
          void logout();
        }}
        onLogoutAll={() => {
          void logoutAll();
        }}
        isBusy={isMutating}
        branches={branches}
        currentBranch={currentBranch}
        currentVersion={currentVersion}
        onOpenJdModal={() => setIsJdModalOpen(true)}
        onOpenAnalytics={() => setActiveView('analytics')}
        onOpenTracker={() => setActiveView('tracker')}
        onOpenResearch={() => setIsResearchModalOpen(true)}
        onOpenOnboarding={() => setIsOnboardingGuideOpen(true)}
        onOpenOnboardingWizard={() => setAppMode('onboarding')}
        onNavigateLanding={() => setAppMode('landing')}
        activeView={activeView}
        setActiveView={setActiveView}
        hasUncommittedChanges={hasUncommittedChanges}
        milestone={milestone}
        onOpenMilestoneModal={() => setIsMilestoneModalOpen(true)}
      />

      {/* Explicit Saved PostgreSQL Data vs Unsaved Draft Status Bar */}
      <div className="border-b border-[#121212] bg-[#FAF8F5] px-4 md:px-8 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-sans font-bold uppercase tracking-[0.15em] text-[10px] text-[#121212]/60">
            PostgreSQL Record:
          </span>
          <span className="font-serif-display font-bold italic text-sm text-[#121212]">
            {activeGraph.resume.title}
          </span>
          {hasUncommittedChanges ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FFF8E6] border border-[#946B12] text-[#946B12] font-mono text-[10px] font-bold">
              <Clock className="w-3 h-3" />
              UNSAVED LOCAL DRAFT (Branch commits arrive in Phase 4)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#ECFDF5] border border-[#264634] text-[#264634] font-mono text-[10px] font-bold">
              <CheckCircle2 className="w-3 h-3" />
              SYNCED WITH POSTGRESQL
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {hasUncommittedChanges && (
            <>
              <button
                type="button"
                disabled={isMutating}
                onClick={handleDiscardDraft}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Discard Draft</span>
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={openSaveAsNewModal}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#264634] hover:bg-[#1b3225] text-[#F4F1EA] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>Create New Resume from Draft</span>
              </button>
            </>
          )}
        </div>
      </div>

      {workspaceError && (
        <div
          role="alert"
          className="border-b border-[#991B1B] bg-[#FEF2F2] px-4 md:px-8 py-2 text-xs text-[#991B1B] flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{workspaceError}</span>
          </div>
          <button
            type="button"
            onClick={() => setWorkspaceError(null)}
            className="underline font-mono cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {workspaceStatusMsg && !workspaceError && (
        <div
          role="status"
          className="border-b border-[#264634]/30 bg-[#ECFDF5] px-4 md:px-8 py-1.5 text-xs text-[#264634] flex items-center justify-between"
        >
          <span>{workspaceStatusMsg}</span>
          <button
            type="button"
            onClick={() => setWorkspaceStatusMsg(null)}
            className="underline font-mono cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main View Container */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {activeView === 'editor' && (
          <ResumeEditor
            resumeData={draftResume}
            onChange={setDraftResume}
            onOpenJdOptimizer={() => setIsJdModalOpen(true)}
          />
        )}

        {activeView === 'preview' && (
          <ResumePreview
            resumeData={draftResume}
            branchName={currentBranch.name}
            versionId={currentVersion.id.slice(0, 8)}
          />
        )}

        {(activeView === 'diff' || activeView === 'tracker' || activeView === 'analytics') && (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="bg-[#FAF8F5] border border-[#121212] shadow-[6px_6px_0px_0px_#121212] max-w-lg p-6 space-y-3 text-center">
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] px-2 py-0.5 bg-[#121212] text-[#F4F1EA]">
                Phase 4 Roadmap
              </span>
              <h3 className="font-serif-display text-2xl font-bold italic text-[#121212]">
                {activeView === 'diff'
                  ? 'Semantic Diff Engine'
                  : activeView === 'tracker'
                    ? 'Application Tracker'
                    : 'Trajectory Analytics'}
              </h3>
              <p className="font-editorial-body text-sm text-[#121212]/75 italic">
                Version history commits, multi-branch workflows, and backend comparison views are
                scheduled for Phase 4. Your active PostgreSQL resume and unsaved local edits remain
                available in the Editor and Preview views.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('editor')}
                className="px-4 py-2 bg-[#121212] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
              >
                Return to Editor
              </button>
            </div>
          </div>
        )}
      </main>

      <RobotCompanion
        userName={user.fullName}
        currentView={activeView}
        activeBranch={currentBranch.name}
        onOpenJdModal={() => setIsJdModalOpen(true)}
        onOpenCommitModal={openSaveAsNewModal}
        onOpenBranchManager={() => setAppMode('onboarding')}
        onOpenOnboarding={() => setIsOnboardingGuideOpen(true)}
        onNavigateLanding={() => setAppMode('landing')}
      />

      {isSaveAsNewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/75 backdrop-blur-sm animate-fadeIn"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-new-resume-title"
        >
          <form
            onSubmit={handleConfirmSaveAsNewResume}
            className="bg-[#FAF8F5] border border-[#121212] w-full max-w-md p-6 shadow-[8px_8px_0px_0px_#121212] space-y-4"
          >
            <h3
              id="save-new-resume-title"
              className="font-serif-display font-bold text-lg italic text-[#121212]"
            >
              Save as New Independent Resume
            </h3>
            <p className="font-editorial-body text-xs text-[#121212]/80 italic">
              This creates a brand-new, separate resume in PostgreSQL with its own{' '}
              <code>main</code> branch. It does <strong>not</strong> modify or commit changes to{' '}
              <strong>{activeGraph.resume.title}</strong>.
            </p>
            <div>
              <label
                htmlFor="new-resume-title-input"
                className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                New Resume Title
              </label>
              <input
                id="new-resume-title-input"
                type="text"
                value={newResumeTitle}
                onChange={(e) => setNewResumeTitle(e.target.value)}
                disabled={isMutating}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#121212] text-xs text-[#121212] focus:outline-none shadow-[2px_2px_0px_0px_#121212]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isMutating}
                onClick={() => setIsSaveAsNewModalOpen(false)}
                className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isMutating}
                className="px-4 py-1.5 bg-[#264634] hover:bg-[#1b3225] disabled:opacity-60 text-[#F4F1EA] border border-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
              >
                {isMutating ? 'Creating...' : 'Create Independent Resume'}
              </button>
            </div>
          </form>
        </div>
      )}

      <JdOptimizerModal
        isOpen={isJdModalOpen}
        onClose={() => setIsJdModalOpen(false)}
        resumeData={draftResume}
        onApplySuggestions={setDraftResume}
      />

      <ResearchInsightsModal
        isOpen={isResearchModalOpen}
        onClose={() => setIsResearchModalOpen(false)}
      />

      <OnboardingModal
        isOpen={isOnboardingGuideOpen}
        onClose={() => setIsOnboardingGuideOpen(false)}
        onSelectOption={(option) => {
          setIsOnboardingGuideOpen(false);
          if (option === 'fresh') {
            setAppMode('onboarding');
          }
        }}
      />

      <MilestoneInfoModal
        isOpen={isMilestoneModalOpen}
        onClose={() => setIsMilestoneModalOpen(false)}
        currentMilestone={milestone}
        onSelectMilestone={setMilestone}
      />
    </div>
  );
}

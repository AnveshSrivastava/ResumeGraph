import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, GitBranch, GitCommit, GitMerge, Loader2, LogOut, RotateCcw, Save, ShieldOff } from 'lucide-react';
import { Header } from './components/Header';
import { ResumeEditor } from './components/ResumeEditor';
import { ResumePreview } from './components/ResumePreview';
import { LandingPage } from './components/LandingPage';
import { RobotCompanion } from './components/RobotCompanion';
import { AuthModal } from './components/AuthModal';
import { useAuth } from './context/AuthContext';
import { useAccessibleModal } from './hooks/useAccessibleModal';
import { resumeApi } from './services/resumeApi';
import { ApiError } from './services/apiClient';
import {
  fromApiHistoryToVersions,
  fromApiResumeGraph,
  fromApiSnapshotToUiResumeData,
  fromApiStructuralDiff,
  toApiCreateResumeInput,
  toApiUpdateResumeInput,
  validateResumeForPersistence,
} from './utils/resumeAdapter';
import {
  clearUnsavedDraft,
  hasAnyUserDrafts,
  loadUnsavedDraft,
  saveUnsavedDraft,
} from './utils/draftStorage';
import type { ImportReviewModalState } from './components/ImportReviewModal';

const CommitModal = lazy(() =>
  import('./components/CommitModal').then((m) => ({ default: m.CommitModal }))
);
const BranchManagerModal = lazy(() =>
  import('./components/BranchManagerModal').then((m) => ({ default: m.BranchManagerModal }))
);
const VersionTreeModal = lazy(() =>
  import('./components/VersionTreeModal').then((m) => ({ default: m.VersionTreeModal }))
);
const SemanticDiffViewer = lazy(() =>
  import('./components/SemanticDiffViewer').then((m) => ({ default: m.SemanticDiffViewer }))
);
const SemanticMergeModal = lazy(() =>
  import('./components/SemanticMergeModal').then((m) => ({ default: m.SemanticMergeModal }))
);
const DraftRecoveryModal = lazy(() =>
  import('./components/DraftRecoveryModal').then((m) => ({ default: m.DraftRecoveryModal }))
);
const JdOptimizerModal = lazy(() =>
  import('./components/JdOptimizerModal').then((m) => ({ default: m.JdOptimizerModal }))
);
const ApplicationTracker = lazy(() =>
  import('./components/ApplicationTracker').then((m) => ({ default: m.ApplicationTracker }))
);
const SubmittedResumeModal = lazy(() =>
  import('./components/SubmittedResumeModal').then((m) => ({ default: m.SubmittedResumeModal }))
);
const AnalyticsDashboard = lazy(() =>
  import('./components/AnalyticsDashboard').then((m) => ({ default: m.AnalyticsDashboard }))
);
const ImportReviewModal = lazy(() =>
  import('./components/ImportReviewModal').then((m) => ({ default: m.ImportReviewModal }))
);
const OnboardingWizard = lazy(() =>
  import('./components/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard }))
);

const WorkspaceLazyFallback: React.FC<{ label?: string }> = ({ label = 'Loading module...' }) => (
  <div className="flex items-center justify-center p-8 text-xs font-mono text-[#121212]/70">
    <Loader2 className="w-4 h-4 animate-spin mr-2" />
    <span>{label}</span>
  </div>
);
import type {
  ApiCommitEntity,
  ApiCompatibleJdAnalysis,
  ApiCreateApplicationRequest,
  ApiCreateResumeRequest,
  ApiDraftRecoveryPreviewResult,
  ApiJobApplicationDetail,
  ApiJobApplicationSummary,
  ApiMergePreviewResult,
  ApiMergeResolution,
  ApiResumeData,
  ApiResumeHistoryGraph,
  ApiResumeSummary,
  ApiResumeWithGraph,
  ApiTransitionApplicationRequest,
  ApiUpdateApplicationRequest,
  ApiResumeAnalyticsReport,
} from './types/api';
import type { ResumeBranch, ResumeData, ResumeVersion, SemanticDiffResult } from './types/resume';

function getDraftBranchId(graph: ApiResumeWithGraph): string {
  return graph.activeBranch.id || graph.resume.defaultBranchId || '';
}

function buildActiveBranchPrefKey(userId: string, resumeId: string): string {
  return `resumeflow.v2.activeBranch:${userId}:${resumeId}`;
}

function readPreferredBranchId(userId: string, resumeId: string): string | undefined {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return undefined;
    return window.localStorage.getItem(buildActiveBranchPrefKey(userId, resumeId)) || undefined;
  } catch {
    return undefined;
  }
}

function savePreferredBranchId(userId: string, resumeId: string, branchId: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(buildActiveBranchPrefKey(userId, resumeId), branchId);
  } catch {
    // Ignore quota errors on non-critical UI preference
  }
}

export default function App() {
  const { status: authStatus, user, authNotice, clearNotice, logout, logoutAll } = useAuth();

  // Protected View State: 'landing' | 'onboarding' | 'workspace'
  const [appMode, setAppMode] = useState<'landing' | 'onboarding' | 'workspace'>('landing');
  const [activeView, setActiveView] = useState<
    'editor' | 'preview' | 'diff' | 'tracker' | 'analytics'
  >('editor');

  // Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  // PostgreSQL-backed Resume & Version Control State (source of truth)
  const [resumeList, setResumeList] = useState<ApiResumeSummary[]>([]);
  const [activeGraph, setActiveGraph] = useState<ApiResumeWithGraph | null>(null);
  const [historyGraph, setHistoryGraph] = useState<ApiResumeHistoryGraph | null>(null);
  const [loadedCommitSnapshots, setLoadedCommitSnapshots] = useState<Record<string, ResumeData>>({});
  const [branches, setBranches] = useState<ResumeBranch[]>([]);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [savedSnapshot, setSavedSnapshot] = useState<ApiResumeData | null>(null);
  const [savedResumeData, setSavedResumeData] = useState<ResumeData | null>(null);
  const [draftResume, setDraftResume] = useState<ResumeData | null>(null);
  const [draftBaseCommitId, setDraftBaseCommitId] = useState<string | null>(null);
  const [draftBaseSnapshot, setDraftBaseSnapshot] = useState<ApiResumeData | null>(null);
  const [hasUnknownDraftBase, setHasUnknownDraftBase] = useState(false);

  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceStatusMsg, setWorkspaceStatusMsg] = useState<string | null>(null);
  const [draftStorageWarning, setDraftStorageWarning] = useState<string | null>(null);
  const [logoutConfirmMode, setLogoutConfirmMode] = useState<'single' | 'all' | null>(null);
  const saveAsNewModalRef = React.useRef<HTMLFormElement | null>(null);
  const logoutModalRef = React.useRef<HTMLDivElement | null>(null);

  // Version Control & UI Modals
  const [isJdModalOpen, setIsJdModalOpen] = useState(false);
  const [isSaveAsNewModalOpen, setIsSaveAsNewModalOpen] = useState(false);
  const [newResumeTitle, setNewResumeTitle] = useState('');

  const [isCommitModalOpen, setIsCommitModalOpen] = useState(false);
  const [commitDefaultCategory, setCommitDefaultCategory] = useState<
    'feat' | 'fix' | 'refactor' | 'ai-opt'
  >('feat');
  const [commitModalError, setCommitModalError] = useState<string | null>(null);
  const [staleHeadInfo, setStaleHeadInfo] = useState<{
    expectedHeadCommitId?: string;
    actualHeadCommitId?: string;
  } | null>(null);

  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [branchModalError, setBranchModalError] = useState<string | null>(null);
  const [forkSourceCommitId, setForkSourceCommitId] = useState<string | undefined>(undefined);

  const [isVersionTreeOpen, setIsVersionTreeOpen] = useState(false);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [isDraftRecoveryModalOpen, setIsDraftRecoveryModalOpen] = useState(false);
  const [diffFromCommitId, setDiffFromCommitId] = useState<string | null>(null);
  const [diffToCommitId, setDiffToCommitId] = useState<string | null>(null);
  const [importReviewState, setImportReviewState] = useState<ImportReviewModalState>({
    status: 'closed',
  });
  const importAbortRef = React.useRef<AbortController | null>(null);

  // Phase 8: Application Pipeline Ledger state (isolated per active resume)
  const [applications, setApplications] = useState<ApiJobApplicationSummary[]>([]);
  const [isLoadingApplications, setIsLoadingApplications] = useState(false);
  const [applicationsError, setApplicationsError] = useState<string | null>(null);
  const [inspectedSubmission, setInspectedSubmission] =
    useState<ApiJobApplicationSummary | null>(null);

  // Phase 9: Read-only Empirical Analytics state (isolated per active resume)
  const [analyticsReport, setAnalyticsReport] = useState<ApiResumeAnalyticsReport | null>(null);
  const [isLoadingAnalytics, setIsLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  const activeResumeIdRef = React.useRef<string | null>(null);
  activeResumeIdRef.current = activeGraph?.resume.id ?? null;

  const loadAnalyticsForResume = useCallback(
    async (targetResumeId: string, signal?: AbortSignal) => {
      setIsLoadingAnalytics(true);
      setAnalyticsError(null);
      try {
        const data = await resumeApi.getAnalytics(targetResumeId, { signal });
        if (signal?.aborted || activeResumeIdRef.current !== targetResumeId) return;
        setAnalyticsReport(data);
      } catch (err) {
        if (signal?.aborted || activeResumeIdRef.current !== targetResumeId) return;
        setAnalyticsError(
          err instanceof Error ? err.message : 'Failed to load empirical analytics.'
        );
      } finally {
        if (!signal?.aborted && activeResumeIdRef.current === targetResumeId) {
          setIsLoadingAnalytics(false);
        }
      }
    },
    []
  );

  const loadApplicationsForResume = useCallback(
    async (targetResumeId: string, signal?: AbortSignal) => {
      setIsLoadingApplications(true);
      setApplicationsError(null);
      try {
        const list = await resumeApi.listApplications(targetResumeId, { signal });
        if (signal?.aborted || activeResumeIdRef.current !== targetResumeId) return;
        setApplications(list);
      } catch (err) {
        if (signal?.aborted || activeResumeIdRef.current !== targetResumeId) return;
        setApplicationsError(
          err instanceof Error ? err.message : 'Failed to load job applications.'
        );
      } finally {
        if (!signal?.aborted && activeResumeIdRef.current === targetResumeId) {
          setIsLoadingApplications(false);
        }
      }
    },
    []
  );

  // Clear tracker state on resume switch and reload when viewing tracker
  const activeResumeIdValue = activeGraph?.resume.id ?? null;
  useEffect(() => {
    setApplications([]);
    setApplicationsError(null);
    setInspectedSubmission(null);
    setIsLoadingApplications(false);

    if (!activeResumeIdValue || activeView !== 'tracker') {
      return;
    }

    const controller = new AbortController();
    void loadApplicationsForResume(activeResumeIdValue, controller.signal);
    return () => controller.abort();
  }, [activeResumeIdValue, activeView, loadApplicationsForResume]);

  // Clear analytics state on resume switch and reload when viewing analytics
  useEffect(() => {
    setAnalyticsReport(null);
    setAnalyticsError(null);
    setIsLoadingAnalytics(false);

    if (!activeResumeIdValue || activeView !== 'analytics') {
      return;
    }

    const controller = new AbortController();
    void loadAnalyticsForResume(activeResumeIdValue, controller.signal);
    return () => controller.abort();
  }, [activeResumeIdValue, activeView, loadAnalyticsForResume]);

  const applyGraphToWorkspace = useCallback(
    (
      graph: ApiResumeWithGraph,
      currentUserId: string,
      options: {
        history?: ApiResumeHistoryGraph | null;
        preserveDraft?: ResumeData | null;
        preserveDraftBaseCommitId?: string | null;
        preserveDraftBaseSnapshot?: ApiResumeData | null;
        preserveUnknownDraftBase?: boolean;
        keepView?: boolean;
      } = {}
    ) => {
      const mapped = fromApiResumeGraph(graph);
      const branchIdForDraft = getDraftBranchId(graph);
      savePreferredBranchId(currentUserId, graph.resume.id, branchIdForDraft);

      const cachedRecord = options.preserveDraft
        ? null
        : loadUnsavedDraft(currentUserId, graph.resume.id, branchIdForDraft);
      const cachedDraft = options.preserveDraft ?? cachedRecord?.resumeData ?? null;
      const unknownLegacyBase = options.preserveDraft
        ? Boolean(options.preserveUnknownDraftBase)
        : Boolean(cachedRecord && !cachedRecord.baseCommitId);

      const nextDraftBaseCommitId = unknownLegacyBase
        ? null
        : (options.preserveDraftBaseCommitId ?? cachedRecord?.baseCommitId ?? graph.headCommit.id);
      const nextDraftBaseSnapshot = unknownLegacyBase
        ? null
        : (options.preserveDraftBaseSnapshot ??
            cachedRecord?.baseSnapshot ??
            graph.headCommit.snapshot);

      setLoadedCommitSnapshots((prev) => {
        const nextSnapshots = {
          ...prev,
          [graph.headCommit.id]: mapped.resumeData,
        };
        if (options.history) {
          setHistoryGraph(options.history);
          setVersions(
            fromApiHistoryToVersions(
              options.history,
              graph.headCommit.snapshot.personalInfo.fullName,
              mapped.resumeData,
              nextSnapshots
            )
          );
        } else {
          setHistoryGraph(null);
          setVersions(mapped.versions);
        }
        return nextSnapshots;
      });

      setActiveGraph(graph);
      setBranches(mapped.branches);
      setSavedSnapshot(graph.headCommit.snapshot);
      setSavedResumeData(mapped.resumeData);
      setHasUnknownDraftBase(unknownLegacyBase);
      setDraftBaseCommitId(nextDraftBaseCommitId);
      setDraftBaseSnapshot(nextDraftBaseSnapshot);
      setDraftResume(
        cachedDraft
          ? (JSON.parse(JSON.stringify(cachedDraft)) as ResumeData)
          : (JSON.parse(JSON.stringify(mapped.resumeData)) as ResumeData)
      );
      setAppMode('workspace');
      if (!options.keepView) {
        setActiveView('editor');
      }
      setDiffFromCommitId(null);
      setDiffToCommitId(null);
    },
    []
  );

  const fetchResumeWithHistory = useCallback(
    async (resumeId: string, currentUserId: string, branchId?: string, signal?: AbortSignal) => {
      const preferredBranchId = branchId ?? readPreferredBranchId(currentUserId, resumeId);
      let graph: ApiResumeWithGraph;
      try {
        graph = await resumeApi.getResume(resumeId, {
          branchId: preferredBranchId,
          signal,
        });
      } catch (err) {
        if (
          preferredBranchId &&
          err instanceof ApiError &&
          err.status === 404 &&
          err.code === 'BRANCH_NOT_FOUND'
        ) {
          graph = await resumeApi.getResume(resumeId, { signal });
        } else {
          throw err;
        }
      }

      const history = await resumeApi.getHistory(resumeId, { signal }).catch(() => null);
      return { graph, history };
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
          setHistoryGraph(null);
          setBranches([]);
          setVersions([]);
          setSavedSnapshot(null);
          setSavedResumeData(null);
          setDraftResume(null);
          setAppMode('onboarding');
          return;
        }

        const { graph, history } = await fetchResumeWithHistory(
          list[0].id,
          currentUserId,
          undefined,
          signal
        );
        applyGraphToWorkspace(graph, currentUserId, { history });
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
    [applyGraphToWorkspace, fetchResumeWithHistory]
  );

  // Sync workspace strictly with authenticated session state
  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      setResumeList([]);
      setActiveGraph(null);
      setHistoryGraph(null);
      setLoadedCommitSnapshots({});
      setBranches([]);
      setVersions([]);
      setSavedSnapshot(null);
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

  const isDraftBaseOutdated = Boolean(
    hasUncommittedChanges &&
      !hasUnknownDraftBase &&
      activeGraph &&
      draftBaseCommitId &&
      draftBaseCommitId !== activeGraph.headCommit.id
  );

  // Persist ONLY unsaved edits into user- + resume- + defaultBranchId-scoped localStorage,
  // always preserving the original draft baseCommitId/baseSnapshot (`T_old`) so merges or reloads
  // never overwrite merged changes or drop draft ancestry. Legacy drafts without baseCommitId
  // must NEVER have the current HEAD stamped as their historical base.
  useEffect(() => {
    if (authStatus !== 'authenticated' || !user || !activeGraph || !draftResume || !savedResumeData) {
      setDraftStorageWarning(null);
      return;
    }
    const branchIdForDraft = getDraftBranchId(activeGraph);
    if (JSON.stringify(draftResume) !== JSON.stringify(savedResumeData)) {
      const saveResult = hasUnknownDraftBase
        ? saveUnsavedDraft(user.id, activeGraph.resume.id, branchIdForDraft, draftResume, {
            preserveExistingBase: true,
          })
        : saveUnsavedDraft(user.id, activeGraph.resume.id, branchIdForDraft, draftResume, {
            baseCommitId: draftBaseCommitId ?? activeGraph.headCommit.id,
            baseSnapshot: draftBaseSnapshot ?? activeGraph.headCommit.snapshot,
            preserveExistingBase: true,
          });
      if (!saveResult.saved && saveResult.message) {
        setDraftStorageWarning(saveResult.message);
      } else {
        setDraftStorageWarning(null);
      }
    } else {
      clearUnsavedDraft(user.id, activeGraph.resume.id, branchIdForDraft);
      setDraftStorageWarning(null);
    }
  }, [
    authStatus,
    user,
    activeGraph,
    draftResume,
    savedResumeData,
    draftBaseCommitId,
    draftBaseSnapshot,
    hasUnknownDraftBase,
  ]);

  const handleSelectResume = async (resumeId: string) => {
    if (!user) return;
    setIsMutating(true);
    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    try {
      const { graph, history } = await fetchResumeWithHistory(resumeId, user.id);
      applyGraphToWorkspace(graph, user.id, { history });
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Failed to load selected resume.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleSelectBranch = async (branchId: string) => {
    if (!user || !activeGraph) return;
    setIsMutating(true);
    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    try {
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        branchId
      );
      applyGraphToWorkspace(graph, user.id, { history });
      setWorkspaceStatusMsg(`Checked out branch "${graph.activeBranch.name}".`);
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Failed to switch branch.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const openCommitModal = (defaultCategory: 'feat' | 'fix' | 'refactor' | 'ai-opt' = 'feat') => {
    if (hasUnknownDraftBase) {
      setWorkspaceError(
        'Legacy local draft has no recorded base commit. Fork to isolate, Save as New Resume, or Discard Draft instead of overwriting the current branch HEAD.'
      );
      return;
    }
    if (isDraftBaseOutdated) {
      setIsDraftRecoveryModalOpen(true);
      return;
    }
    if (draftResume) {
      const validationErrors = validateResumeForPersistence(draftResume);
      if (validationErrors.length > 0) {
        setWorkspaceError(validationErrors.join(' '));
        return;
      }
    }
    setCommitDefaultCategory(defaultCategory);
    setCommitModalError(null);
    setStaleHeadInfo(null);
    setIsCommitModalOpen(true);
  };

  const handleConfirmCommit = async (payload: {
    message: string;
    category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
  }) => {
    if (!user || !activeGraph || !draftResume || !savedSnapshot) return;
    setIsMutating(true);
    setCommitModalError(null);
    setStaleHeadInfo(null);
    setWorkspaceError(null);
    try {
      const targetBranchId = activeGraph.activeBranch.id;
      const expectedHeadCommitId = activeGraph.headCommit.id;
      await resumeApi.createCommit(activeGraph.resume.id, targetBranchId, {
        expectedHeadCommitId,
        message: payload.message,
        category: payload.category,
        data: toApiUpdateResumeInput(draftResume, savedSnapshot),
      });

      clearUnsavedDraft(user.id, activeGraph.resume.id, targetBranchId);
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        targetBranchId
      );
      applyGraphToWorkspace(graph, user.id, { history, keepView: true });
      setIsCommitModalOpen(false);
      setWorkspaceStatusMsg(
        `Committed "${payload.message}" onto branch "${graph.activeBranch.name}".`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'STALE_HEAD') {
        const details = (err.details ?? {}) as {
          expectedHeadCommitId?: string;
          actualHeadCommitId?: string;
        };
        setStaleHeadInfo(details);
        setCommitModalError(err.message);
      } else {
        setCommitModalError(
          err instanceof ApiError ? err.message : 'Failed to create commit in PostgreSQL.'
        );
      }
    } finally {
      setIsMutating(false);
    }
  };

  const handleRefreshStaleHead = async () => {
    if (!user || !activeGraph || !draftResume) return;
    setIsMutating(true);
    setCommitModalError(null);
    setStaleHeadInfo(null);
    try {
      const targetBranchId = activeGraph.activeBranch.id;
      const preservedBaseCommitId = draftBaseCommitId ?? activeGraph.headCommit.id;
      const preservedBaseSnapshot =
        draftBaseSnapshot ?? savedSnapshot ?? activeGraph.headCommit.snapshot;
      saveUnsavedDraft(user.id, activeGraph.resume.id, targetBranchId, draftResume, {
        baseCommitId: preservedBaseCommitId,
        baseSnapshot: preservedBaseSnapshot,
        preserveExistingBase: true,
      });
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        targetBranchId
      );
      applyGraphToWorkspace(graph, user.id, {
        history,
        preserveDraft: draftResume,
        preserveDraftBaseCommitId: preservedBaseCommitId,
        preserveDraftBaseSnapshot: preservedBaseSnapshot,
        keepView: true,
      });
      setWorkspaceStatusMsg(
        `Refreshed "${graph.activeBranch.name}" HEAD to ${graph.headCommit.id.slice(0, 8)} while keeping your draft based on ${preservedBaseCommitId.slice(0, 8)}.`
      );
    } catch (err) {
      setCommitModalError(
        err instanceof ApiError ? err.message : 'Failed to refresh branch head.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleOpenBranchManager = (sourceCommitId?: string) => {
    setBranchModalError(null);
    setForkSourceCommitId(sourceCommitId);
    setIsBranchModalOpen(true);
  };

  const handleCreateBranch = async (payload: {
    name: string;
    displayName: string;
    color: string;
    description: string;
    sourceCommitId: string;
  }) => {
    if (!user || !activeGraph) return;
    setIsMutating(true);
    setBranchModalError(null);
    setWorkspaceError(null);
    try {
      const previousBranchId = activeGraph.activeBranch.id;
      const shouldMigrateStaleDraft = Boolean(
        draftResume &&
          (staleHeadInfo || (isDraftBaseOutdated && payload.sourceCommitId === draftBaseCommitId))
      );
      const createdBranch = await resumeApi.createBranch(activeGraph.resume.id, payload);
      const migratedBaseSnapshot =
        draftBaseCommitId === payload.sourceCommitId && draftBaseSnapshot
          ? draftBaseSnapshot
          : undefined;
      if (shouldMigrateStaleDraft && draftResume) {
        clearUnsavedDraft(user.id, activeGraph.resume.id, previousBranchId);
        saveUnsavedDraft(user.id, activeGraph.resume.id, createdBranch.id, draftResume, {
          baseCommitId: createdBranch.headCommitId,
          baseSnapshot: migratedBaseSnapshot,
          preserveExistingBase: false,
        });
      }
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        createdBranch.id
      );
      const preserveDraft = shouldMigrateStaleDraft ? draftResume : undefined;
      applyGraphToWorkspace(graph, user.id, {
        history,
        preserveDraft,
        preserveDraftBaseCommitId: shouldMigrateStaleDraft ? createdBranch.headCommitId : undefined,
        preserveDraftBaseSnapshot: shouldMigrateStaleDraft
          ? (migratedBaseSnapshot ?? graph.headCommit.snapshot)
          : undefined,
      });
      setStaleHeadInfo(null);
      setIsCommitModalOpen(false);
      setIsDraftRecoveryModalOpen(false);
      setIsBranchModalOpen(false);
      setWorkspaceStatusMsg(
        shouldMigrateStaleDraft
          ? `Forked branch "${createdBranch.name}" from ${payload.sourceCommitId.slice(0, 8)} and migrated your unsaved draft.`
          : `Created and checked out branch "${createdBranch.name}" from ${payload.sourceCommitId.slice(0, 8)}.`
      );
    } catch (err) {
      setBranchModalError(
        err instanceof ApiError ? err.message : 'Failed to create branch in PostgreSQL.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleLoadMergePreview = useCallback(
    async (
      sourceBranchId: string,
      targetBranchId: string,
      partialResolutions?: ApiMergeResolution[]
    ): Promise<ApiMergePreviewResult> => {
      if (!activeGraph) {
        throw new Error('No active resume selected.');
      }
      return resumeApi.previewMerge(activeGraph.resume.id, {
        sourceBranchId,
        targetBranchId,
        partialResolutions,
      });
    },
    [activeGraph]
  );

  const handleExecuteMerge = async (payload: {
    sourceBranchId: string;
    targetBranchId: string;
    expectedSourceHeadCommitId: string;
    expectedTargetHeadCommitId: string;
    message: string;
    resolutions: ApiMergeResolution[];
  }) => {
    if (!user || !activeGraph) return;
    setIsMutating(true);
    setWorkspaceError(null);
    try {
      const existingTargetDraft = loadUnsavedDraft(
        user.id,
        activeGraph.resume.id,
        payload.targetBranchId
      );
      const hadActiveBranchTargetDraft =
        activeGraph.activeBranch.id === payload.targetBranchId &&
        Boolean(hasUncommittedChanges && draftResume);

      // Ensure active dirty draft retains its original baseCommitId (`T_old`) or unknown legacy status before merge
      if (hadActiveBranchTargetDraft && draftResume) {
        if (hasUnknownDraftBase || (existingTargetDraft && !existingTargetDraft.baseCommitId)) {
          saveUnsavedDraft(user.id, activeGraph.resume.id, payload.targetBranchId, draftResume, {
            preserveExistingBase: true,
          });
        } else {
          saveUnsavedDraft(user.id, activeGraph.resume.id, payload.targetBranchId, draftResume, {
            baseCommitId: existingTargetDraft?.baseCommitId ?? draftBaseCommitId ?? activeGraph.headCommit.id,
            baseSnapshot:
              existingTargetDraft?.baseSnapshot ?? draftBaseSnapshot ?? activeGraph.headCommit.snapshot,
            preserveExistingBase: true,
          });
        }
      }

      await resumeApi.executeMerge(activeGraph.resume.id, payload);

      const postMergeTargetDraft = loadUnsavedDraft(
        user.id,
        activeGraph.resume.id,
        payload.targetBranchId
      );
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        payload.targetBranchId
      );
      const preservedDraft = postMergeTargetDraft?.resumeData ?? (hadActiveBranchTargetDraft ? draftResume : undefined);
      const preservedBaseId = postMergeTargetDraft?.baseCommitId ?? (hadActiveBranchTargetDraft ? draftBaseCommitId : undefined);
      const preservedBaseSnap = postMergeTargetDraft?.baseSnapshot ?? (hadActiveBranchTargetDraft ? draftBaseSnapshot : undefined);
      const preservedUnknownBase = Boolean(preservedDraft && !preservedBaseId);

      applyGraphToWorkspace(graph, user.id, {
        history,
        preserveDraft: preservedDraft ?? undefined,
        preserveDraftBaseCommitId: preservedBaseId ?? undefined,
        preserveDraftBaseSnapshot: preservedBaseSnap ?? undefined,
        preserveUnknownDraftBase: preservedUnknownBase,
        keepView: true,
      });
      setIsMergeModalOpen(false);
      setWorkspaceStatusMsg(
        preservedUnknownBase
          ? `Merged branch into "${graph.activeBranch.name}" (HEAD ${graph.headCommit.id.slice(0, 8)}). Your legacy draft without recorded base was preserved safely.`
          : preservedDraft
            ? `Merged branch into "${graph.activeBranch.name}" (HEAD ${graph.headCommit.id.slice(0, 8)}). Your unsaved local draft based on ${(preservedBaseId ?? '').slice(0, 8)} was preserved — use 3-Way Recovery or Fork.`
            : `Merged branch into "${graph.activeBranch.name}" at commit ${graph.headCommit.id.slice(0, 8)}.`
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleReloadWorkspaceHeads = async () => {
    if (!user || !activeGraph) return;
    setIsMutating(true);
    try {
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        activeGraph.activeBranch.id
      );
      applyGraphToWorkspace(graph, user.id, {
        history,
        preserveDraft: hasUncommittedChanges ? draftResume : undefined,
        preserveDraftBaseCommitId: hasUncommittedChanges ? draftBaseCommitId : undefined,
        preserveDraftBaseSnapshot: hasUncommittedChanges ? draftBaseSnapshot : undefined,
        preserveUnknownDraftBase: hasUnknownDraftBase,
        keepView: true,
      });
    } finally {
      setIsMutating(false);
    }
  };

  const handleLoadDraftRecoveryPreview = useCallback(
    async (partialResolutions?: ApiMergeResolution[]): Promise<ApiDraftRecoveryPreviewResult> => {
      if (!activeGraph || !draftResume || !draftBaseCommitId) {
        throw new Error('No outdated draft base available for 3-way recovery.');
      }
      let baseSnap = draftBaseSnapshot;
      if (!baseSnap) {
        const baseCommit = await resumeApi.getCommit(activeGraph.resume.id, draftBaseCommitId);
        baseSnap = baseCommit.snapshot;
        setDraftBaseSnapshot(baseSnap);
      }
      return resumeApi.previewDraftRecovery(activeGraph.resume.id, activeGraph.activeBranch.id, {
        baseCommitId: draftBaseCommitId,
        expectedTargetHeadCommitId: activeGraph.headCommit.id,
        draftData: toApiUpdateResumeInput(draftResume, baseSnap),
        partialResolutions,
      });
    },
    [activeGraph, draftResume, draftBaseCommitId, draftBaseSnapshot]
  );

  const handleCommitDraftRecovery = async (payload: {
    message: string;
    category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
    resolutions: ApiMergeResolution[];
  }) => {
    if (!user || !activeGraph || !draftResume || !draftBaseCommitId) return;
    setIsMutating(true);
    setWorkspaceError(null);
    try {
      const targetBranchId = activeGraph.activeBranch.id;
      let baseSnap = draftBaseSnapshot;
      if (!baseSnap) {
        const baseCommit = await resumeApi.getCommit(activeGraph.resume.id, draftBaseCommitId);
        baseSnap = baseCommit.snapshot;
        setDraftBaseSnapshot(baseSnap);
      }
      await resumeApi.commitDraftRecovery(activeGraph.resume.id, targetBranchId, {
        baseCommitId: draftBaseCommitId,
        expectedTargetHeadCommitId: activeGraph.headCommit.id,
        draftData: toApiUpdateResumeInput(draftResume, baseSnap),
        message: payload.message,
        category: payload.category,
        resolutions: payload.resolutions,
      });

      // Clear draft ONLY after backend commits 201 Created!
      clearUnsavedDraft(user.id, activeGraph.resume.id, targetBranchId);
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        targetBranchId
      );
      applyGraphToWorkspace(graph, user.id, { history, keepView: true });
      setIsDraftRecoveryModalOpen(false);
      setWorkspaceStatusMsg(
        `Reconciled outdated draft and committed "${payload.message}" onto "${graph.activeBranch.name}" (${graph.headCommit.id.slice(0, 8)}).`
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleEnsureCommitLoaded = useCallback(
    async (commitId: string): Promise<ResumeData | null> => {
      if (!activeGraph) return null;
      if (loadedCommitSnapshots[commitId]) {
        return loadedCommitSnapshots[commitId];
      }
      const commit = await resumeApi.getCommit(activeGraph.resume.id, commitId);
      const uiData = fromApiSnapshotToUiResumeData(commit.snapshot, {
        resumeId: activeGraph.resume.id,
        branchId: commit.branchId ?? activeGraph.activeBranch.id,
        versionId: commit.id,
      });
      setLoadedCommitSnapshots((prev) => {
        const next = { ...prev, [commitId]: uiData };
        if (historyGraph) {
          setVersions(
            fromApiHistoryToVersions(
              historyGraph,
              commit.snapshot.personalInfo.fullName,
              uiData,
              next
            )
          );
        }
        return next;
      });
      return uiData;
    },
    [activeGraph, historyGraph, loadedCommitSnapshots]
  );

  const handleCheckoutCommitToDraft = async (commitId: string) => {
    if (!user || !activeGraph) return;
    setIsMutating(true);
    setWorkspaceError(null);
    try {
      const snapshotUi = await handleEnsureCommitLoaded(commitId);
      if (snapshotUi) {
        setDraftResume(JSON.parse(JSON.stringify(snapshotUi)) as ResumeData);
        setActiveView('editor');
        setWorkspaceStatusMsg(
          `Loaded commit ${commitId.slice(0, 8)} into working draft on "${activeGraph.activeBranch.name}". Commit to persist or Discard to revert.`
        );
      }
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Failed to load commit snapshot.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleRestoreCommit = async (commitId: string) => {
    if (!user || !activeGraph) return;
    setIsMutating(true);
    setWorkspaceError(null);
    try {
      const targetBranchId = activeGraph.activeBranch.id;
      await resumeApi.restoreCommit(activeGraph.resume.id, targetBranchId, commitId, {
        expectedHeadCommitId: activeGraph.headCommit.id,
        message: `Restore snapshot ${commitId.slice(0, 8)}`,
      });
      clearUnsavedDraft(user.id, activeGraph.resume.id, targetBranchId);
      const { graph, history } = await fetchResumeWithHistory(
        activeGraph.resume.id,
        user.id,
        targetBranchId
      );
      applyGraphToWorkspace(graph, user.id, { history, keepView: true });
      setWorkspaceStatusMsg(
        `Restored commit ${commitId.slice(0, 8)} as new commit on "${graph.activeBranch.name}".`
      );
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Failed to restore commit snapshot.'
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleLoadServerDiff = useCallback(
    async (fromCommitId: string, toCommitId: string): Promise<SemanticDiffResult> => {
      if (!activeGraph) {
        throw new Error('No active resume selected.');
      }
      const apiDiff = await resumeApi.diffCommits(activeGraph.resume.id, fromCommitId, toCommitId);
      return fromApiStructuralDiff(apiDiff);
    },
    [activeGraph]
  );

  const handleOpenVersionTree = async () => {
    if (!activeGraph) return;
    try {
      const freshHistory = await resumeApi.getHistory(activeGraph.resume.id);
      setHistoryGraph(freshHistory);
      if (savedResumeData) {
        setVersions(
          fromApiHistoryToVersions(
            freshHistory,
            savedResumeData.profile.fullName,
            savedResumeData,
            loadedCommitSnapshots
          )
        );
      }
    } catch {
      // Keep existing versions list if transient failure occurs
    }
    setIsVersionTreeOpen(true);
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

      const [refreshedList, history] = await Promise.all([
        resumeApi.listResumes(),
        resumeApi.getHistory(createdGraph.resume.id).catch(() => null),
      ]);
      setResumeList(refreshedList);
      applyGraphToWorkspace(createdGraph, user.id, { history });
    setWorkspaceStatusMsg(`Created "${createdGraph.resume.title}" in PostgreSQL.`);

    try {
      const confettiMod = await import('canvas-confetti');
      confettiMod.default({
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
    importAbortRef.current?.abort();
    const controller = new AbortController();
    importAbortRef.current = controller;

    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    setImportReviewState({ status: 'parsing', fileName: file.name });

    try {
      const preview = await resumeApi.previewResumeImport(file, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setImportReviewState({ status: 'parsed', preview });
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return;
      }
      if (err instanceof ApiError) {
        const details = (err.details ?? {}) as {
          extractionSucceeded?: boolean;
          extractedText?: string;
          pageCount?: number;
        };
        if (details.extractionSucceeded && typeof details.extractedText === 'string') {
          setImportReviewState({
            status: 'ai_failed_extracted',
            fileName: file.name,
            extractedText: details.extractedText,
            pageCount: details.pageCount,
            errorCode: err.code,
            errorMessage: err.message,
          });
          return;
        }
      }
      setImportReviewState({
        status: 'error',
        fileName: file.name,
        errorMessage:
          err instanceof ApiError
            ? err.message
            : 'Failed to extract and preview resume document.',
      });
    }
  };

  const handleCancelImportReview = () => {
    importAbortRef.current?.abort();
    importAbortRef.current = null;
    setImportReviewState({ status: 'closed' });
  };

  const handleRetryImportStructuring = async (extractedText: string, fileName: string) => {
    const structured = await resumeApi.structureResumeText(extractedText);
    const candidateName = structured.personalInfo.fullName?.trim();
    setImportReviewState({
      status: 'parsed',
      preview: {
        fileName,
        mimeType: 'text/plain',
        characterCount: extractedText.length,
        extractedText,
        suggestedTitle: candidateName ? `${candidateName} Resume` : 'Untitled Resume',
        draft: structured,
        unmappedLines: [],
        warnings: [],
      },
    });
  };

  const handleConfirmImportReview = async (
    payload: ApiCreateResumeRequest,
    idempotencyKey: string
  ) => {
    if (!user) return;
    setIsMutating(true);
    setWorkspaceError(null);
    setWorkspaceStatusMsg(null);
    try {
      const createdGraph = await resumeApi.createResume(payload, { idempotencyKey });
      const [refreshedList, history] = await Promise.all([
        resumeApi.listResumes(),
        resumeApi.getHistory(createdGraph.resume.id).catch(() => null),
      ]);
      setResumeList(refreshedList);
      applyGraphToWorkspace(createdGraph, user.id, { history });
      setImportReviewState({ status: 'closed' });
      setWorkspaceStatusMsg(`Imported "${createdGraph.resume.title}" into PostgreSQL.`);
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

    const validationErrors = validateResumeForPersistence(draftResume);
    if (validationErrors.length > 0) {
      setWorkspaceError(validationErrors.join(' '));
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
      const [refreshedList, history] = await Promise.all([
        resumeApi.listResumes(),
        resumeApi.getHistory(created.resume.id).catch(() => null),
      ]);
      setResumeList(refreshedList);
      applyGraphToWorkspace(created, user.id, { history });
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
    setHasUnknownDraftBase(false);
    setDraftBaseCommitId(activeGraph.headCommit.id);
    setDraftBaseSnapshot(activeGraph.headCommit.snapshot);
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
        const { graph: nextGraph, history } = await fetchResumeWithHistory(
          remaining[0].id,
          user.id
        );
        applyGraphToWorkspace(nextGraph, user.id, { history });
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

  const handleRequestLogout = useCallback(
    (mode: 'single' | 'all') => {
      if (!user) return;
      if (hasUncommittedChanges || hasAnyUserDrafts(user.id)) {
        setLogoutConfirmMode(mode);
        return;
      }
      if (mode === 'all') {
        void logoutAll({ clearLocalDrafts: false });
      } else {
        void logout({ clearLocalDrafts: false });
      }
    },
    [hasUncommittedChanges, logout, logoutAll, user]
  );

  const handleConfirmLogout = useCallback(
    (clearLocalDrafts: boolean) => {
      const mode = logoutConfirmMode;
      setLogoutConfirmMode(null);
      if (mode === 'all') {
        void logoutAll({ clearLocalDrafts });
      } else if (mode === 'single') {
        void logout({ clearLocalDrafts });
      }
    },
    [logout, logoutAll, logoutConfirmMode]
  );

  useAccessibleModal(isSaveAsNewModalOpen, () => setIsSaveAsNewModalOpen(false), saveAsNewModalRef);
  useAccessibleModal(logoutConfirmMode !== null, () => setLogoutConfirmMode(null), logoutModalRef);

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

  // 1b. Authenticated Workspace Load Failure (e.g. backend temporarily unreachable at boot)
  if (authStatus === 'authenticated' && user && !activeGraph && appMode === 'landing' && workspaceError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F4F1EA] text-[#121212] p-6">
        <div
          role="alert"
          className="max-w-md w-full bg-[#FAF8F5] border-2 border-[#121212] shadow-[8px_8px_0px_0px_#121212] p-6 space-y-4"
        >
          <div className="flex items-center gap-2.5 text-[#991B1B]">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <h2 className="font-serif-display text-xl font-bold italic">
              Unable to Connect to Workspace
            </h2>
          </div>
          <p className="text-xs text-[#121212]/80 leading-relaxed">
            {workspaceError} Any unsaved local edits cached in this browser remain intact.
          </p>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => void logout({ clearLocalDrafts: false })}
              className="px-3.5 py-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
            >
              Sign Out (Keep Drafts)
            </button>
            <button
              type="button"
              onClick={() => void loadAuthenticatedWorkspace(user.id)}
              className="px-4 py-2 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] border border-[#121212] text-xs font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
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
          authNotice={authNotice}
          onDismissNotice={clearNotice}
          onReturnToWorkspace={() =>
            setAppMode(activeGraph ? 'workspace' : 'onboarding')
          }
          onOpenAuth={openAuthModal}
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

        <Suspense fallback={null}>
          <ImportReviewModal
            state={importReviewState}
            isSubmitting={isMutating}
            onClose={handleCancelImportReview}
            onRetryStructuring={handleRetryImportStructuring}
            onConfirmImport={handleConfirmImportReview}
          />
        </Suspense>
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

        <Suspense fallback={<WorkspaceLazyFallback label="Loading setup wizard..." />}>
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
        </Suspense>

        <Suspense fallback={null}>
          <ImportReviewModal
            state={importReviewState}
            isSubmitting={isMutating}
            onClose={handleCancelImportReview}
            onRetryStructuring={handleRetryImportStructuring}
            onConfirmImport={handleConfirmImportReview}
          />
        </Suspense>
      </div>
    );
  }

  const currentBranch =
    branches.find((b) => b.id === activeGraph.activeBranch.id) ??
    branches[0] ?? {
      id: activeGraph.activeBranch.id,
      name: activeGraph.activeBranch.name,
      displayName: activeGraph.activeBranch.displayName,
      color: activeGraph.activeBranch.color,
      description: activeGraph.activeBranch.description,
      targetRole: activeGraph.resume.title,
      headVersionId: activeGraph.headCommit.id,
      createdAt: activeGraph.activeBranch.createdAt,
    };

  const currentVersion =
    versions.find((v) => v.id === activeGraph.headCommit.id) ??
    versions[0] ?? {
      id: activeGraph.headCommit.id,
      branchId: activeGraph.activeBranch.id,
      parentVersionIds: activeGraph.headCommit.parentCommitIds,
      timestamp: activeGraph.headCommit.createdAt,
      author: user.fullName,
      commitMessage: activeGraph.headCommit.message,
      changeSummary: [],
      changeCategory: activeGraph.headCommit.category,
      resumeData: savedResumeData,
    };

  // 4. Protected Main Workspace (PostgreSQL-backed)
  return (
    <div className="min-h-screen flex flex-col bg-[#F4F1EA] text-[#121212] font-sans selection:bg-[#121212] selection:text-[#F4F1EA] print-flow-root">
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
        onLogout={() => handleRequestLogout('single')}
        onLogoutAll={() => handleRequestLogout('all')}
        isBusy={isMutating}
        branches={branches}
        currentBranch={currentBranch}
        currentVersion={currentVersion}
        totalCommitsCount={versions.length}
        onSelectBranch={(branchId) => {
          void handleSelectBranch(branchId);
        }}
        onOpenBranchManager={() => handleOpenBranchManager()}
        onOpenCommitModal={() => openCommitModal('feat')}
        onOpenVersionTree={() => {
          void handleOpenVersionTree();
        }}
        onOpenMergeModal={() => setIsMergeModalOpen(true)}
        onOpenJdModal={() => setIsJdModalOpen(true)}
        onOpenAnalytics={() => setActiveView('analytics')}
        onOpenTracker={() => setActiveView('tracker')}
        onOpenOnboardingWizard={() => setAppMode('onboarding')}
        onNavigateLanding={() => setAppMode('landing')}
        activeView={activeView}
        setActiveView={setActiveView}
        hasUncommittedChanges={hasUncommittedChanges}
      />

      {/* Explicit Saved PostgreSQL Data vs Unsaved Draft Status Bar */}
      <div className="no-print print:hidden border-b border-[#121212] bg-[#FAF8F5] px-4 md:px-8 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="font-sans font-bold uppercase tracking-[0.15em] text-[10px] text-[#121212]/60">
            PostgreSQL Record:
          </span>
          <span className="font-serif-display font-bold italic text-sm text-[#121212]">
            {activeGraph.resume.title}
          </span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 border border-[#121212]/30 bg-[#F4F1EA] text-[#121212]">
            {currentBranch.name}@{currentVersion.id.slice(0, 8)}
          </span>
          {hasUnknownDraftBase ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FEF2F2] border border-[#991B1B] text-[#991B1B] font-mono text-[10px] font-bold">
              <AlertCircle className="w-3 h-3" />
              UNSAVED LOCAL DRAFT (UNKNOWN BASE — {currentBranch.name})
            </span>
          ) : isDraftBaseOutdated ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FEF2F2] border border-[#991B1B] text-[#991B1B] font-mono text-[10px] font-bold">
              <GitMerge className="w-3 h-3" />
              OUTDATED DRAFT BASE ({draftBaseCommitId?.slice(0, 8)} → HEAD {currentVersion.id.slice(0, 8)})
            </span>
          ) : hasUncommittedChanges ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FFF8E6] border border-[#946B12] text-[#946B12] font-mono text-[10px] font-bold">
              <Clock className="w-3 h-3" />
              UNSAVED LOCAL DRAFT ({currentBranch.name})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#ECFDF5] border border-[#264634] text-[#264634] font-mono text-[10px] font-bold">
              <CheckCircle2 className="w-3 h-3" />
              SYNCED WITH POSTGRESQL
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {hasUnknownDraftBase ? (
            <>
              <button
                type="button"
                disabled={isMutating}
                onClick={openSaveAsNewModal}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#264634] hover:bg-[#1b3225] text-[#F4F1EA] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>Create New Resume from Draft</span>
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={handleDiscardDraft}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Discard Draft</span>
              </button>
            </>
          ) : isDraftBaseOutdated ? (
            <>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => setIsDraftRecoveryModalOpen(true)}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#1B4965] hover:bg-[#14374d] text-[#F4F1EA] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <GitMerge className="w-3 h-3" />
                <span>Reconcile & Commit (3-Way)</span>
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => handleOpenBranchManager(draftBaseCommitId ?? currentVersion.id)}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <GitBranch className="w-3 h-3" />
                <span>Fork Branch from Base</span>
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={handleDiscardDraft}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Discard Draft</span>
              </button>
            </>
          ) : hasUncommittedChanges && (
            <>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => openCommitModal('feat')}
                className="flex items-center gap-1 px-2.5 py-1 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <GitCommit className="w-3 h-3" />
                <span>Commit to {currentBranch.name}</span>
              </button>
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

      {draftStorageWarning && (
        <div
          role="alert"
          className="no-print print:hidden border-b border-[#946B12] bg-[#FFFBEB] px-4 md:px-8 py-2 text-xs text-[#78350F] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 text-[#946B12]" />
            <span>{draftStorageWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => openCommitModal('feat')}
            className="px-2.5 py-1 bg-[#121212] text-[#F4F1EA] font-sans font-bold text-[10px] uppercase tracking-wider shrink-0 cursor-pointer"
          >
            Commit Now
          </button>
        </div>
      )}

      {workspaceError && (
        <div
          role="alert"
          className="no-print print:hidden border-b border-[#991B1B] bg-[#FEF2F2] px-4 md:px-8 py-2 text-xs text-[#991B1B] flex items-center justify-between"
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
          className="no-print print:hidden border-b border-[#264634]/30 bg-[#ECFDF5] px-4 md:px-8 py-1.5 text-xs text-[#264634] flex items-center justify-between"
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
      <main
        className={`flex-1 flex flex-col overflow-hidden print-flow-root ${
          inspectedSubmission ? 'no-print print:hidden' : ''
        }`}
      >
        {activeView === 'editor' && (
          <ResumeEditor
            resumeData={draftResume}
            onChange={setDraftResume}
            onOpenJdOptimizer={() => setIsJdModalOpen(true)}
          />
        )}

        {activeView === 'preview' && (
          <ResumePreview
            resumeId={activeGraph.resume.id}
            branchName={currentBranch.name}
            draftResumeData={draftResume}
            draftBaseCommitId={draftBaseCommitId}
            hasUnknownDraftBase={hasUnknownDraftBase}
            hasUncommittedChanges={hasUncommittedChanges}
            headCommit={activeGraph.headCommit}
            versions={versions}
            onFetchCommitSnapshot={async (commitId, signal): Promise<ApiCommitEntity> =>
              resumeApi.getCommit(activeGraph.resume.id, commitId, { signal })
            }
          />
        )}

        {activeView === 'diff' && (
          <Suspense fallback={<WorkspaceLazyFallback label="Loading semantic diff viewer..." />}>
            <SemanticDiffViewer
              versions={versions}
              branches={branches}
              currentVersion={currentVersion}
              draftResumeData={draftResume}
              hasUncommittedChanges={hasUncommittedChanges}
              initialFromVersionId={diffFromCommitId}
              initialToVersionId={diffToCommitId}
              onLoadCommitDiff={handleLoadServerDiff}
            />
          </Suspense>
        )}

        {activeView === 'tracker' && (
          <Suspense fallback={<WorkspaceLazyFallback label="Loading application ledger..." />}>
            <ApplicationTracker
              resumeId={activeGraph.resume.id}
              branches={branches}
              versions={versions}
              activeBranchId={currentBranch.id}
              activeHeadCommitId={currentVersion.id}
              hasUncommittedChanges={hasUncommittedChanges}
              hasUnknownDraftBase={hasUnknownDraftBase}
              applications={applications}
              isLoadingList={isLoadingApplications}
              listError={applicationsError}
              onRefreshList={async () => {
                await loadApplicationsForResume(activeGraph.resume.id);
              }}
              onLoadApplicationDetail={async (appId, signal): Promise<ApiJobApplicationDetail> =>
                resumeApi.getApplication(activeGraph.resume.id, appId, { signal })
              }
              onFetchCompatibleAnalyses={async (
                commitId,
                signal
              ): Promise<ApiCompatibleJdAnalysis[]> =>
                resumeApi.listCompatibleAnalysesForCommit(activeGraph.resume.id, commitId, {
                  signal,
                })
              }
              onCreateApplication={async (
                request: ApiCreateApplicationRequest,
                idempotencyKey: string
              ): Promise<ApiJobApplicationDetail> => {
                const targetResumeId = activeGraph.resume.id;
                const created = await resumeApi.createApplication(targetResumeId, request, {
                  idempotencyKey,
                });
                if (activeResumeIdRef.current === targetResumeId) {
                  setApplications((prev) => [
                    created,
                    ...prev.filter((item) => item.id !== created.id),
                  ]);
                }
                return created;
              }}
              onUpdateApplication={async (
                applicationId: string,
                request: ApiUpdateApplicationRequest
              ): Promise<ApiJobApplicationDetail> => {
                const targetResumeId = activeGraph.resume.id;
                const updated = await resumeApi.updateApplication(
                  targetResumeId,
                  applicationId,
                  request
                );
                if (activeResumeIdRef.current === targetResumeId) {
                  setApplications((prev) =>
                    prev.map((item) => (item.id === updated.id ? updated : item))
                  );
                }
                return updated;
              }}
              onTransitionApplication={async (
                applicationId: string,
                request: ApiTransitionApplicationRequest
              ): Promise<ApiJobApplicationDetail> => {
                const targetResumeId = activeGraph.resume.id;
                const updated = await resumeApi.transitionApplication(
                  targetResumeId,
                  applicationId,
                  request
                );
                if (activeResumeIdRef.current === targetResumeId) {
                  setApplications((prev) =>
                    prev.map((item) => (item.id === updated.id ? updated : item))
                  );
                }
                return updated;
              }}
              onDeleteApplication={async (applicationId: string, expectedVersion: number) => {
                const targetResumeId = activeGraph.resume.id;
                await resumeApi.deleteApplication(targetResumeId, applicationId, expectedVersion);
                if (activeResumeIdRef.current === targetResumeId) {
                  setApplications((prev) => prev.filter((item) => item.id !== applicationId));
                  setInspectedSubmission((prev) =>
                    prev?.id === applicationId ? null : prev
                  );
                }
              }}
              onInspectSubmittedResume={(app) => {
                setInspectedSubmission(app);
              }}
              onRequestCommitDraftFirst={() => {
                openCommitModal('feat');
              }}
            />
          </Suspense>
        )}

        {activeView === 'analytics' && (
          <Suspense fallback={<WorkspaceLazyFallback label="Loading empirical analytics..." />}>
            <AnalyticsDashboard
              report={analyticsReport}
              isLoading={isLoadingAnalytics}
              error={analyticsError}
              onRefresh={async () => {
                await loadAnalyticsForResume(activeGraph.resume.id);
              }}
            />
          </Suspense>
        )}
      </main>

      <div className="no-print print:hidden">
        <RobotCompanion
          userName={user.fullName}
          currentView={activeView}
          activeBranch={currentBranch.name}
          onOpenJdModal={() => setIsJdModalOpen(true)}
          onOpenCommitModal={() => openCommitModal('feat')}
          onOpenBranchManager={() => handleOpenBranchManager()}
          onOpenOnboarding={() => setAppMode('onboarding')}
          onNavigateLanding={() => setAppMode('landing')}
        />
      </div>

      <Suspense fallback={null}>
        {isCommitModalOpen && (
          <CommitModal
            isOpen={isCommitModalOpen}
            onClose={() => setIsCommitModalOpen(false)}
            authorName={user.fullName}
            currentBranch={currentBranch}
            headVersion={currentVersion}
            draftResumeData={draftResume}
            isCommitting={isMutating}
            error={commitModalError}
            staleHeadInfo={staleHeadInfo}
            initialCategory={commitDefaultCategory}
            onRefreshHead={handleRefreshStaleHead}
            onForkFromBase={(baseCommitId) => {
              handleOpenBranchManager(baseCommitId);
            }}
            onCommit={handleConfirmCommit}
          />
        )}

        {isBranchModalOpen && (
          <BranchManagerModal
            isOpen={isBranchModalOpen}
            onClose={() => setIsBranchModalOpen(false)}
            branches={branches}
            currentBranchId={currentBranch.id}
            versions={versions}
            initialSourceCommitId={forkSourceCommitId}
            isSubmitting={isMutating}
            error={branchModalError}
            onSelectBranch={handleSelectBranch}
            onCreateBranch={handleCreateBranch}
          />
        )}

        {isVersionTreeOpen && (
          <VersionTreeModal
            isOpen={isVersionTreeOpen}
            onClose={() => setIsVersionTreeOpen(false)}
            versions={versions}
            branches={branches}
            currentBranchId={currentBranch.id}
            currentBranchName={currentBranch.name}
            currentVersionId={currentVersion.id}
            hasUncommittedChanges={hasUncommittedChanges}
            isMutating={isMutating}
            onSelectCommit={async (commitId) => {
              await handleEnsureCommitLoaded(commitId);
            }}
            onCheckoutToDraft={handleCheckoutCommitToDraft}
            onRestoreToCommit={handleRestoreCommit}
            onCompareWithVersion={(commitId) => {
              setDiffFromCommitId(commitId);
              setDiffToCommitId(currentVersion.id);
              setActiveView('diff');
            }}
            onCreateBranchFromVersion={(commitId) => {
              handleOpenBranchManager(commitId);
            }}
          />
        )}

        {isMergeModalOpen && (
          <SemanticMergeModal
            isOpen={isMergeModalOpen}
            onClose={() => setIsMergeModalOpen(false)}
            branches={branches}
            currentBranch={currentBranch}
            targetBranchDraftBaseCommitId={
              hasUncommittedChanges && !hasUnknownDraftBase
                ? (draftBaseCommitId ?? currentVersion.id)
                : undefined
            }
            onLoadPreview={handleLoadMergePreview}
            onExecuteMerge={handleExecuteMerge}
            onReloadWorkspaceHeads={handleReloadWorkspaceHeads}
          />
        )}

        {isDraftRecoveryModalOpen && (
          <DraftRecoveryModal
            isOpen={isDraftRecoveryModalOpen}
            onClose={() => setIsDraftRecoveryModalOpen(false)}
            branchName={currentBranch.name}
            baseCommitId={draftBaseCommitId ?? currentVersion.id}
            targetHeadCommitId={currentVersion.id}
            onLoadPreview={handleLoadDraftRecoveryPreview}
            onCommitRecovery={handleCommitDraftRecovery}
            onRefreshTargetHead={handleReloadWorkspaceHeads}
          />
        )}
      </Suspense>

      {isSaveAsNewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/75 backdrop-blur-sm animate-fadeIn"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-new-resume-title"
        >
          <form
            ref={saveAsNewModalRef}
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

      {logoutConfirmMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/75 backdrop-blur-sm animate-fadeIn"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-confirm-title"
        >
          <div
            ref={logoutModalRef}
            tabIndex={-1}
            className="bg-[#FAF8F5] border-2 border-[#121212] w-full max-w-lg p-6 shadow-[8px_8px_0px_0px_#121212] space-y-4"
          >
            <div className="flex items-center gap-2.5 border-b border-[#121212]/20 pb-3">
              {logoutConfirmMode === 'all' ? (
                <ShieldOff className="w-5 h-5 text-[#991B1B]" />
              ) : (
                <LogOut className="w-5 h-5 text-[#121212]" />
              )}
              <h3
                id="logout-confirm-title"
                className="font-serif-display font-bold text-lg italic text-[#121212]"
              >
                {logoutConfirmMode === 'all'
                  ? 'Sign Out All Devices — Unsaved Draft Protection'
                  : 'Sign Out — Unsaved Draft Protection'}
              </h3>
            </div>
            <p className="font-editorial-body text-xs text-[#121212]/85 leading-relaxed">
              {hasUncommittedChanges
                ? 'You have uncommitted edits in the active workspace.'
                : 'You have locally cached unsaved drafts in this browser.'}{' '}
              Choose whether to preserve your local drafts in this browser for your next sign-in or erase them for shared-device privacy.
            </p>
            <div className="flex flex-col sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLogoutConfirmMode(null)}
                className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleConfirmLogout(false)}
                className="px-3.5 py-2 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] border border-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
              >
                Sign Out &amp; Keep Drafts
              </button>
              <button
                type="button"
                onClick={() => handleConfirmLogout(true)}
                className="px-3.5 py-2 bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border border-[#991B1B] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
              >
                Sign Out &amp; Erase Drafts
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {isJdModalOpen && (
          <JdOptimizerModal
            isOpen={isJdModalOpen}
            onClose={() => setIsJdModalOpen(false)}
            resumeId={activeGraph.resume.id}
            branchId={currentBranch.id}
            branchName={currentBranch.name}
            headCommitId={currentVersion.id}
            draftBaseCommitId={draftBaseCommitId}
            hasUncommittedChanges={hasUncommittedChanges}
            isDraftBaseOutdated={isDraftBaseOutdated}
            hasUnknownDraftBase={hasUnknownDraftBase}
            resumeData={draftResume}
            onApplyDraft={(updatedDraft, ctx) => {
              if (
                activeGraph.resume.id !== ctx.resumeId ||
                activeGraph.activeBranch.id !== ctx.branchId
              ) {
                return;
              }
              setDraftResume(updatedDraft);
              setWorkspaceStatusMsg(ctx.appliedNote);
            }}
            onOpenAiOptCommit={() => openCommitModal('ai-opt')}
          />
        )}

        <ImportReviewModal
          state={importReviewState}
          isSubmitting={isMutating}
          onClose={handleCancelImportReview}
          onRetryStructuring={handleRetryImportStructuring}
          onConfirmImport={handleConfirmImportReview}
        />

        {inspectedSubmission && (
          <SubmittedResumeModal
            resumeId={activeGraph.resume.id}
            application={inspectedSubmission}
            fallbackDraftData={draftResume}
            onFetchCommitSnapshot={async (commitId, signal): Promise<ApiCommitEntity> =>
              resumeApi.getCommit(activeGraph.resume.id, commitId, { signal })
            }
            onClose={() => setInspectedSubmission(null)}
          />
        )}
      </Suspense>
    </div>
  );
}

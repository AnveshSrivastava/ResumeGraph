import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Briefcase,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  ExternalLink,
  FileCheck2,
  GitBranch,
  GitCommit,
  History,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ApiApplicationStatus,
  ApiCompatibleJdAnalysis,
  ApiCreateApplicationRequest,
  ApiJobApplicationDetail,
  ApiJobApplicationSummary,
  ApiTransitionApplicationRequest,
  ApiUpdateApplicationRequest,
} from '../types/api';
import type { ResumeBranch, ResumeVersion } from '../types/resume';
import { ApiError } from '../services/apiClient';
import { sanitizeExternalUrl } from '../utils/resumeExport';
import {
  formatStatusLabel,
  getReachableCommitsForBranch,
  getTodayUtcDate,
  PIPELINE_STATUS_COLUMNS,
  STATUS_META_MAP,
} from './tracker/trackerHelpers';

interface ApplicationTrackerProps {
  resumeId: string;
  branches: ResumeBranch[];
  versions: ResumeVersion[];
  activeBranchId: string;
  activeHeadCommitId: string;
  hasUncommittedChanges: boolean;
  hasUnknownDraftBase: boolean;
  applications: ApiJobApplicationSummary[];
  isLoadingList: boolean;
  listError: string | null;
  onRefreshList: () => Promise<void>;
  onLoadApplicationDetail: (
    applicationId: string,
    signal?: AbortSignal
  ) => Promise<ApiJobApplicationDetail>;
  onFetchCompatibleAnalyses: (
    commitId: string,
    signal?: AbortSignal
  ) => Promise<ApiCompatibleJdAnalysis[]>;
  onCreateApplication: (
    request: ApiCreateApplicationRequest,
    idempotencyKey: string
  ) => Promise<ApiJobApplicationDetail>;
  onUpdateApplication: (
    applicationId: string,
    request: ApiUpdateApplicationRequest
  ) => Promise<ApiJobApplicationDetail>;
  onTransitionApplication: (
    applicationId: string,
    request: ApiTransitionApplicationRequest
  ) => Promise<ApiJobApplicationDetail>;
  onDeleteApplication: (applicationId: string, expectedVersion: number) => Promise<void>;
  onInspectSubmittedResume: (app: ApiJobApplicationSummary) => void;
  onRequestCommitDraftFirst: () => void;
}

function makeClientIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `app-${crypto.randomUUID()}`;
  }
  return `app-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const SUBMITTED_PIPELINE_OPTIONS: ApiApplicationStatus[] = [
  'applied',
  'screening',
  'online_assessment',
  'interview',
  'offer',
  'accepted',
  'rejected',
  'withdrawn',
];

export const ApplicationTracker: React.FC<ApplicationTrackerProps> = ({
  resumeId,
  branches,
  versions,
  activeBranchId,
  activeHeadCommitId,
  hasUncommittedChanges,
  hasUnknownDraftBase,
  applications,
  isLoadingList,
  listError,
  onRefreshList,
  onLoadApplicationDetail,
  onFetchCompatibleAnalyses,
  onCreateApplication,
  onUpdateApplication,
  onTransitionApplication,
  onDeleteApplication,
  onInspectSubmittedResume,
  onRequestCommitDraftFirst,
}) => {
  const [viewMode, setViewMode] = React.useState<'board' | 'list'>('board');

  // Create modal state
  const [showCreateModal, setShowCreateModal] = React.useState(false);
  const [createMode, setCreateMode] = React.useState<'saved' | 'applied'>('saved');
  const [company, setCompany] = React.useState('');
  const [jobTitle, setJobTitle] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [salaryRange, setSalaryRange] = React.useState('');
  const [jobUrl, setJobUrl] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [appliedDate, setAppliedDate] = React.useState(getTodayUtcDate());
  const [createBranchId, setCreateBranchId] = React.useState<string>(activeBranchId || '');
  const [createCommitId, setCreateCommitId] = React.useState<string>(activeHeadCommitId || '');
  const [createJdAnalysisId, setCreateJdAnalysisId] = React.useState<string>('');
  const [createCompatibleAnalyses, setCreateCompatibleAnalyses] = React.useState<
    ApiCompatibleJdAnalysis[]
  >([]);
  const [loadingCreateAnalyses, setLoadingCreateAnalyses] = React.useState(false);
  const [createConfirmPending, setCreateConfirmPending] = React.useState(false);
  const [createIdempotencyKey, setCreateIdempotencyKey] = React.useState(makeClientIdempotencyKey);
  const [isCreating, setIsCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  // Selected detail drawer state
  const [selectedDetail, setSelectedDetail] = React.useState<ApiJobApplicationDetail | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);
  const [detailBusy, setDetailBusy] = React.useState(false);
  const [staleWarning, setStaleWarning] = React.useState<{
    message: string;
    latestVersion: number;
    latestStatus: string;
    pendingAction: 'metadata' | 'transition' | 'delete';
  } | null>(null);

  // Detail Metadata Form State
  const [editCompany, setEditCompany] = React.useState('');
  const [editJobTitle, setEditJobTitle] = React.useState('');
  const [editLocation, setEditLocation] = React.useState('');
  const [editSalaryRange, setEditSalaryRange] = React.useState('');
  const [editJobUrl, setEditJobUrl] = React.useState('');
  const [editNotes, setEditNotes] = React.useState('');
  const [editBranchId, setEditBranchId] = React.useState<string>('');
  const [editCommitId, setEditCommitId] = React.useState<string>('');
  const [editJdAnalysisId, setEditJdAnalysisId] = React.useState<string>('');
  const [detailCompatibleAnalyses, setDetailCompatibleAnalyses] = React.useState<
    ApiCompatibleJdAnalysis[]
  >([]);
  const [loadingDetailAnalyses, setLoadingDetailAnalyses] = React.useState(false);

  // Detail Transition & Correction Form State
  const [transitionToStatus, setTransitionToStatus] =
    React.useState<ApiApplicationStatus>('applied');
  const [transitionEventDate, setTransitionEventDate] = React.useState(getTodayUtcDate());
  const [transitionNote, setTransitionNote] = React.useState('');
  const [isCorrectionMode, setIsCorrectionMode] = React.useState(false);
  const [submitConfirmInDrawer, setSubmitConfirmInDrawer] = React.useState(false);
  const [deleteConfirmPending, setDeleteConfirmPending] = React.useState(false);

  const resumeContextRef = React.useRef(resumeId);
  resumeContextRef.current = resumeId;

  // Reset tracker transient UI completely on resume switch
  React.useEffect(() => {
    setShowCreateModal(false);
    setCreateConfirmPending(false);
    setCreateError(null);
    setSelectedDetail(null);
    setDetailError(null);
    setStaleWarning(null);
    setDeleteConfirmPending(false);
    setSubmitConfirmInDrawer(false);
    setCreateBranchId(activeBranchId || '');
    setCreateCommitId(activeHeadCommitId || '');
  }, [resumeId, activeBranchId, activeHeadCommitId]);

  const reachableCreateCommits = React.useMemo(
    () => getReachableCommitsForBranch(createBranchId || null, branches, versions),
    [createBranchId, branches, versions]
  );

  // Keep selected createCommitId valid for the chosen branch ancestry
  React.useEffect(() => {
    if (!showCreateModal) return;
    if (createCommitId && reachableCreateCommits.some((c) => c.id === createCommitId)) {
      return;
    }
    const branchObj = branches.find((b) => b.id === createBranchId);
    const defaultCommit = branchObj?.headVersionId || reachableCreateCommits[0]?.id || '';
    setCreateCommitId(defaultCommit);
  }, [showCreateModal, createBranchId, createCommitId, reachableCreateCommits, branches]);

  // Fetch compatible JD analyses for selected commit in Create Modal
  React.useEffect(() => {
    if (!showCreateModal || !createCommitId) {
      setCreateCompatibleAnalyses([]);
      setCreateJdAnalysisId('');
      return;
    }
    const controller = new AbortController();
    const targetResumeId = resumeId;
    setLoadingCreateAnalyses(true);

    void onFetchCompatibleAnalyses(createCommitId, controller.signal)
      .then((list) => {
        if (controller.signal.aborted || resumeContextRef.current !== targetResumeId) return;
        setCreateCompatibleAnalyses(list);
        setCreateJdAnalysisId((prev) => (list.some((a) => a.id === prev) ? prev : ''));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCreateCompatibleAnalyses([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingCreateAnalyses(false);
        }
      });

    return () => controller.abort();
  }, [showCreateModal, createCommitId, resumeId, onFetchCompatibleAnalyses]);

  const reachableDetailCommits = React.useMemo(
    () => getReachableCommitsForBranch(editBranchId || null, branches, versions),
    [editBranchId, branches, versions]
  );

  React.useEffect(() => {
    if (!selectedDetail || selectedDetail.hasSubmitted) return;
    if (editCommitId && reachableDetailCommits.some((c) => c.id === editCommitId)) {
      return;
    }
    const branchObj = branches.find((b) => b.id === editBranchId);
    setEditCommitId(branchObj?.headVersionId || reachableDetailCommits[0]?.id || '');
  }, [selectedDetail, editBranchId, editCommitId, reachableDetailCommits, branches]);

  React.useEffect(() => {
    const commitTarget = selectedDetail?.hasSubmitted
      ? selectedDetail.commitId
      : editCommitId;
    if (!selectedDetail || !commitTarget) {
      setDetailCompatibleAnalyses([]);
      return;
    }
    const controller = new AbortController();
    const targetResumeId = resumeId;
    setLoadingDetailAnalyses(true);

    void onFetchCompatibleAnalyses(commitTarget, controller.signal)
      .then((list) => {
        if (controller.signal.aborted || resumeContextRef.current !== targetResumeId) return;
        setDetailCompatibleAnalyses(list);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDetailCompatibleAnalyses([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingDetailAnalyses(false);
        }
      });

    return () => controller.abort();
  }, [selectedDetail, editCommitId, resumeId, onFetchCompatibleAnalyses]);

  const hydrateDrawerForm = React.useCallback((detail: ApiJobApplicationDetail) => {
    setEditCompany(detail.company);
    setEditJobTitle(detail.jobTitle);
    setEditLocation(detail.location ?? '');
    setEditSalaryRange(detail.salaryRange ?? '');
    setEditJobUrl(detail.jobUrl ?? '');
    setEditNotes(detail.notes);
    setEditBranchId(detail.branchId ?? '');
    setEditCommitId(detail.commitId ?? '');
    setEditJdAnalysisId(detail.jdAnalysisId ?? '');
    setIsCorrectionMode(false);
    setSubmitConfirmInDrawer(false);
    setDeleteConfirmPending(false);
    if (!detail.hasSubmitted) {
      setTransitionToStatus('applied');
    } else if (detail.status === 'applied') {
      setTransitionToStatus('screening');
    } else {
      setTransitionToStatus(detail.status);
    }
  }, []);

  const handleOpenDetail = async (appId: string) => {
    const controller = new AbortController();
    const targetResumeId = resumeId;
    setIsLoadingDetail(true);
    setDetailError(null);
    setStaleWarning(null);
    try {
      const detail = await onLoadApplicationDetail(appId, controller.signal);
      if (resumeContextRef.current !== targetResumeId) return;
      setSelectedDetail(detail);
      hydrateDrawerForm(detail);
    } catch (err) {
      if (!controller.signal.aborted) {
        setDetailError(
          err instanceof Error ? err.message : 'Failed to load application details.'
        );
      }
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const openCreateModal = () => {
    setCompany('');
    setJobTitle('');
    setLocation('');
    setSalaryRange('');
    setJobUrl('');
    setNotes('');
    setAppliedDate(getTodayUtcDate());
    setCreateMode('saved');
    setCreateBranchId(activeBranchId || '');
    setCreateCommitId(activeHeadCommitId || '');
    setCreateJdAnalysisId('');
    setCreateConfirmPending(false);
    setCreateIdempotencyKey(makeClientIdempotencyKey());
    setCreateError(null);
    setShowCreateModal(true);
  };

  const executeCreate = async () => {
    const targetResumeId = resumeId;
    setIsCreating(true);
    setCreateError(null);
    try {
      const created = await onCreateApplication(
        {
          company: company.trim(),
          jobTitle: jobTitle.trim(),
          location: location.trim() || null,
          salaryRange: salaryRange.trim() || null,
          jobUrl: jobUrl.trim() || null,
          notes: notes.trim(),
          status: createMode,
          branchId: createBranchId || null,
          commitId: createCommitId || null,
          jdAnalysisId: createJdAnalysisId || null,
          ...(createMode === 'applied' ? { appliedDate } : {}),
        },
        createIdempotencyKey
      );
      if (resumeContextRef.current !== targetResumeId) return;
      setShowCreateModal(false);
      setCreateConfirmPending(false);
      setSelectedDetail(created);
      hydrateDrawerForm(created);
    } catch (err) {
      if (resumeContextRef.current === targetResumeId) {
        setCreateError(
          err instanceof Error ? err.message : 'Failed to save job application.'
        );
      }
    } finally {
      setIsCreating(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim() || !jobTitle.trim()) return;
    if (createMode === 'applied') {
      if (!createCommitId) {
        setCreateError('Select an immutable resume commit before submitting.');
        return;
      }
      if (!createConfirmPending) {
        setCreateConfirmPending(true);
        return;
      }
    }
    await executeCreate();
  };

  const handleStaleError = async (
    err: unknown,
    applicationId: string,
    pendingAction: 'metadata' | 'transition' | 'delete'
  ): Promise<boolean> => {
    if (err instanceof ApiError && err.code === 'STALE_APPLICATION_VERSION') {
      try {
        const latest = await onLoadApplicationDetail(applicationId);
        if (resumeContextRef.current !== resumeId) return true;
        // Preserve user's unsaved form text/notes while updating base version & server summary
        setSelectedDetail(latest);
        setStaleWarning({
          message: `This record was updated elsewhere (now at version v${latest.version}, status "${formatStatusLabel(latest.status)}"). Your unsaved notes/edits were preserved — review the refreshed state below and click again to confirm.`,
          latestVersion: latest.version,
          latestStatus: latest.status,
          pendingAction,
        });
        setDeleteConfirmPending(false);
        setSubmitConfirmInDrawer(false);
      } catch {
        setDetailError(
          err.message || 'Concurrent update detected. Reload the tracker list before retrying.'
        );
      }
      return true;
    }
    return false;
  };

  const handleSaveMetadata = async () => {
    if (!selectedDetail) return;
    const targetResumeId = resumeId;
    setDetailBusy(true);
    setDetailError(null);
    try {
      const payload: ApiUpdateApplicationRequest = {
        expectedVersion: selectedDetail.version,
        company: editCompany.trim(),
        jobTitle: editJobTitle.trim(),
        location: editLocation.trim() || null,
        salaryRange: editSalaryRange.trim() || null,
        jobUrl: editJobUrl.trim() || null,
        notes: editNotes.trim(),
      };

      if (!selectedDetail.hasSubmitted) {
        payload.branchId = editBranchId || null;
        payload.commitId = editCommitId || null;
        payload.jdAnalysisId = editJdAnalysisId || null;
      } else if (
        !selectedDetail.jdEvaluatedSnapshotHash &&
        editJdAnalysisId
      ) {
        // Explicit retrospective analysis link after submission
        payload.jdAnalysisId = editJdAnalysisId;
      }

      const updated = await onUpdateApplication(selectedDetail.id, payload);
      if (resumeContextRef.current !== targetResumeId) return;
      setSelectedDetail(updated);
      hydrateDrawerForm(updated);
      setStaleWarning(null);
    } catch (err) {
      if (await handleStaleError(err, selectedDetail.id, 'metadata')) return;
      setDetailError(
        err instanceof Error ? err.message : 'Failed to update application.'
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const latestRawEvent =
    selectedDetail && selectedDetail.events.length > 0
      ? selectedDetail.events[selectedDetail.events.length - 1]
      : null;

  const canCorrectLatest = Boolean(
    latestRawEvent && latestRawEvent.eventType === 'stage_transition'
  );

  const handleRecordTransition = async () => {
    if (!selectedDetail) return;
    const submittingFromSaved =
      !selectedDetail.hasSubmitted && transitionToStatus === 'applied' && !isCorrectionMode;

    if (submittingFromSaved && !submitConfirmInDrawer) {
      if (!editCommitId) {
        setDetailError('Select a resume commit before confirming submission.');
        return;
      }
      setSubmitConfirmInDrawer(true);
      return;
    }

    const targetResumeId = resumeId;
    setDetailBusy(true);
    setDetailError(null);
    try {
      const req: ApiTransitionApplicationRequest = {
        expectedVersion: selectedDetail.version,
        toStatus: transitionToStatus,
        eventDate: transitionEventDate,
        note: transitionNote.trim(),
        ...(submittingFromSaved
          ? {
              appliedDate: transitionEventDate,
              branchId: editBranchId || null,
              commitId: editCommitId || null,
              jdAnalysisId: editJdAnalysisId || null,
            }
          : {}),
        ...(isCorrectionMode && latestRawEvent
          ? {
              isCorrection: true,
              correctsEventId: latestRawEvent.id,
            }
          : {}),
      };

      const updated = await onTransitionApplication(selectedDetail.id, req);
      if (resumeContextRef.current !== targetResumeId) return;
      setSelectedDetail(updated);
      hydrateDrawerForm(updated);
      setTransitionNote('');
      setStaleWarning(null);
      setSubmitConfirmInDrawer(false);
    } catch (err) {
      if (await handleStaleError(err, selectedDetail.id, 'transition')) return;
      setDetailError(
        err instanceof Error ? err.message : 'Failed to record stage transition.'
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!selectedDetail) return;
    const targetResumeId = resumeId;
    setDetailBusy(true);
    setDetailError(null);
    try {
      await onDeleteApplication(selectedDetail.id, selectedDetail.version);
      if (resumeContextRef.current !== targetResumeId) return;
      setSelectedDetail(null);
      setStaleWarning(null);
    } catch (err) {
      if (await handleStaleError(err, selectedDetail.id, 'delete')) return;
      setDetailError(
        err instanceof Error ? err.message : 'Failed to delete application.'
      );
    } finally {
      setDetailBusy(false);
    }
  };

  const selectedCreateCommit = versions.find((v) => v.id === createCommitId);
  const selectedCreateBranch = branches.find((b) => b.id === createBranchId);

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#F4F1EA] no-print print:hidden">
      {/* Tracker Header */}
      <div className="bg-[#F4F1EA] border-b border-[#121212] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
              LEDGER // SUBMISSION PROVENANCE
            </span>
            <h2 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
              Application Pipeline Ledger
            </h2>
            <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
              Track every opportunity with immutable commit attribution, timeline history, and verified JD alignment.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-[#FAF8F5] border border-[#121212] p-0.5 shadow-[2px_2px_0px_0px_#121212]">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`px-2.5 py-1 text-[10px] font-sans font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer ${
                viewMode === 'board'
                  ? 'bg-[#121212] text-[#F4F1EA]'
                  : 'text-[#121212]/70 hover:text-[#121212]'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-2.5 py-1 text-[10px] font-sans font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[#121212] text-[#F4F1EA]'
                  : 'text-[#121212]/70 hover:text-[#121212]'
              }`}
            >
              <List className="w-3 h-3" />
              <span>Ledger List</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void onRefreshList();
            }}
            disabled={isLoadingList}
            className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] font-sans font-bold text-xs uppercase tracking-[0.15em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Application</span>
          </button>
        </div>
      </div>

      {/* Uncommitted draft banner */}
      {(hasUncommittedChanges || hasUnknownDraftBase) && (
        <div className="bg-[#FFFBEB] border-b border-[#946B12] px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#78350F]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#946B12]" />
            <span>
              You have uncommitted working draft edits. Applications only lock immutable PostgreSQL
              commits — commit your draft first if you intend to submit your latest edits.
            </span>
          </div>
          <button
            type="button"
            onClick={onRequestCommitDraftFirst}
            className="px-2.5 py-1 bg-[#121212] text-[#F4F1EA] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer"
          >
            Commit Draft First
          </button>
        </div>
      )}

      {listError && (
        <div
          role="alert"
          className="bg-[#FEF2F2] border-b border-[#991B1B] px-6 py-2.5 text-xs text-[#991B1B] flex items-center justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{listError}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              void onRefreshList();
            }}
            className="underline font-mono cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {isLoadingList && applications.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-12 text-xs font-mono text-[#121212]/70">
          <Loader2 className="w-6 h-6 animate-spin text-[#121212]" />
          <span>Loading PostgreSQL application ledger...</span>
        </div>
      ) : applications.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-8 bg-[#EAE6DC]">
          <div className="bg-[#FAF8F5] border border-[#121212] shadow-[6px_6px_0px_0px_#121212] max-w-md p-8 text-center space-y-3">
            <Briefcase className="w-8 h-8 mx-auto text-[#121212]/70" />
            <h3 className="font-serif-display text-xl font-bold italic text-[#121212]">
              No Applications Recorded Yet
            </h3>
            <p className="font-editorial-body text-sm text-[#121212]/75 italic">
              Save an opportunity or submit an application linked to an exact resume commit snapshot.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 bg-[#121212] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
            >
              Log First Opportunity
            </button>
          </div>
        </div>
      ) : viewMode === 'board' ? (
        <div className="flex-1 overflow-x-auto p-4 md:p-6 bg-[#EAE6DC]">
          <div className="flex gap-4 min-w-max h-full items-start">
            {PIPELINE_STATUS_COLUMNS.map((col) => {
              const appsInCol = applications.filter((a) => a.status === col.key);
              return (
                <div
                  key={col.key}
                  className="w-72 flex-shrink-0 bg-[#F4F1EA] border border-[#121212] shadow-[3px_3px_0px_0px_#121212] flex flex-col max-h-full"
                >
                  <div className="p-3 bg-[#121212] text-[#F4F1EA] border-b border-[#121212] flex items-center justify-between">
                    <span className="font-sans text-[10px] font-bold uppercase tracking-[0.12em]">
                      {col.label}
                    </span>
                    <span className="font-mono text-[9px] font-bold px-1.5 py-0.2 bg-[#FAF8F5] text-[#121212]">
                      {appsInCol.length}
                    </span>
                  </div>

                  <div className="flex-1 overflow-y-auto p-3 space-y-3">
                    {appsInCol.map((app) => {
                      const safeJobUrl = app.jobUrl ? sanitizeExternalUrl(app.jobUrl) : null;
                      return (
                        <div
                          key={app.id}
                          className="bg-[#FAF8F5] border border-[#121212] p-3.5 space-y-2.5 shadow-[2px_2px_0px_0px_#121212]"
                        >
                          <div className="flex items-start justify-between gap-2 border-b border-[#121212]/15 pb-2">
                            <div className="min-w-0">
                              <h4 className="font-serif-display text-base font-bold italic text-[#121212] truncate">
                                {app.company}
                              </h4>
                              <p className="text-[11px] font-sans text-[#121212]/75 truncate">
                                {app.jobTitle}
                              </p>
                            </div>
                            {app.jdEvaluatedSnapshotHash && (
                              <span
                                className="text-[9px] font-mono font-bold px-1.5 py-0.5 border border-[#121212] bg-[#FAF8F5] text-[#121212] shrink-0"
                                title={
                                  app.jdLinkedContext === 'retrospective'
                                    ? 'JD Alignment Score linked retrospectively after submission'
                                    : 'JD Alignment Score'
                                }
                              >
                                {app.jdAlignmentScoreSnapshot !== null
                                  ? `${app.jdAlignmentScoreSnapshot}% JD`
                                  : 'N/A JD'}
                              </span>
                            )}
                          </div>

                          {/* Linked Provenance */}
                          <div className="bg-[#F4F1EA] p-2 border border-[#121212]/30 font-mono text-[10px] space-y-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="flex items-center gap-1 truncate font-semibold text-[#121212]">
                                <GitBranch className="w-3 h-3 shrink-0" />
                                <span className="truncate">
                                  {app.hasSubmitted
                                    ? app.submittedBranchName ?? 'Detached Commit'
                                    : app.branchDisplayName ?? 'No Branch Selected'}
                                </span>
                              </span>
                              <span className="font-bold text-[#121212] shrink-0">
                                {app.commitId ? `@${app.commitId.slice(0, 8)}` : 'No Commit'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[9px] text-[#121212]/70">
                              <span>
                                {app.hasSubmitted ? (
                                  <span className="inline-flex items-center gap-0.5 text-[#264634] font-bold">
                                    <Lock className="w-2.5 h-2.5" /> Locked Submission
                                  </span>
                                ) : (
                                  'Unsubmitted Opportunity'
                                )}
                              </span>
                              <span>v{app.version}</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#121212]/70">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {app.appliedDate ?? 'Not submitted'}
                            </span>
                            {app.location && <span className="truncate">{app.location}</span>}
                          </div>

                          <div className="pt-2 border-t border-[#121212]/15 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  void handleOpenDetail(app.id);
                                }}
                                className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] hover:underline flex items-center gap-0.5 cursor-pointer"
                              >
                                <span>Manage</span>
                                <ChevronRight className="w-3 h-3" />
                              </button>
                              {safeJobUrl && (
                                <a
                                  href={safeJobUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] font-mono text-[#121212]/75 hover:underline inline-flex items-center gap-0.5"
                                >
                                  <ExternalLink className="w-2.5 h-2.5" />
                                  <span>Posting</span>
                                </a>
                              )}
                            </div>

                            {app.commitId && (
                              <button
                                type="button"
                                onClick={() => onInspectSubmittedResume(app)}
                                className="text-[10px] font-mono font-bold px-2 py-0.5 bg-[#121212] text-[#F4F1EA] hover:bg-[#2A2A2A] cursor-pointer"
                              >
                                {app.hasSubmitted ? 'Inspect Submitted Resume' : 'Preview Commit'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {appsInCol.length === 0 && (
                      <div className="text-center py-8 text-[#121212]/45 text-xs italic font-editorial-body">
                        Empty stage
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-4 md:p-6 bg-[#EAE6DC]">
          <div className="bg-[#FAF8F5] border border-[#121212] shadow-[4px_4px_0px_0px_#121212] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#121212] text-[#F4F1EA] font-sans text-[10px] uppercase tracking-wider">
                  <th className="px-4 py-2.5">Company & Role</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Resume Provenance</th>
                  <th className="px-4 py-2.5">Applied</th>
                  <th className="px-4 py-2.5">JD Alignment</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121212]/15">
                {applications.map((app) => {
                  const statusMeta = STATUS_META_MAP.get(app.status);
                  return (
                    <tr key={app.id} className="hover:bg-[#F4F1EA]">
                      <td className="px-4 py-3">
                        <div className="font-serif-display font-bold italic text-sm text-[#121212]">
                          {app.company}
                        </div>
                        <div className="text-[11px] text-[#121212]/75">{app.jobTitle}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-mono font-bold border ${
                            statusMeta?.badgeClass ?? 'border-[#121212]'
                          }`}
                        >
                          {formatStatusLabel(app.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        <div>
                          {app.hasSubmitted
                            ? `${app.submittedBranchName ?? 'Detached'} @${app.commitId?.slice(0, 8)}`
                            : app.commitId
                              ? `Draft target @${app.commitId.slice(0, 8)}`
                              : 'Not linked'}
                        </div>
                        <div className="text-[10px] text-[#121212]/65">
                          {app.hasSubmitted ? 'Locked Submission' : 'Unsubmitted'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {app.appliedDate ?? '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {app.jdEvaluatedSnapshotHash
                          ? app.jdAlignmentScoreSnapshot !== null
                            ? `${app.jdAlignmentScoreSnapshot}% (${
                                app.jdLinkedContext === 'retrospective'
                                  ? 'Retrospective'
                                  : 'Submission'
                              })`
                            : 'Insufficient Req.'
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        {app.commitId && (
                          <button
                            type="button"
                            onClick={() => onInspectSubmittedResume(app)}
                            className="px-2 py-1 bg-[#121212] text-[#F4F1EA] text-[10px] font-mono font-bold cursor-pointer"
                          >
                            {app.hasSubmitted ? 'Inspect Submitted Resume' : 'Preview Commit'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void handleOpenDetail(app.id);
                          }}
                          className="px-2 py-1 border border-[#121212] bg-[#FAF8F5] text-[10px] font-sans font-bold uppercase cursor-pointer"
                        >
                          Open Timeline
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail & Event Timeline Drawer */}
      {(selectedDetail || isLoadingDetail) && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-[#121212]/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Application Details and Timeline"
        >
          <div className="bg-[#FAF8F5] border-l-2 border-[#121212] w-full max-w-2xl h-full flex flex-col shadow-[-8px_0px_0px_0px_#121212]">
            <div className="px-5 py-4 border-b border-[#121212] bg-[#F4F1EA] flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#121212]/65">
                  Application Record {selectedDetail ? `• v${selectedDetail.version}` : ''}
                </span>
                <h3 className="font-serif-display text-xl font-bold italic text-[#121212]">
                  {selectedDetail
                    ? `${selectedDetail.company} — ${selectedDetail.jobTitle}`
                    : 'Loading Application...'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedDetail(null);
                  setStaleWarning(null);
                  setDetailError(null);
                }}
                className="p-1 border border-[#121212] bg-[#FAF8F5] text-[#121212] hover:bg-[#121212] hover:text-[#F4F1EA] cursor-pointer"
                aria-label="Close application drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isLoadingDetail && !selectedDetail ? (
              <div className="flex-1 flex items-center justify-center p-10 text-xs font-mono">
                <Loader2 className="w-5 h-5 animate-spin mr-2" />
                Loading timeline & provenance...
              </div>
            ) : selectedDetail ? (
              <div className="flex-1 overflow-y-auto p-5 space-y-6 text-xs">
                {staleWarning && (
                  <div
                    role="alert"
                    className="bg-[#FFFBEB] border border-[#946B12] p-3.5 text-[#78350F] space-y-2"
                  >
                    <div className="font-bold uppercase text-[10px] flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-[#946B12]" />
                      <span>Concurrent Update Detected (Refreshed to v{staleWarning.latestVersion})</span>
                    </div>
                    <p>{staleWarning.message}</p>
                    <button
                      type="button"
                      onClick={() => setStaleWarning(null)}
                      className="px-2.5 py-1 bg-[#121212] text-[#F4F1EA] font-mono text-[10px] font-bold uppercase cursor-pointer"
                    >
                      Acknowledge & Continue Editing
                    </button>
                  </div>
                )}

                {detailError && (
                  <div
                    role="alert"
                    className="bg-[#FEF2F2] border border-[#991B1B] p-3 text-[#991B1B] flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{detailError}</span>
                  </div>
                )}

                {/* Submission Provenance Panel */}
                <section className="border border-[#121212] bg-[#F4F1EA] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 text-[#121212]">
                      {selectedDetail.hasSubmitted ? (
                        <Lock className="w-3.5 h-3.5 text-[#264634]" />
                      ) : (
                        <GitCommit className="w-3.5 h-3.5" />
                      )}
                      {selectedDetail.hasSubmitted
                        ? 'Locked Resume Submission Provenance'
                        : 'Selected Target Resume Provenance (Editable Until Submitted)'}
                    </span>

                    {selectedDetail.commitId && (
                      <button
                        type="button"
                        onClick={() => onInspectSubmittedResume(selectedDetail)}
                        className="px-2.5 py-1 bg-[#121212] text-[#F4F1EA] font-mono text-[10px] font-bold cursor-pointer"
                      >
                        {selectedDetail.hasSubmitted
                          ? 'Inspect Submitted Resume'
                          : 'Preview Target Commit'}
                      </button>
                    )}
                  </div>

                  {selectedDetail.hasSubmitted ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] bg-[#FAF8F5] p-3 border border-[#121212]/25">
                      <div>
                        <span className="text-[#121212]/60 block text-[9px] uppercase">
                          Submitted Commit
                        </span>
                        <span className="font-bold">{selectedDetail.commitId?.slice(0, 8)}</span>
                        {selectedDetail.commitMessage && (
                          <span className="text-[#121212]/70 block truncate">
                            {selectedDetail.commitMessage}
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-[#121212]/60 block text-[9px] uppercase">
                          Submission Branch
                        </span>
                        <span className="font-bold">
                          {selectedDetail.submittedBranchName ?? 'Detached Commit'}
                        </span>
                        {selectedDetail.isBranchDetached && (
                          <span className="text-[#946B12] block text-[9px]">
                            Original branch was detached; snapshot attribution retained.
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-[#121212]/60 block text-[9px] uppercase">
                          Applied Date
                        </span>
                        <span>{selectedDetail.appliedDate}</span>
                      </div>
                      <div>
                        <span className="text-[#121212]/60 block text-[9px] uppercase">
                          JD Alignment Attribution
                        </span>
                        {selectedDetail.jdEvaluatedSnapshotHash ? (
                          <div>
                            <span className="font-bold">
                              {selectedDetail.jdAlignmentScoreSnapshot !== null
                                ? `${selectedDetail.jdAlignmentScoreSnapshot}% JD Alignment`
                                : 'Insufficient JD Requirements (No Score)'}
                            </span>
                            <span className="block text-[9px] text-[#121212]/70">
                              {selectedDetail.jdLinkedContext === 'retrospective'
                                ? 'Retrospectively linked after submission (not contemporaneous evidence)'
                                : 'Contemporaneous with submission'}
                              {selectedDetail.isJdAnalysisDeleted
                                ? ' • Original analysis deleted (scalar score retained)'
                                : ''}
                            </span>
                          </div>
                        ) : (
                          <span>No JD analysis attached</span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold uppercase mb-1">
                          Target Branch
                        </label>
                        <select
                          aria-label="Target branch"
                          value={editBranchId}
                          onChange={(e) => setEditBranchId(e.target.value)}
                          className="w-full bg-[#FAF8F5] border border-[#121212] px-2 py-1.5 text-xs"
                        >
                          <option value="">Detached Commit (Any)</option>
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.displayName})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase mb-1">
                          Target Commit
                        </label>
                        <select
                          aria-label="Target commit"
                          value={editCommitId}
                          onChange={(e) => setEditCommitId(e.target.value)}
                          className="w-full bg-[#FAF8F5] border border-[#121212] px-2 py-1.5 text-xs font-mono"
                        >
                          <option value="">Select commit...</option>
                          {reachableDetailCommits.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.id.slice(0, 8)} — {c.commitMessage.slice(0, 28)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase mb-1">
                          Compatible JD Analysis
                        </label>
                        <select
                          aria-label="Compatible JD analysis"
                          value={editJdAnalysisId}
                          onChange={(e) => setEditJdAnalysisId(e.target.value)}
                          disabled={!editCommitId || loadingDetailAnalyses}
                          className="w-full bg-[#FAF8F5] border border-[#121212] px-2 py-1.5 text-xs"
                        >
                          <option value="">None linked</option>
                          {detailCompatibleAnalyses.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.company} —{' '}
                              {a.alignmentScore !== null
                                ? `${a.alignmentScore}%`
                                : 'No Score'}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {selectedDetail.hasSubmitted && !selectedDetail.jdEvaluatedSnapshotHash && (
                    <div className="pt-2 border-t border-[#121212]/15">
                      <label className="block text-[10px] font-bold uppercase mb-1">
                        Attach Compatible JD Analysis Retrospectively (Optional)
                      </label>
                      <select
                        aria-label="Retrospective JD analysis"
                        value={editJdAnalysisId}
                        onChange={(e) => setEditJdAnalysisId(e.target.value)}
                        disabled={loadingDetailAnalyses}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2 py-1.5 text-xs"
                      >
                        <option value="">None (only exact snapshot-compatible analyses shown)</option>
                        {detailCompatibleAnalyses.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.company} —{' '}
                            {a.alignmentScore !== null ? `${a.alignmentScore}%` : 'No Score'} (evaluated{' '}
                            {a.evaluatedAt.slice(0, 10)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </section>

                {/* Stage Transition & Accidental Correction Panel */}
                <section className="border border-[#121212] bg-[#FAF8F5] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Stage Transition & Pipeline Progression
                    </span>

                    <label
                      className={`inline-flex items-center gap-1.5 text-[10px] font-mono ${
                        canCorrectLatest ? 'cursor-pointer text-[#121212]' : 'opacity-45 cursor-not-allowed'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isCorrectionMode}
                        disabled={!canCorrectLatest}
                        onChange={(e) => {
                          setIsCorrectionMode(e.target.checked);
                          setSubmitConfirmInDrawer(false);
                        }}
                      />
                      <span>Correct Latest Accidental Transition</span>
                    </label>
                  </div>

                  {isCorrectionMode && latestRawEvent && (
                    <div className="bg-[#FFFBEB] border border-[#946B12] p-2.5 text-[11px] text-[#78350F]">
                      Correcting latest event #{latestRawEvent.sequenceNumber} (
                      <strong>{formatStatusLabel(latestRawEvent.fromStatus ?? 'saved')}</strong> →{' '}
                      <strong>{formatStatusLabel(latestRawEvent.toStatus)}</strong>). Prior event remains
                      in raw audit log and will be marked superseded in effective funnel history.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase mb-1">
                        {isCorrectionMode ? 'Corrected Status' : 'Next Stage'}
                      </label>
                      <select
                        aria-label="Next application stage"
                        value={transitionToStatus}
                        onChange={(e) => {
                          setTransitionToStatus(e.target.value as ApiApplicationStatus);
                          setSubmitConfirmInDrawer(false);
                        }}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs"
                      >
                        {!selectedDetail.hasSubmitted ? (
                          <>
                            {selectedDetail.status === 'saved' && (
                              <>
                                <option value="applied">Applied (Submit Locked Commit)</option>
                                <option value="withdrawn">Withdrawn (Unsubmitted)</option>
                              </>
                            )}
                            {selectedDetail.status === 'withdrawn' && (
                              <>
                                <option value="saved">Saved Opportunity</option>
                                <option value="applied">Applied (Submit Locked Commit)</option>
                              </>
                            )}
                          </>
                        ) : (
                          SUBMITTED_PIPELINE_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {formatStatusLabel(st)}
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase mb-1">
                        {!selectedDetail.hasSubmitted && transitionToStatus === 'applied'
                          ? 'Applied Date'
                          : 'Event Date'}
                      </label>
                      <input
                        type="date"
                        value={transitionEventDate}
                        onChange={(e) => setTransitionEventDate(e.target.value)}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase mb-1">
                      {isCorrectionMode ? 'Correction Reason Note (Required)' : 'Stage Note (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={transitionNote}
                      onChange={(e) => setTransitionNote(e.target.value)}
                      placeholder={
                        isCorrectionMode
                          ? 'Explain why the latest transition is being corrected...'
                          : 'Round details, recruiter feedback, interviewer notes...'
                      }
                      className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  {submitConfirmInDrawer && !selectedDetail.hasSubmitted && (
                    <div className="bg-[#ECFDF5] border border-[#264634] p-3 text-[11px] text-[#264634] space-y-2">
                      <div className="font-bold uppercase">Confirm Application Submission</div>
                      <p>
                        Submitting locks Commit <code>{editCommitId.slice(0, 8)}</code>
                        {editBranchId
                          ? ` on Branch "${branches.find((b) => b.id === editBranchId)?.name ?? ''}"`
                          : ' (Detached)'}{' '}
                        and Applied Date <code>{transitionEventDate}</code>. This cannot be undone
                        without deleting the application.
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void handleRecordTransition();
                          }}
                          disabled={detailBusy}
                          className="px-3 py-1 bg-[#264634] text-[#F4F1EA] font-bold uppercase text-[10px] cursor-pointer"
                        >
                          Confirm & Lock Submission
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubmitConfirmInDrawer(false)}
                          className="px-3 py-1 border border-[#121212] bg-[#FAF8F5] font-bold uppercase text-[10px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {!submitConfirmInDrawer && (
                    <button
                      type="button"
                      disabled={
                        detailBusy ||
                        (isCorrectionMode && transitionNote.trim().length < 3)
                      }
                      onClick={() => {
                        void handleRecordTransition();
                      }}
                      className="px-3.5 py-1.5 bg-[#121212] text-[#F4F1EA] hover:bg-[#2A2A2A] font-sans text-[10px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      {!selectedDetail.hasSubmitted && transitionToStatus === 'applied' && !isCorrectionMode
                        ? 'Submit Application'
                        : isCorrectionMode
                          ? 'Record Correction'
                          : 'Record Stage Transition'}
                    </button>
                  )}
                </section>

                {/* Metadata Update Form */}
                <section className="border border-[#121212] bg-[#FAF8F5] p-4 space-y-3">
                  <div className="font-sans text-[10px] font-bold uppercase tracking-wider">
                    Application Details
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase mb-1">Company</label>
                      <input
                        type="text"
                        value={editCompany}
                        onChange={(e) => setEditCompany(e.target.value)}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase mb-1">Job Title</label>
                      <input
                        type="text"
                        value={editJobTitle}
                        onChange={(e) => setEditJobTitle(e.target.value)}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase mb-1">Location</label>
                      <input
                        type="text"
                        value={editLocation}
                        onChange={(e) => setEditLocation(e.target.value)}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase mb-1">Salary Range</label>
                      <input
                        type="text"
                        value={editSalaryRange}
                        onChange={(e) => setEditSalaryRange(e.target.value)}
                        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase mb-1">Job Posting URL</label>
                    <input
                      type="url"
                      value={editJobUrl}
                      onChange={(e) => setEditJobUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase mb-1">Notes</label>
                    <textarea
                      rows={2}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <button
                      type="button"
                      disabled={detailBusy || !editCompany.trim() || !editJobTitle.trim()}
                      onClick={() => {
                        void handleSaveMetadata();
                      }}
                      className="px-3.5 py-1.5 bg-[#264634] text-[#F4F1EA] font-sans text-[10px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                    >
                      Save Details (v{selectedDetail.version})
                    </button>

                    {!deleteConfirmPending ? (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmPending(true)}
                        className="px-3 py-1.5 border border-[#991B1B] text-[#991B1B] hover:bg-[#FEF2F2] text-[10px] font-sans font-bold uppercase flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Record</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-[#991B1B] font-bold">
                          Confirm delete?
                        </span>
                        <button
                          type="button"
                          disabled={detailBusy}
                          onClick={() => {
                            void handleConfirmDelete();
                          }}
                          className="px-2.5 py-1 bg-[#991B1B] text-white text-[10px] font-bold uppercase cursor-pointer"
                        >
                          Yes, Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmPending(false)}
                          className="px-2.5 py-1 border border-[#121212] text-[10px] font-bold uppercase cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </section>

                {/* Append-Only Event Ledger & Effective History */}
                <section className="border border-[#121212] bg-[#FAF8F5] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5" />
                      Application Audit Timeline ({selectedDetail.events.length} Events)
                    </span>
                    <span className="font-mono text-[10px] text-[#121212]/70">
                      Effective Stages:{' '}
                      {selectedDetail.effectiveReachedStatuses.map(formatStatusLabel).join(' → ')}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {selectedDetail.events.map((ev) => {
                      const isSuperseded = Boolean(ev.supersededByEventId);
                      return (
                        <div
                          key={ev.id}
                          className={`p-2.5 border text-xs ${
                            isSuperseded
                              ? 'border-[#946B12]/50 bg-[#FEF2F2]/60 opacity-75'
                              : ev.isCorrection
                                ? 'border-[#946B12] bg-[#FFFBEB]'
                                : 'border-[#121212]/25 bg-[#F4F1EA]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold">#{ev.sequenceNumber}</span>
                              <span className={isSuperseded ? 'line-through' : 'font-bold'}>
                                {ev.fromStatus
                                  ? `${formatStatusLabel(ev.fromStatus)} → ${formatStatusLabel(ev.toStatus)}`
                                  : `Created (${formatStatusLabel(ev.toStatus)})`}
                              </span>
                              {ev.isCorrection && (
                                <span className="px-1 bg-[#946B12] text-white text-[9px] uppercase">
                                  Correction
                                </span>
                              )}
                              {isSuperseded && (
                                <span className="px-1 bg-[#991B1B] text-white text-[9px] uppercase">
                                  Superseded
                                </span>
                              )}
                            </div>
                            <span className="flex items-center gap-1 text-[#121212]/65">
                              <Clock className="w-3 h-3" />
                              {ev.eventDate} • v{ev.applicationVersion}
                            </span>
                          </div>
                          {ev.note && (
                            <p className="mt-1 text-[11px] text-[#121212]/80">{ev.note}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Create Opportunity / Submit Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-app-modal-title"
        >
          <div className="bg-[#FAF8F5] border border-[#121212] w-full max-w-xl shadow-[8px_8px_0px_0px_#121212] overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
              <h3
                id="create-app-modal-title"
                className="font-serif-display font-bold text-base italic text-[#121212]"
              >
                Log Job Opportunity or Submission
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-[#121212] hover:opacity-70 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4 text-xs overflow-y-auto">
              {createError && (
                <div
                  role="alert"
                  className="bg-[#FEF2F2] border border-[#991B1B] p-2.5 text-[#991B1B] flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="flex items-center gap-2 bg-[#F4F1EA] p-2 border border-[#121212]">
                <button
                  type="button"
                  onClick={() => {
                    setCreateMode('saved');
                    setCreateConfirmPending(false);
                  }}
                  className={`flex-1 py-1.5 font-sans text-[10px] font-bold uppercase tracking-wider cursor-pointer ${
                    createMode === 'saved'
                      ? 'bg-[#121212] text-[#F4F1EA]'
                      : 'text-[#121212] hover:bg-[#EAE6DC]'
                  }`}
                >
                  Save Opportunity (Unsubmitted)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreateMode('applied');
                    setCreateConfirmPending(false);
                  }}
                  className={`flex-1 py-1.5 font-sans text-[10px] font-bold uppercase tracking-wider cursor-pointer ${
                    createMode === 'applied'
                      ? 'bg-[#121212] text-[#F4F1EA]'
                      : 'text-[#121212] hover:bg-[#EAE6DC]'
                  }`}
                >
                  Submit Application (Lock Commit)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="app-company-input"
                    className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1"
                  >
                    Company *
                  </label>
                  <input
                    id="app-company-input"
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="e.g. Stripe"
                    required
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="app-role-input"
                    className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1"
                  >
                    Job Title *
                  </label>
                  <input
                    id="app-role-input"
                    type="text"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    placeholder="e.g. Staff Systems Engineer"
                    required
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1">
                    Branch Attribution
                  </label>
                  <select
                    aria-label="Create branch attribution"
                    value={createBranchId}
                    onChange={(e) => {
                      setCreateBranchId(e.target.value);
                      setCreateConfirmPending(false);
                    }}
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-2 text-xs"
                  >
                    <option value="">Detached Commit (No branch)</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.displayName})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1">
                    Immutable Commit {createMode === 'applied' ? '*' : '(Optional)'}
                  </label>
                  <select
                    aria-label="Create commit selection"
                    value={createCommitId}
                    onChange={(e) => {
                      setCreateCommitId(e.target.value);
                      setCreateConfirmPending(false);
                    }}
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-2 text-xs font-mono"
                  >
                    {createMode === 'saved' && <option value="">Not chosen yet</option>}
                    {reachableCreateCommits.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.id.slice(0, 8)} — {v.commitMessage.slice(0, 28)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Compatible JD Analysis Picker */}
              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 mb-1">
                  <Sparkles className="w-3 h-3 text-[#946B12]" />
                  <span>Compatible JD Alignment Analysis (Optional)</span>
                </label>
                <select
                  aria-label="Compatible JD analysis picker"
                  value={createJdAnalysisId}
                  onChange={(e) => setCreateJdAnalysisId(e.target.value)}
                  disabled={!createCommitId || loadingCreateAnalyses}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-2 text-xs"
                >
                  <option value="">
                    {loadingCreateAnalyses
                      ? 'Checking snapshot compatibility...'
                      : !createCommitId
                        ? 'Select a commit first'
                        : createCompatibleAnalyses.length === 0
                          ? 'No analyses match this exact commit snapshot'
                          : 'None selected'}
                  </option>
                  {createCompatibleAnalyses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.company} — {a.jobTitle} (
                      {a.alignmentScore !== null
                        ? `${a.alignmentScore}% JD Alignment`
                        : 'Insufficient Requirements'}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Optional"
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1">
                    Salary Range
                  </label>
                  <input
                    type="text"
                    value={salaryRange}
                    onChange={(e) => setSalaryRange(e.target.value)}
                    placeholder="Optional"
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs"
                  />
                </div>
                {createMode === 'applied' && (
                  <div>
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1">
                      Applied Date *
                    </label>
                    <input
                      type="date"
                      value={appliedDate}
                      onChange={(e) => setAppliedDate(e.target.value)}
                      required
                      className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1">
                  Job Posting URL
                </label>
                <input
                  type="url"
                  value={jobUrl}
                  onChange={(e) => setJobUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider block mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional recruiter contact or role notes..."
                  className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs"
                />
              </div>

              {createConfirmPending && createMode === 'applied' && (
                <div className="bg-[#ECFDF5] border border-[#264634] p-3 text-[#264634] space-y-1">
                  <div className="font-bold uppercase text-[10px] flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Confirm Permanent Submission Attribution
                  </div>
                  <p className="text-[11px]">
                    Submitting locks commit{' '}
                    <code>{selectedCreateCommit?.id.slice(0, 8)}</code>
                    {selectedCreateBranch ? ` on branch "${selectedCreateBranch.name}"` : ' (detached)'} and applied date{' '}
                    <code>{appliedDate}</code>. Once recorded, this submission provenance cannot be changed.
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-[#121212] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] font-sans font-bold text-xs uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="px-4 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] border border-[#121212] font-sans font-bold text-xs uppercase shadow-[2px_2px_0px_0px_#121212] cursor-pointer disabled:opacity-50"
                >
                  {isCreating
                    ? 'Saving...'
                    : createMode === 'applied'
                      ? createConfirmPending
                        ? 'Confirm & Submit Application'
                        : 'Review & Submit'
                      : 'Save to Pipeline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

import React from 'react';
import {
  X,
  GitMerge,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  FileCheck,
  Loader2,
  RefreshCw,
  Edit3,
} from 'lucide-react';
import { ResumeBranch } from '../types/resume';
import type {
  ApiMergeConflictDescriptor,
  ApiMergePreviewResult,
  ApiMergeResolution,
} from '../types/api';
import { ApiError } from '../services/apiClient';
import { useAccessibleModal } from '../hooks/useAccessibleModal';
import {
  buildValidatedResolutionsPayload,
  formatConflictValue,
  parseCustomResolutionInput,
  serializeInitialCustomInput,
} from '../utils/mergeEngine';

interface SemanticMergeModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: ResumeBranch[];
  currentBranch: ResumeBranch;
  targetBranchDraftBaseCommitId?: string;
  onLoadPreview: (
    sourceBranchId: string,
    targetBranchId: string,
    partialResolutions?: ApiMergeResolution[]
  ) => Promise<ApiMergePreviewResult>;
  onExecuteMerge: (payload: {
    sourceBranchId: string;
    targetBranchId: string;
    expectedSourceHeadCommitId: string;
    expectedTargetHeadCommitId: string;
    message: string;
    resolutions: ApiMergeResolution[];
  }) => Promise<void>;
  onReloadWorkspaceHeads?: () => Promise<void>;
}

export const SemanticMergeModal: React.FC<SemanticMergeModalProps> = ({
  isOpen,
  onClose,
  branches,
  currentBranch,
  targetBranchDraftBaseCommitId,
  onLoadPreview,
  onExecuteMerge,
  onReloadWorkspaceHeads,
}) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  useAccessibleModal(isOpen, onClose, dialogRef);
  const otherBranches = branches.filter((b) => b.id !== currentBranch.id);
  const [sourceBranchId, setSourceBranchId] = React.useState<string>(
    otherBranches[0]?.id ?? branches[0]?.id ?? ''
  );
  const [targetBranchId, setTargetBranchId] = React.useState<string>(currentBranch.id);
  const [commitMessage, setCommitMessage] = React.useState('');

  const [preview, setPreview] = React.useState<ApiMergePreviewResult | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [staleHeadDetails, setStaleHeadDetails] = React.useState<{
    expectedSourceHeadCommitId?: string;
    actualSourceHeadCommitId?: string;
    expectedTargetHeadCommitId?: string;
    actualTargetHeadCommitId?: string;
  } | null>(null);
  const [ambiguousAncestors, setAmbiguousAncestors] = React.useState<string[] | null>(null);

  const [choices, setChoices] = React.useState<Record<string, 'source' | 'target' | 'custom'>>({});
  const [customInputs, setCustomInputs] = React.useState<Record<string, string>>({});

  const onLoadPreviewRef = React.useRef(onLoadPreview);
  onLoadPreviewRef.current = onLoadPreview;
  const wasOpenRef = React.useRef(false);

  React.useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!justOpened) return;
    const other = branches.filter((b) => b.id !== currentBranch.id);
    const defaultSource = other[0]?.id ?? branches[0]?.id ?? '';
    setTargetBranchId(currentBranch.id);
    setSourceBranchId(defaultSource);
    setChoices({});
    setCustomInputs({});
    setErrorMsg(null);
    setStaleHeadDetails(null);
    setAmbiguousAncestors(null);
  }, [isOpen, currentBranch.id, branches]);

  const fetchPreview = React.useCallback(
    async (
      srcId: string,
      tgtId: string,
      partialResolutions?: ApiMergeResolution[]
    ) => {
      if (!srcId || !tgtId || srcId === tgtId) return;
      setIsLoadingPreview(true);
      setErrorMsg(null);
      setAmbiguousAncestors(null);
      setStaleHeadDetails(null);
      try {
        const result = await onLoadPreviewRef.current(srcId, tgtId, partialResolutions);
        setPreview(result);
        setCommitMessage(
          `Merge branch '${result.sourceBranch.name}' into '${result.targetBranch.name}'`
        );
        // Preserve existing valid custom inputs; initialize new ones
        setCustomInputs((prev) => {
          const next = { ...prev };
          for (const c of result.conflicts) {
            if (next[c.id] === undefined) {
              next[c.id] = serializeInitialCustomInput(c);
            }
          }
          return next;
        });
      } catch (err) {
        setPreview(null);
        if (err instanceof ApiError && err.status === 409 && err.code === 'AMBIGUOUS_MERGE_BASE') {
          const details = err.details as
            | { maximalCommonAncestorIds?: string[]; maximalCommonAncestors?: string[] }
            | undefined;
          const ids = details?.maximalCommonAncestorIds ?? details?.maximalCommonAncestors ?? [];
          setAmbiguousAncestors(ids);
        }
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to compute 3-way merge preview.'
        );
      } finally {
        setIsLoadingPreview(false);
      }
    },
    []
  );

  React.useEffect(() => {
    if (isOpen && sourceBranchId && targetBranchId && sourceBranchId !== targetBranchId) {
      setChoices({});
      setCustomInputs({});
      void fetchPreview(sourceBranchId, targetBranchId);
    }
  }, [isOpen, sourceBranchId, targetBranchId, fetchPreview]);

  if (!isOpen) return null;

  const buildPartialResolutions = (
    nextChoices: Record<string, 'source' | 'target' | 'custom'>,
    nextCustomInputs: Record<string, string>
  ): ApiMergeResolution[] => {
    if (!preview) return [];
    const partial: ApiMergeResolution[] = [];
    for (const c of preview.conflicts) {
      const ch = nextChoices[c.id];
      if (!ch) continue;
      if (ch === 'custom') {
        const parsed = parseCustomResolutionInput(
          c,
          nextCustomInputs[c.id] ?? serializeInitialCustomInput(c)
        );
        if (parsed.ok) {
          partial.push({ conflictId: c.id, choice: 'custom', customValue: parsed.value });
        }
      } else {
        partial.push({ conflictId: c.id, choice: ch });
      }
    }
    return partial;
  };

  const handleSelectChoice = (
    conflict: ApiMergeConflictDescriptor,
    choice: 'source' | 'target' | 'custom'
  ) => {
    const nextChoices = { ...choices, [conflict.id]: choice };
    setChoices(nextChoices);

    let nextCustom = customInputs;
    if (choice === 'custom' && customInputs[conflict.id] === undefined) {
      nextCustom = {
        ...customInputs,
        [conflict.id]: serializeInitialCustomInput(conflict),
      };
      setCustomInputs(nextCustom);
    }

    // Recompute advisory preview when a modify_delete_conflict changes so conditional ordering conflicts surface live
    if (conflict.type === 'modify_delete_conflict' && preview) {
      const partial = buildPartialResolutions(nextChoices, nextCustom);
      if (choice !== 'custom' || partial.some((p) => p.conflictId === conflict.id)) {
        void fetchPreview(sourceBranchId, targetBranchId, partial);
      }
    }
  };

  const allResolved =
    preview !== null &&
    preview.status !== 'already_up_to_date' &&
    preview.conflicts.every((c) => Boolean(choices[c.id]));

  const handleExecuteMerge = async () => {
    if (!preview || preview.status === 'already_up_to_date' || isSubmitting) return;
    const built = buildValidatedResolutionsPayload(preview.conflicts, choices, customInputs);
    if (!built.ok || !built.resolutions) {
      setErrorMsg(built.error ?? 'Resolve all conflicts cleanly.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setStaleHeadDetails(null);
    try {
      await onExecuteMerge({
        sourceBranchId: preview.sourceBranch.id,
        targetBranchId: preview.targetBranch.id,
        expectedSourceHeadCommitId: preview.sourceHeadCommitId,
        expectedTargetHeadCommitId: preview.targetHeadCommitId,
        message:
          commitMessage.trim() ||
          `Merge branch '${preview.sourceBranch.name}' into '${preview.targetBranch.name}'`,
        resolutions: built.resolutions,
      });
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'STALE_HEAD') {
        setStaleHeadDetails((err.details ?? {}) as typeof staleHeadDetails);
      } else if (
        err instanceof ApiError &&
        err.status === 400 &&
        err.code === 'UNRESOLVED_MERGE_CONFLICTS'
      ) {
        await fetchPreview(sourceBranchId, targetBranchId, built.resolutions);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to execute 3-way merge.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReloadAndRecompute = async () => {
    if (onReloadWorkspaceHeads) {
      await onReloadWorkspaceHeads();
    }
    setChoices({});
    await fetchPreview(sourceBranchId, targetBranchId);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="semantic-merge-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-4xl max-h-[90vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <GitMerge className="w-5 h-5" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
                POSTGRESQL // 3-WAY DAG MERGE
              </span>
              <h2
                id="semantic-merge-title"
                className="font-serif-display text-xl font-bold italic tracking-tight text-[#121212]"
              >
                Semantic 3-Way Merge Studio
              </h2>
              <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
                Merge using verified maximal common ancestor (LCA) with dual-branch optimistic
                concurrency.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            className="p-1.5 text-[#121212] hover:opacity-60 transition-opacity cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Branch Selection & LCA Info */}
        <div className="bg-[#F4F1EA] px-6 py-3 border-b border-[#121212] flex flex-wrap items-center justify-between gap-4 text-xs font-sans">
          <div className="flex items-center gap-3 flex-wrap">
            <div>
              <label
                htmlFor="merge-source-branch"
                className="text-[9px] font-bold uppercase tracking-wider text-[#121212]/60 block mb-1"
              >
                Source Branch (Incoming)
              </label>
              <select
                id="merge-source-branch"
                value={sourceBranchId}
                disabled={isLoadingPreview || isSubmitting}
                onChange={(e) => setSourceBranchId(e.target.value)}
                className="bg-[#FAF8F5] border border-[#121212] px-2.5 py-1 text-[#121212] font-mono text-xs shadow-[2px_2px_0px_0px_#121212] focus:outline-none"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id} disabled={b.id === targetBranchId}>
                    {b.name} ({b.displayName})
                  </option>
                ))}
              </select>
            </div>

            <ArrowRight className="w-4 h-4 text-[#121212] mt-4" />

            <div>
              <label
                htmlFor="merge-target-branch"
                className="text-[9px] font-bold uppercase tracking-wider text-[#121212]/60 block mb-1"
              >
                Target Branch (Receiving)
              </label>
              <select
                id="merge-target-branch"
                value={targetBranchId}
                disabled={isLoadingPreview || isSubmitting}
                onChange={(e) => setTargetBranchId(e.target.value)}
                className="bg-[#FAF8F5] border border-[#121212] px-2.5 py-1 text-[#121212] font-mono text-xs shadow-[2px_2px_0px_0px_#121212] focus:outline-none"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id} disabled={b.id === sourceBranchId}>
                    {b.name} ({b.displayName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {preview && (
            <div className="flex items-center gap-3 font-mono text-[11px] flex-wrap">
              <span className="px-2 py-0.5 bg-[#FAF8F5] border border-[#121212]">
                LCA: <strong>{preview.lcaCommit.id.slice(0, 8)}</strong>
              </span>
              <span className="px-2 py-0.5 bg-[#FAF8F5] border border-[#121212]">
                {preview.sourceBranch.name}:{' '}
                <strong>{preview.sourceHeadCommitId.slice(0, 8)}</strong>
              </span>
              <span className="px-2 py-0.5 bg-[#FAF8F5] border border-[#121212]">
                {preview.targetBranch.name}:{' '}
                <strong>{preview.targetHeadCommitId.slice(0, 8)}</strong>
              </span>
            </div>
          )}
        </div>

        {/* Merge Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-[#FAF8F5]">
          {targetBranchDraftBaseCommitId && targetBranchId === currentBranch.id && (
            <div className="bg-[#FFF8E6] border border-[#946B12] p-3 text-xs text-[#121212]">
              <p className="font-bold text-[#946B12] uppercase text-[10px] tracking-wider">
                Unsaved Target Draft Notice
              </p>
              <p className="mt-0.5">
                You currently have uncommitted local edits on <code>{currentBranch.name}</code>{' '}
                based on <code>{targetBranchDraftBaseCommitId.slice(0, 8)}</code>. Merging preserves
                your local draft intact and provides a 3-way recovery wizard afterward.
              </p>
            </div>
          )}

          {staleHeadDetails && (
            <div
              role="alert"
              className="bg-[#FFF8E6] border border-[#946B12] p-4 space-y-2 text-xs text-[#121212]"
            >
              <p className="font-bold uppercase text-[10px] tracking-wider text-[#946B12]">
                409 STALE_HEAD — Branch Head Advanced During Merge
              </p>
              <p>
                Either the source or target branch moved on the server while resolving conflicts.
                Reload current branch heads to recompute the 3-way merge cleanly.
              </p>
              <button
                type="button"
                disabled={isLoadingPreview || isSubmitting}
                onClick={() => void handleReloadAndRecompute()}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] text-[#F4F1EA] text-[10px] font-bold uppercase tracking-wider cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Reload Branch Heads & Recompute Preview</span>
              </button>
            </div>
          )}

          {ambiguousAncestors && ambiguousAncestors.length > 0 && (
            <div role="alert" className="bg-[#FEF2F2] border border-[#991B1B] p-4 text-xs text-[#991B1B] space-y-2">
              <p className="font-bold uppercase text-[10px] tracking-wider">
                409 AMBIGUOUS_MERGE_BASE — Criss-Cross History Detected
              </p>
              <p>
                Multiple incomparable maximal common ancestors found:{' '}
                <code>{ambiguousAncestors.map((id) => id.slice(0, 8)).join(', ')}</code>. Automatic
                3-way merge is blocked to avoid picking an arbitrary merge base.
              </p>
              <button
                type="button"
                disabled={isLoadingPreview || isSubmitting}
                onClick={() => void fetchPreview(sourceBranchId, targetBranchId)}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#FAF8F5] border border-[#991B1B] text-[#991B1B] text-[10px] font-bold uppercase tracking-wider cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Recompute Preview</span>
              </button>
            </div>
          )}

          {errorMsg && !staleHeadDetails && !ambiguousAncestors && (
            <div role="alert" className="bg-[#FEF2F2] border border-[#991B1B] p-3 text-xs text-[#991B1B]">
              {errorMsg}
            </div>
          )}

          {isLoadingPreview && (
            <div className="flex items-center gap-2 p-4 bg-[#F4F1EA] border border-[#121212] text-xs font-mono">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Computing maximal LCA and 3-way merge preview...</span>
            </div>
          )}

          {!isLoadingPreview && preview && preview.status === 'already_up_to_date' && (
            <div className="bg-[#F4F1EA] border border-[#121212] p-4 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#264634] shrink-0" />
              <div>
                <h4 className="font-serif-display font-bold italic text-sm text-[#121212]">
                  Already Up To Date
                </h4>
                <p className="text-xs text-[#121212]/75">
                  Target branch <code>{preview.targetBranch.name}</code> already includes every
                  commit reachable from <code>{preview.sourceBranch.name}</code>.
                </p>
              </div>
            </div>
          )}

          {!isLoadingPreview && preview && preview.status === 'clean' && (
            <div className="bg-[#264634]/10 border border-[#264634]/40 p-4 flex items-center gap-3">
              <CheckCircle2 className="w-6 h-6 text-[#264634] shrink-0" />
              <div>
                <h4 className="text-sm font-serif-display font-bold italic text-[#264634]">
                  {preview.isFastForwardEligible
                    ? 'Clean Merge (Fast-Forward Eligible — Explicit 2-Parent Commit)'
                    : 'Clean 3-Way Auto-Merge Available'}
                </h4>
                <p className="text-xs text-[#121212]/80 font-sans">
                  Zero conflicts detected against LCA <code>{preview.lcaCommit.id.slice(0, 8)}</code>.
                  Committing creates an explicit 2-parent merge snapshot on{' '}
                  <code>{preview.targetBranch.name}</code> while keeping{' '}
                  <code>{preview.sourceBranch.name}</code> unchanged.
                </p>
              </div>
            </div>
          )}

          {/* Conflicts List */}
          {!isLoadingPreview && preview && preview.conflicts.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#8B261D]">
                <AlertTriangle className="w-4 h-4" />
                <span>Conflicting Changes Requiring Resolution ({preview.conflicts.length})</span>
              </div>

              {preview.conflicts.map((conflict) => {
                const selected = choices[conflict.id];
                return (
                  <div
                    key={conflict.id}
                    className="bg-[#FAF8F5] border border-[#121212] p-4 space-y-3 shadow-[3px_3px_0px_0px_#121212]"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[#121212]/20 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[9px] font-mono uppercase bg-[#121212] text-[#F4F1EA] px-2 py-0.5 font-bold">
                          {conflict.type}
                        </span>
                        <h4 className="font-serif-display text-base font-bold italic text-[#121212]">
                          {conflict.title}
                        </h4>
                      </div>
                      <span className="text-[10px] font-mono font-bold text-[#121212]">
                        {selected ? `Resolved (${selected})` : 'Action Required'}
                      </span>
                    </div>

                    <p className="text-xs text-[#121212] font-editorial-body italic">
                      {conflict.description}
                    </p>

                    <div className="text-[11px] bg-[#F4F1EA] p-2.5 border border-[#121212]/30 font-mono">
                      <span className="font-bold uppercase text-[9px] text-[#121212]/60 block">
                        Base (LCA {preview.lcaCommit.id.slice(0, 8)}):
                      </span>
                      <pre className="whitespace-pre-wrap font-mono text-[11px] text-[#121212]/80 mt-0.5">
                        {formatConflictValue(conflict.baseValue)}
                      </pre>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-sans">
                      <button
                        type="button"
                        onClick={() => handleSelectChoice(conflict, 'source')}
                        className={`text-left p-3 border cursor-pointer transition-all shadow-[2px_2px_0px_0px_#121212] ${
                          selected === 'source'
                            ? 'bg-[#121212] text-[#F4F1EA] border-[#121212]'
                            : 'bg-[#F4F1EA] border-[#121212] text-[#121212] hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <span className="text-[10px] font-mono uppercase font-bold block mb-1">
                          Use Source ({preview.sourceBranch.name})
                        </span>
                        <pre className="whitespace-pre-wrap font-sans text-xs">
                          {formatConflictValue(conflict.sourceValue)}
                        </pre>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectChoice(conflict, 'target')}
                        className={`text-left p-3 border cursor-pointer transition-all shadow-[2px_2px_0px_0px_#121212] ${
                          selected === 'target'
                            ? 'bg-[#121212] text-[#F4F1EA] border-[#121212]'
                            : 'bg-[#F4F1EA] border-[#121212] text-[#121212] hover:bg-[#FAF8F5]'
                        }`}
                      >
                        <span className="text-[10px] font-mono uppercase font-bold block mb-1">
                          Use Target ({preview.targetBranch.name})
                        </span>
                        <pre className="whitespace-pre-wrap font-sans text-xs">
                          {formatConflictValue(conflict.targetValue)}
                        </pre>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => handleSelectChoice(conflict, 'custom')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 text-[10px] font-mono uppercase font-bold border border-[#121212] cursor-pointer ${
                          selected === 'custom'
                            ? 'bg-[#264634] text-[#F4F1EA]'
                            : 'bg-[#FAF8F5] text-[#121212]'
                        }`}
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Custom Resolution</span>
                      </button>

                      {selected === 'custom' && (
                        <div className="space-y-2">
                          <label
                            htmlFor={`custom-${conflict.id}`}
                            className="text-[9px] font-mono uppercase text-[#121212]/70 block mb-1"
                          >
                            Custom Value ({conflict.valueKind})
                          </label>
                          <textarea
                            id={`custom-${conflict.id}`}
                            rows={conflict.valueKind === 'entity_object' || conflict.valueKind === 'string_array' ? 4 : 2}
                            value={customInputs[conflict.id] ?? ''}
                            onChange={(e) =>
                              setCustomInputs((prev) => ({
                                ...prev,
                                [conflict.id]: e.target.value,
                              }))
                            }
                            className="w-full bg-[#FAF8F5] border border-[#121212] p-2 font-mono text-xs text-[#121212] focus:outline-none"
                          />
                          {conflict.type === 'modify_delete_conflict' && (
                            <button
                              type="button"
                              disabled={isLoadingPreview || isSubmitting}
                              onClick={() =>
                                void fetchPreview(
                                  sourceBranchId,
                                  targetBranchId,
                                  buildPartialResolutions(choices, customInputs)
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#F4F1EA] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-mono font-bold uppercase cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Recompute Dependent Conflicts</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Auto-Merged Summary */}
          {!isLoadingPreview && preview && preview.autoMergedEntities.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2 text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                <FileCheck className="w-4 h-4" />
                <span>Auto-Resolved Updates ({preview.autoMergedEntities.length})</span>
              </div>
              <div className="bg-[#F4F1EA] border border-[#121212] p-3 space-y-1.5 text-xs">
                {preview.autoMergedEntities.map((item, idx) => (
                  <div
                    key={`${item.entityId}-${idx}`}
                    className="flex items-center justify-between gap-2 py-1 border-b border-[#121212]/15 last:border-0"
                  >
                    <span className="font-bold">
                      [{item.sectionKey}] {item.title}
                    </span>
                    <span className="font-mono text-[11px] text-[#264634]">{item.detail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Editable Merge Commit Message */}
          {!isLoadingPreview && preview && preview.status !== 'already_up_to_date' && (
            <div>
              <label
                htmlFor="merge-commit-message"
                className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Merge Commit Message
              </label>
              <input
                id="merge-commit-message"
                type="text"
                value={commitMessage}
                disabled={isSubmitting}
                onChange={(e) => setCommitMessage(e.target.value)}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#121212] bg-[#F4F1EA] flex items-center justify-between">
          <div className="text-xs text-[#121212]/70 font-sans">
            Target branch advances with a 2-parent merge commit; source branch stays untouched.
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] font-sans font-bold text-xs uppercase cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              disabled={!allResolved || isLoadingPreview || isSubmitting}
              onClick={() => void handleExecuteMerge()}
              className={`flex items-center gap-1.5 px-5 py-2 text-xs font-sans font-bold uppercase border border-[#121212] shadow-[2px_2px_0px_0px_#121212] transition-all ${
                allResolved && !isLoadingPreview && !isSubmitting
                  ? 'bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] cursor-pointer'
                  : 'bg-[#EAE6DC] text-[#121212]/40 cursor-not-allowed'
              }`}
            >
              <GitMerge className="w-4 h-4" />
              <span>{isSubmitting ? 'Merging...' : 'Commit 3-Way Merge'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

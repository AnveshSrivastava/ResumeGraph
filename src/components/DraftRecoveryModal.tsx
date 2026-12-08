import React from 'react';
import {
  X,
  GitCommit,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Edit3,
  RefreshCw,
} from 'lucide-react';
import type {
  ApiDraftRecoveryPreviewResult,
  ApiMergeConflictDescriptor,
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

interface DraftRecoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  branchName: string;
  baseCommitId: string;
  targetHeadCommitId: string;
  onLoadPreview: (
    partialResolutions?: ApiMergeResolution[]
  ) => Promise<ApiDraftRecoveryPreviewResult>;
  onCommitRecovery: (payload: {
    message: string;
    category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
    resolutions: ApiMergeResolution[];
  }) => Promise<void>;
  onRefreshTargetHead?: () => Promise<void>;
}

export const DraftRecoveryModal: React.FC<DraftRecoveryModalProps> = ({
  isOpen,
  onClose,
  branchName,
  baseCommitId,
  targetHeadCommitId,
  onLoadPreview,
  onCommitRecovery,
  onRefreshTargetHead,
}) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  useAccessibleModal(isOpen, onClose, dialogRef);
  const [preview, setPreview] = React.useState<ApiDraftRecoveryPreviewResult | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [staleHead, setStaleHead] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [category, setCategory] = React.useState<'feat' | 'fix' | 'refactor' | 'ai-opt'>('feat');
  const [choices, setChoices] = React.useState<Record<string, 'source' | 'target' | 'custom'>>({});
  const [customInputs, setCustomInputs] = React.useState<Record<string, string>>({});

  const onLoadPreviewRef = React.useRef(onLoadPreview);
  onLoadPreviewRef.current = onLoadPreview;

  const fetchPreview = React.useCallback(
    async (partialResolutions?: ApiMergeResolution[]) => {
      setIsLoading(true);
      setErrorMsg(null);
      setStaleHead(false);
      try {
        const res = await onLoadPreviewRef.current(partialResolutions);
        setPreview(res);
        setCustomInputs((prev) => {
          const next = { ...prev };
          for (const c of res.conflicts) {
            if (next[c.id] === undefined) {
              next[c.id] = serializeInitialCustomInput(c);
            }
          }
          return next;
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.code === 'STALE_HEAD') {
          setStaleHead(true);
        }
        setErrorMsg(err instanceof Error ? err.message : 'Failed to compute 3-way draft recovery.');
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const wasOpenRef = React.useRef(false);
  React.useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (justOpened) {
      setMessage(`Reconcile local edits onto merged ${branchName}`);
      setCategory('feat');
      setChoices({});
      setCustomInputs({});
      void fetchPreview();
    }
  }, [isOpen, branchName, fetchPreview]);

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
    const next = { ...choices, [conflict.id]: choice };
    setChoices(next);
    let nextCustom = customInputs;
    if (choice === 'custom' && customInputs[conflict.id] === undefined) {
      nextCustom = {
        ...customInputs,
        [conflict.id]: serializeInitialCustomInput(conflict),
      };
      setCustomInputs(nextCustom);
    }
    if (conflict.type === 'modify_delete_conflict' && preview) {
      const partial = buildPartialResolutions(next, nextCustom);
      if (choice !== 'custom' || partial.some((p) => p.conflictId === conflict.id)) {
        void fetchPreview(partial);
      }
    }
  };

  const allResolved =
    preview !== null && preview.conflicts.every((c) => Boolean(choices[c.id]));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!preview || isSubmitting || !message.trim()) return;
    const built = buildValidatedResolutionsPayload(preview.conflicts, choices, customInputs);
    if (!built.ok || !built.resolutions) {
      setErrorMsg(built.error ?? 'Resolve all conflicts cleanly.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setStaleHead(false);
    try {
      await onCommitRecovery({
        message: message.trim(),
        category,
        resolutions: built.resolutions,
      });
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'STALE_HEAD') {
        setStaleHead(true);
      } else if (
        err instanceof ApiError &&
        err.status === 400 &&
        err.code === 'UNRESOLVED_MERGE_CONFLICTS'
      ) {
        // Surface newly introduced resolution-dependent conflicts (e.g. ordering_conflict after custom KEEP)
        await fetchPreview(built.resolutions);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to commit recovered draft.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="draft-recovery-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-4xl max-h-[90vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <GitCommit className="w-5 h-5" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
                3-WAY DRAFT RECOVERY // PRESERVE MERGED CHANGES
              </span>
              <h2
                id="draft-recovery-title"
                className="font-serif-display text-xl font-bold italic tracking-tight text-[#121212]"
              >
                Reconcile Outdated Draft onto {branchName}
              </h2>
              <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
                Base: <code>{baseCommitId.slice(0, 8)}</code> → Current HEAD:{' '}
                <code>{targetHeadCommitId.slice(0, 8)}</code>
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

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {staleHead && (
            <div role="alert" className="bg-[#FFF8E6] border border-[#946B12] p-3 space-y-2">
              <p className="font-bold text-[#946B12] uppercase text-[10px]">
                Branch HEAD Moved During Recovery
              </p>
              {onRefreshTargetHead && (
                <button
                  type="button"
                  onClick={async () => {
                    setChoices({});
                    await onRefreshTargetHead();
                    await fetchPreview();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#121212] text-[#F4F1EA] text-[10px] font-bold uppercase cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Reload New HEAD & Recompute</span>
                </button>
              )}
            </div>
          )}

          {errorMsg && !staleHead && (
            <div role="alert" className="bg-[#FEF2F2] border border-[#991B1B] p-3 text-[#991B1B]">
              {errorMsg}
            </div>
          )}

          {isLoading && (
            <div className="flex items-center gap-2 p-4 bg-[#F4F1EA] border border-[#121212] font-mono">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Reconciling preserved draft against merged HEAD...</span>
            </div>
          )}

          {!isLoading && preview && preview.status === 'clean' && (
            <div className="bg-[#264634]/10 border border-[#264634]/40 p-4 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#264634] shrink-0" />
              <div>
                <h4 className="font-serif-display font-bold italic text-sm text-[#264634]">
                  Clean Draft Reconciliation Available
                </h4>
                <p className="text-xs text-[#121212]/80">
                  Both merged changes on <code>{targetHeadCommitId.slice(0, 8)}</code> and your
                  unsaved edits from <code>{baseCommitId.slice(0, 8)}</code> combine cleanly without
                  overwriting either side.
                </p>
              </div>
            </div>
          )}

          {!isLoading && preview && preview.conflicts.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#8B261D]">
                <AlertTriangle className="w-4 h-4" />
                <span>
                  Draft vs Merged HEAD Conflicts ({preview.conflicts.length})
                </span>
              </div>

              {preview.conflicts.map((c) => {
                const selected = choices[c.id];
                return (
                  <div
                    key={c.id}
                    className="bg-[#FAF8F5] border border-[#121212] p-4 space-y-3 shadow-[2px_2px_0px_0px_#121212]"
                  >
                    <div className="flex items-center justify-between border-b border-[#121212]/20 pb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[9px] font-mono uppercase bg-[#121212] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
                          {c.type}
                        </span>
                        <span className="font-serif-display font-bold italic text-sm">{c.title}</span>
                      </div>
                      <span className="font-mono text-[10px]">
                        {selected ? `Resolved (${selected})` : 'Action Required'}
                      </span>
                    </div>

                    <p className="text-xs text-[#121212] font-editorial-body italic">
                      {c.description}
                    </p>

                    <div className="text-[11px] bg-[#F4F1EA] p-2 border border-[#121212]/30 font-mono">
                      Base ({baseCommitId.slice(0, 8)}): {formatConflictValue(c.baseValue)}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => handleSelectChoice(c, 'source')}
                        className={`text-left p-3 border cursor-pointer ${
                          selected === 'source'
                            ? 'bg-[#121212] text-[#F4F1EA]'
                            : 'bg-[#F4F1EA] text-[#121212]'
                        } border-[#121212]`}
                      >
                        <span className="text-[10px] font-mono uppercase font-bold block mb-1">
                          Use My Preserved Draft
                        </span>
                        <pre className="whitespace-pre-wrap font-sans text-xs">
                          {formatConflictValue(c.sourceValue)}
                        </pre>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectChoice(c, 'target')}
                        className={`text-left p-3 border cursor-pointer ${
                          selected === 'target'
                            ? 'bg-[#121212] text-[#F4F1EA]'
                            : 'bg-[#F4F1EA] text-[#121212]'
                        } border-[#121212]`}
                      >
                        <span className="text-[10px] font-mono uppercase font-bold block mb-1">
                          Keep Merged HEAD ({targetHeadCommitId.slice(0, 8)})
                        </span>
                        <pre className="whitespace-pre-wrap font-sans text-xs">
                          {formatConflictValue(c.targetValue)}
                        </pre>
                      </button>
                    </div>

                    <div>
                      <button
                        type="button"
                        onClick={() => handleSelectChoice(c, 'custom')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-mono uppercase font-bold border border-[#121212] cursor-pointer ${
                          selected === 'custom'
                            ? 'bg-[#264634] text-[#F4F1EA]'
                            : 'bg-[#FAF8F5] text-[#121212]'
                        }`}
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Custom Edit</span>
                      </button>

                      {selected === 'custom' && (
                        <div className="mt-2 space-y-2">
                          <textarea
                            rows={3}
                            aria-label={`Custom Value (${c.valueKind})`}
                            value={customInputs[c.id] ?? ''}
                            onChange={(e) =>
                              setCustomInputs((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            className="w-full bg-[#FAF8F5] border border-[#121212] p-2 font-mono text-xs"
                          />
                          {c.type === 'modify_delete_conflict' && (
                            <button
                              type="button"
                              disabled={isLoading || isSubmitting}
                              onClick={() =>
                                void fetchPreview(buildPartialResolutions(choices, customInputs))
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

          {!isLoading && preview && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="recovery-commit-message"
                  className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
                >
                  Reconciled Commit Message
                </label>
                <input
                  id="recovery-commit-message"
                  type="text"
                  required
                  disabled={isSubmitting}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212]"
                />
              </div>
              <div>
                <label
                  htmlFor="recovery-category"
                  className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
                >
                  Category
                </label>
                <select
                  id="recovery-category"
                  value={category}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    setCategory(e.target.value as 'feat' | 'fix' | 'refactor' | 'ai-opt')
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-2 text-xs text-[#121212]"
                >
                  <option value="feat">feat</option>
                  <option value="ai-opt">ai-opt</option>
                  <option value="refactor">refactor</option>
                  <option value="fix">fix</option>
                </select>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-[#121212] flex justify-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="px-4 py-2 bg-[#FAF8F5] border border-[#121212] font-bold text-xs uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!allResolved || isLoading || isSubmitting || !message.trim()}
              className="px-5 py-2 bg-[#121212] hover:bg-[#2A2A2A] disabled:opacity-45 text-[#F4F1EA] border border-[#121212] font-bold text-xs uppercase cursor-pointer"
            >
              {isSubmitting ? 'Committing...' : 'Commit Reconciled Draft'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

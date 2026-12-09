import React from 'react';
import { X, GitCommit, AlertTriangle, RefreshCw, GitFork } from 'lucide-react';
import { ResumeData, ResumeVersion, ResumeBranch } from '../types/resume';
import { computeSemanticDiff } from '../utils/diffEngine';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface CommitModalProps {
  isOpen: boolean;
  onClose: () => void;
  authorName: string;
  currentBranch: ResumeBranch;
  headVersion: ResumeVersion;
  draftResumeData: ResumeData;
  isCommitting?: boolean;
  error?: string | null;
  staleHeadInfo?: { expectedHeadCommitId?: string; actualHeadCommitId?: string } | null;
  initialCategory?: 'feat' | 'fix' | 'refactor' | 'ai-opt';
  onRefreshHead?: () => Promise<void> | void;
  onForkFromBase?: (sourceCommitId: string) => void;
  onCommit: (payload: {
    message: string;
    category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
  }) => Promise<void>;
}

export const CommitModal: React.FC<CommitModalProps> = ({
  isOpen,
  onClose,
  authorName,
  currentBranch,
  headVersion,
  draftResumeData,
  isCommitting = false,
  error = null,
  staleHeadInfo = null,
  initialCategory = 'feat',
  onRefreshHead,
  onForkFromBase,
  onCommit,
}) => {
  const [message, setMessage] = React.useState('');
  const [category, setCategory] = React.useState<'feat' | 'fix' | 'refactor' | 'ai-opt'>('feat');
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  useAccessibleModal(isOpen, onClose, dialogRef);

  const diff = React.useMemo(() => {
    return computeSemanticDiff(
      headVersion.resumeData,
      draftResumeData,
      currentBranch.name,
      'Working Draft'
    );
  }, [headVersion, draftResumeData, currentBranch.name]);

  const autoSummary = React.useMemo(() => {
    const lines: string[] = [];
    diff.level1_sections.forEach((s) => {
      if (s.status !== 'unchanged') {
        lines.push(`${s.sectionName}: ${s.summary}`);
      }
    });
    diff.level2_entities.forEach((e) => {
      lines.push(`${e.status.toUpperCase()} ${e.title}`);
    });
    if (lines.length === 0) {
      lines.push('Snapshot checkpoint matches current HEAD content');
    }
    return lines;
  }, [diff]);

  React.useEffect(() => {
    if (isOpen) {
      setMessage('');
      setCategory(initialCategory);
    }
  }, [isOpen, initialCategory]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || isCommitting) return;
    await onCommit({ message: message.trim(), category });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="commit-modal-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-2xl max-h-[90vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <GitCommit className="w-5 h-5" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
                POSTGRESQL // IMMUTABLE SNAPSHOT
              </span>
              <h2
                id="commit-modal-title"
                className="font-serif-display text-xl font-bold italic tracking-tight text-[#121212]"
              >
                Commit & Snapshot Branch Head
              </h2>
              <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
                Record an immutable revision onto branch <code>{currentBranch.name}</code> as{' '}
                {authorName}.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isCommitting}
            className="p-1.5 text-[#121212] hover:opacity-60 transition-opacity cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs font-sans">
          {staleHeadInfo && (
            <div
              role="alert"
              className="bg-[#FFF8E6] border border-[#946B12] p-3.5 space-y-2 text-[#121212] shadow-[2px_2px_0px_0px_#946B12]"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#946B12] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold uppercase text-[10px] tracking-wider text-[#946B12]">
                    Stale Head Detected (409 Conflict)
                  </p>
                  <p className="text-xs mt-0.5">
                    Branch <code>{currentBranch.name}</code> advanced in another session to{' '}
                    <code>{staleHeadInfo.actualHeadCommitId?.slice(0, 8) || 'newer head'}</code>. Your
                    local working draft is still intact.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {onRefreshHead && (
                  <button
                    type="button"
                    disabled={isCommitting}
                    onClick={() => void onRefreshHead()}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] text-[#F4F1EA] text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Refresh Branch Head (Keep Draft)</span>
                  </button>
                )}
                {onForkFromBase && (
                  <button
                    type="button"
                    disabled={isCommitting}
                    onClick={() => onForkFromBase(headVersion.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#121212] text-[#121212] text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                  >
                    <GitFork className="w-3 h-3" />
                    <span>Fork Branch from My Base ({headVersion.id.slice(0, 8)})</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {error && !staleHeadInfo && (
            <div role="alert" className="bg-[#FEF2F2] border border-[#991B1B] p-3 text-[#991B1B]">
              {error}
            </div>
          )}

          {/* Branch indicator */}
          <div className="bg-[#F4F1EA] p-3 border border-[#121212] grid grid-cols-3 gap-2 shadow-[2px_2px_0px_0px_#121212]">
            <div>
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#121212]/60 block">
                Target Branch
              </span>
              <span className="font-mono text-xs font-bold text-[#121212]">
                {currentBranch.name}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#121212]/60 block">
                Expected Parent HEAD
              </span>
              <span className="font-mono text-xs text-[#121212] font-semibold">
                {headVersion.id.slice(0, 8)}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#121212]/60 block">
                Delta Score
              </span>
              <span className="font-mono text-xs text-[#264634] font-bold">
                {diff.stats.semanticShiftScore}%
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="commit-message-input"
                className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Commit Message / Revision Log
              </label>
              <input
                id="commit-message-input"
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="e.g. Added Raft consensus benchmarks and quantified TPS metrics"
                required
                disabled={isCommitting}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="commit-category-select"
                className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Change Category
              </label>
              <select
                id="commit-category-select"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as 'feat' | 'fix' | 'refactor' | 'ai-opt')
                }
                disabled={isCommitting}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-2 text-xs text-[#121212] focus:outline-none"
              >
                <option value="feat">feat (New section or entity)</option>
                <option value="ai-opt">ai-opt (ATS/JD tuning)</option>
                <option value="refactor">refactor (Rephrased / reordered)</option>
                <option value="fix">fix (Corrected dates / typo)</option>
              </select>
            </div>
          </div>

          {/* Live structural preview */}
          <div className="space-y-2 pt-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#121212]/70 block">
              Changes vs Current Branch HEAD ({autoSummary.length})
            </span>

            <div className="bg-[#F4F1EA] border border-[#121212] p-3 space-y-1.5 max-h-40 overflow-y-auto font-sans">
              {autoSummary.map((line, idx) => (
                <div key={idx} className="flex items-start gap-2 text-[#121212] text-xs">
                  <span className="font-bold">•</span>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-[#121212] flex justify-end gap-2">
            <button
              type="button"
              disabled={isCommitting}
              onClick={onClose}
              className="px-4 py-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] font-sans font-bold text-xs uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isCommitting || !message.trim()}
              className="px-5 py-2 bg-[#121212] hover:bg-[#2A2A2A] disabled:opacity-60 text-[#F4F1EA] border border-[#121212] font-sans font-bold text-xs uppercase shadow-[2px_2px_0px_0px_#121212] flex items-center gap-1.5 cursor-pointer"
            >
              <GitCommit className="w-3.5 h-3.5" />
              <span>{isCommitting ? 'Committing...' : 'Snapshot & Commit'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

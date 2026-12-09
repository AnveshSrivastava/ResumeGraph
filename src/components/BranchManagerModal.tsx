import React from 'react';
import { X, GitBranch, Plus } from 'lucide-react';
import { ResumeBranch, ResumeVersion } from '../types/resume';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface BranchManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: ResumeBranch[];
  currentBranchId: string;
  versions: ResumeVersion[];
  initialSourceCommitId?: string;
  isSubmitting?: boolean;
  error?: string | null;
  onSelectBranch: (branchId: string) => Promise<void> | void;
  onCreateBranch: (payload: {
    name: string;
    displayName: string;
    color: string;
    description: string;
    sourceCommitId: string;
  }) => Promise<void>;
}

const PRESET_COLORS = [
  '#121212', // Charcoal Ink
  '#8B261D', // Terracotta
  '#264634', // Forest Olive
  '#946B12', // Ochre
  '#1B4965', // Navy
  '#4A4E69', // Muted Slate
];

export const BranchManagerModal: React.FC<BranchManagerModalProps> = ({
  isOpen,
  onClose,
  branches,
  currentBranchId,
  versions,
  initialSourceCommitId,
  isSubmitting = false,
  error = null,
  onSelectBranch,
  onCreateBranch,
}) => {
  const activeBranch = branches.find((b) => b.id === currentBranchId) ?? branches[0];
  const defaultSourceCommitId =
    initialSourceCommitId || activeBranch?.headVersionId || versions[versions.length - 1]?.id || '';

  const [name, setName] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [color, setColor] = React.useState(PRESET_COLORS[2]);
  const [description, setDescription] = React.useState('');
  const [sourceCommitId, setSourceCommitId] = React.useState(defaultSourceCommitId);

  React.useEffect(() => {
    if (isOpen) {
      setSourceCommitId(defaultSourceCommitId);
      setName('');
      setDisplayName('');
      setDescription('');
    }
  }, [isOpen, defaultSourceCommitId]);

  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  useAccessibleModal(isOpen, onClose, dialogRef);

  if (!isOpen) return null;

  const formattedSlug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formattedSlug || !displayName.trim() || !sourceCommitId || isSubmitting) return;

    await onCreateBranch({
      name: formattedSlug,
      displayName: displayName.trim(),
      color,
      description: description.trim() || `Specialized track: ${displayName.trim()}`,
      sourceCommitId,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="branch-manager-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-3xl max-h-[90vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <GitBranch className="w-5 h-5" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
                POSTGRESQL // BRANCHES
              </span>
              <h2
                id="branch-manager-title"
                className="font-serif-display text-xl font-bold italic tracking-tight text-[#121212]"
              >
                Track & Specialization Registry
              </h2>
              <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
                Fork specialized resume branches from any commit and switch without losing drafts.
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

        {/* Content */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Existing Branches List (6 cols) */}
          <div className="md:col-span-6 border-r border-[#121212] overflow-y-auto p-5 space-y-3 bg-[#F4F1EA]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#121212]/70 block mb-2 font-sans">
              Active Branches ({branches.length})
            </span>

            <div className="space-y-3">
              {branches.map((branch) => {
                const isCurrent = branch.id === currentBranchId;
                const commitCount = versions.filter((v) => v.branchId === branch.id).length;

                return (
                  <div
                    key={branch.id}
                    className={`p-4 border transition-all shadow-[2px_2px_0px_0px_#121212] bg-[#FAF8F5] border-[#121212] ${
                      isCurrent ? 'ring-2 ring-[#121212]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 border border-[#121212] shrink-0"
                          style={{ backgroundColor: branch.color }}
                        />
                        <span className="font-mono text-xs font-bold text-[#121212] truncate">
                          {branch.name}
                        </span>
                      </div>
                      {isCurrent ? (
                        <span className="text-[9px] uppercase font-bold tracking-wider px-1.5 py-0.5 bg-[#121212] text-[#F4F1EA] font-mono shrink-0">
                          Checked Out
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={async () => {
                            await onSelectBranch(branch.id);
                            onClose();
                          }}
                          className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] hover:underline shrink-0 cursor-pointer"
                        >
                          Switch Branch
                        </button>
                      )}
                    </div>

                    <p className="font-serif-display font-bold text-sm text-[#121212] italic mb-1">
                      {branch.displayName}
                    </p>
                    {branch.description && (
                      <p className="text-[11px] font-editorial-body text-[#121212]/70 line-clamp-2">
                        {branch.description}
                      </p>
                    )}

                    <div className="flex items-center justify-between text-[10px] text-[#121212]/60 pt-2 mt-2 border-t border-[#121212]/20 font-mono">
                      <span>HEAD: {branch.headVersionId.slice(0, 8)}</span>
                      <span>{commitCount} commit(s)</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Create Branch Form (6 cols) */}
          <form
            onSubmit={handleCreate}
            className="md:col-span-6 p-5 space-y-3.5 overflow-y-auto bg-[#FAF8F5] text-xs font-sans"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block">
              Fork New Branch
            </span>

            {error && (
              <div role="alert" className="bg-[#FEF2F2] border border-[#991B1B] p-2.5 text-[#991B1B]">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="branch-source-commit"
                className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Base Commit
              </label>
              <select
                id="branch-source-commit"
                value={sourceCommitId}
                onChange={(e) => setSourceCommitId(e.target.value)}
                disabled={isSubmitting}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-2 text-xs text-[#121212] font-mono focus:outline-none"
              >
                {versions
                  .slice()
                  .reverse()
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id.slice(0, 8)} — {v.commitMessage.slice(0, 36)}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="branch-slug-input"
                className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Branch Slug
              </label>
              <input
                id="branch-slug-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. ai-platform, staff-infra"
                required
                disabled={isSubmitting}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] font-mono focus:outline-none"
              />
              {formattedSlug && formattedSlug !== name.trim() && (
                <span className="text-[10px] font-mono text-[#121212]/60 mt-0.5 block">
                  Normalized slug: {formattedSlug}
                </span>
              )}
            </div>

            <div>
              <label
                htmlFor="branch-display-input"
                className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Display Title
              </label>
              <input
                id="branch-display-input"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. AI / ML Platform Engineer"
                required
                disabled={isSubmitting}
                className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-2 text-xs text-[#121212] focus:outline-none"
              />
            </div>

            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1">
                Branch Color Accent
              </span>
              <div className="flex items-center gap-2">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 border transition-all cursor-pointer ${
                      color === c ? 'border-[#121212] ring-2 ring-[#121212]' : 'border-[#121212]/40'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Select color ${c}`}
                  />
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="branch-desc-input"
                className="text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-1"
              >
                Description
              </label>
              <textarea
                id="branch-desc-input"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isSubmitting}
                placeholder="Focus on distributed training, Ray clusters, and Triton serving..."
                className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs text-[#121212] focus:outline-none"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting || !formattedSlug || !displayName.trim()}
                className="w-full py-2 bg-[#121212] hover:bg-[#2A2A2A] disabled:opacity-60 text-[#F4F1EA] font-sans font-bold text-xs uppercase tracking-[0.15em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Forking Branch...' : 'Create & Checkout Branch'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import {
  X,
  GitCommit,
  ArrowRight,
  RotateCcw,
  Eye,
  Calendar,
  User,
  GitFork,
  Loader2,
} from 'lucide-react';
import { ResumeVersion, ResumeBranch } from '../types/resume';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface VersionTreeModalProps {
  isOpen: boolean;
  onClose: () => void;
  versions: ResumeVersion[];
  branches: ResumeBranch[];
  currentBranchId: string;
  currentBranchName?: string;
  currentVersionId: string;
  hasUncommittedChanges?: boolean;
  isMutating?: boolean;
  onSelectCommit?: (commitId: string) => Promise<void> | void;
  onCheckoutToDraft: (commitId: string) => Promise<void> | void;
  onRestoreToCommit: (commitId: string) => Promise<void> | void;
  onCompareWithVersion: (commitId: string) => void;
  onCreateBranchFromVersion: (commitId: string) => void;
}

export const VersionTreeModal: React.FC<VersionTreeModalProps> = ({
  isOpen,
  onClose,
  versions,
  branches,
  currentBranchId,
  currentBranchName = 'current branch',
  currentVersionId,
  hasUncommittedChanges = false,
  isMutating = false,
  onSelectCommit,
  onCheckoutToDraft,
  onRestoreToCommit,
  onCompareWithVersion,
  onCreateBranchFromVersion,
}) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  useAccessibleModal(isOpen, onClose, dialogRef);
  const [selectedCommitId, setSelectedCommitId] = React.useState<string>(currentVersionId);
  const [isLoadingDetails, setIsLoadingDetails] = React.useState(false);
  const [pendingOverwriteAction, setPendingOverwriteAction] = React.useState<
    'checkout' | 'restore' | null
  >(null);

  React.useEffect(() => {
    if (isOpen) {
      setSelectedCommitId(currentVersionId);
      setPendingOverwriteAction(null);
    }
  }, [isOpen, currentVersionId]);

  if (!isOpen) return null;

  const branchMap = new Map<string, ResumeBranch>(branches.map((b) => [b.id, b]));
  const selectedVersion =
    versions.find((v) => v.id === selectedCommitId) ??
    versions.find((v) => v.id === currentVersionId) ??
    versions[versions.length - 1];

  const handleSelectNode = async (commitId: string) => {
    setSelectedCommitId(commitId);
    if (onSelectCommit) {
      setIsLoadingDetails(true);
      try {
        await onSelectCommit(commitId);
      } finally {
        setIsLoadingDetails(false);
      }
    }
  };

  const getCategoryBadge = (category: string) => {
    switch (category) {
      case 'feat':
        return (
          <span className="text-[9px] font-mono uppercase bg-[#264634] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
            feat
          </span>
        );
      case 'ai-opt':
        return (
          <span className="text-[9px] font-mono uppercase bg-[#8B261D] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
            ai-opt
          </span>
        );
      case 'restore':
        return (
          <span className="text-[9px] font-mono uppercase bg-[#1B4965] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
            restore
          </span>
        );
      case 'merge':
        return (
          <span className="text-[9px] font-mono uppercase bg-[#1B4965] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
            merge
          </span>
        );
      case 'refactor':
        return (
          <span className="text-[9px] font-mono uppercase bg-[#946B12] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
            refactor
          </span>
        );
      case 'fix':
        return (
          <span className="text-[9px] font-mono uppercase bg-[#4A4E69] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
            fix
          </span>
        );
      default:
        return (
          <span className="text-[9px] font-mono uppercase bg-[#121212] text-[#F4F1EA] px-1.5 py-0.5 font-bold">
            {category}
          </span>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="version-tree-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-5xl max-h-[90vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <GitCommit className="w-5 h-5" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
                DAG // IMMUTABLE HISTORY
              </span>
              <h2
                id="version-tree-title"
                className="font-serif-display text-xl font-bold italic tracking-tight text-[#121212] flex items-center gap-2"
              >
                <span>Resume Version Control Graph</span>
                <span className="text-xs font-mono font-normal text-[#121212]/60 not-italic">
                  ({versions.length} commit{versions.length === 1 ? '' : 's'})
                </span>
              </h2>
              <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
                Inspect immutable commits, compare snapshots structurally, fork branches, or restore a
                revision.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isMutating}
            onClick={onClose}
            className="p-1.5 text-[#121212] hover:opacity-60 transition-opacity cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Layout: Version Graph Timeline on Left + Inspector on Right */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Timeline List (7 cols) */}
          <div className="md:col-span-7 border-r border-[#121212] overflow-y-auto p-5 space-y-4 bg-[#F4F1EA]">
            <div className="text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#121212]/70 flex items-center justify-between pb-2 border-b border-[#121212]/20">
              <span>Commit Graph DAG</span>
              <span className="text-[9px] font-mono text-[#121212]/60">Most Recent First</span>
            </div>

            <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-3 before:bottom-3 before:w-[2px] before:bg-[#121212]/30">
              {[...versions].reverse().map((version) => {
                const branch = branchMap.get(version.branchId) ?? {
                  id: version.branchId,
                  name: 'detached',
                  displayName: 'Detached',
                  color: '#121212',
                };
                const isSelected = selectedVersion?.id === version.id;
                const isCurrentHead = version.id === currentVersionId;
                const headsOnThisCommit = branches.filter((b) => b.headVersionId === version.id);

                return (
                  <div
                    key={version.id}
                    onClick={() => void handleSelectNode(version.id)}
                    className={`relative cursor-pointer p-4 border transition-all shadow-[2px_2px_0px_0px_#121212] bg-[#FAF8F5] border-[#121212] ${
                      isSelected ? 'ring-2 ring-[#121212]' : 'hover:bg-[#FFFDF9]'
                    }`}
                  >
                    {/* Node Dot on Timeline */}
                    <div
                      className={`absolute -left-[27px] top-4 w-3.5 h-3.5 border border-[#121212] transition-transform ${
                        isSelected ? 'scale-125 ring-2 ring-[#121212]' : ''
                      }`}
                      style={{ backgroundColor: branch.color }}
                    />

                    {/* Commit Row Header */}
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-bold text-[#121212]">
                          {version.id.slice(0, 8)}
                        </span>
                        {getCategoryBadge(version.changeCategory)}
                        <span className="text-[9px] font-mono px-1.5 py-0.5 border border-[#121212]/30 text-[#121212] font-semibold bg-[#FAF8F5]">
                          {branch.name}
                        </span>
                        {headsOnThisCommit.map((hb) => (
                          <span
                            key={hb.id}
                            className={`text-[9px] font-sans font-bold tracking-wider uppercase px-1.5 py-0.5 ${
                              hb.id === currentBranchId && isCurrentHead
                                ? 'bg-[#121212] text-[#F4F1EA]'
                                : 'bg-[#EAE6DC] text-[#121212] border border-[#121212]'
                            }`}
                          >
                            HEAD → {hb.name}
                          </span>
                        ))}
                      </div>
                      <span className="text-[10px] text-[#121212]/60 flex items-center gap-1 font-mono shrink-0">
                        <Calendar className="w-3 h-3 text-[#121212]/60" />
                        {new Date(version.timestamp).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>

                    {/* Commit Message */}
                    <p className="font-serif-display text-sm font-bold italic text-[#121212] line-clamp-2 mb-1.5">
                      {version.commitMessage}
                    </p>

                    {version.parentVersionIds.length > 0 && (
                      <p className="text-[10px] font-mono text-[#121212]/60">
                        {version.parentVersionIds.length === 2
                          ? `Merge Parents: Target ${version.parentVersionIds[0].slice(0, 8)} + Source ${version.parentVersionIds[1].slice(0, 8)}`
                          : `Parent: ${version.parentVersionIds.map((p) => p.slice(0, 8)).join(', ')}`}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Selected Version Inspector (5 cols) */}
          {selectedVersion && (
            <div className="md:col-span-5 bg-[#FAF8F5] p-5 flex flex-col justify-between overflow-y-auto">
              <div>
                <div className="text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#121212]/70 pb-2 border-b border-[#121212]/20 mb-4 flex items-center justify-between">
                  <span>Snapshot Inspector</span>
                  <span className="font-mono font-bold text-[#121212] flex items-center gap-1.5">
                    {isLoadingDetails && <Loader2 className="w-3 h-3 animate-spin" />}
                    {selectedVersion.id.slice(0, 8)}
                  </span>
                </div>

                {/* Version Metadata Card */}
                <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-3 mb-4 shadow-[3px_3px_0px_0px_#121212]">
                  <div>
                    <span className="text-[9px] font-sans font-bold uppercase tracking-wider text-[#121212]/60 block mb-1">
                      Commit Message
                    </span>
                    <p className="font-serif-display text-base font-bold italic text-[#121212]">
                      {selectedVersion.commitMessage}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#121212]/20 font-sans">
                    <div>
                      <span className="text-[9px] uppercase font-bold text-[#121212]/60 block">
                        Branch
                      </span>
                      <span className="font-mono font-bold text-[#121212]">
                        {branchMap.get(selectedVersion.branchId)?.name || 'detached'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] uppercase font-bold text-[#121212]/60 block">
                        Author
                      </span>
                      <span className="text-[#121212] flex items-center gap-1 font-medium">
                        <User className="w-3 h-3 text-[#121212]/60" />
                        {selectedVersion.author}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] uppercase font-bold text-[#121212]/60 block">
                        {selectedVersion.parentVersionIds.length === 2 ? 'Merge Parents' : 'Parent'}
                      </span>
                      <span className="font-mono text-[#121212]/80 text-[10px]">
                        {selectedVersion.parentVersionIds.length === 2
                          ? `Target ${selectedVersion.parentVersionIds[0].slice(0, 8)} + Merged Source ${selectedVersion.parentVersionIds[1].slice(0, 8)}`
                          : selectedVersion.parentVersionIds.length > 0
                            ? selectedVersion.parentVersionIds.map((p) => p.slice(0, 8)).join(', ')
                            : 'Root Snapshot'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[9px] uppercase font-bold text-[#121212]/60 block">
                        Timestamp
                      </span>
                      <span className="text-[#121212]/80 text-[10px] font-mono">
                        {new Date(selectedVersion.timestamp).toLocaleString(undefined, {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Structural Summary */}
                <div className="space-y-2 mb-4">
                  <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]/70 block">
                    Snapshot Footprint
                  </span>
                  <div className="bg-[#F4F1EA] border border-[#121212] p-3 text-xs text-[#121212] font-editorial-body">
                    {selectedVersion.changeSummary[0] || 'Immutable canonical resume snapshot.'}
                  </div>
                </div>

                {/* Resume Entity Count Stats */}
                <div className="grid grid-cols-3 gap-2 text-center text-xs mb-4">
                  <div className="bg-[#F4F1EA] border border-[#121212] p-2 shadow-[2px_2px_0px_0px_#121212]">
                    <span className="text-[9px] text-[#121212]/60 uppercase font-bold block">
                      Roles
                    </span>
                    <span className="font-serif-display font-bold text-base text-[#121212]">
                      {selectedVersion.resumeData.experience?.length || 0}
                    </span>
                  </div>
                  <div className="bg-[#F4F1EA] border border-[#121212] p-2 shadow-[2px_2px_0px_0px_#121212]">
                    <span className="text-[9px] text-[#121212]/60 uppercase font-bold block">
                      Projects
                    </span>
                    <span className="font-serif-display font-bold text-base text-[#121212]">
                      {selectedVersion.resumeData.projects?.length || 0}
                    </span>
                  </div>
                  <div className="bg-[#F4F1EA] border border-[#121212] p-2 shadow-[2px_2px_0px_0px_#121212]">
                    <span className="text-[9px] text-[#121212]/60 uppercase font-bold block">
                      Skills
                    </span>
                    <span className="font-serif-display font-bold text-base text-[#121212]">
                      {selectedVersion.resumeData.skillCategories?.reduce(
                        (acc, c) => acc + c.skills.length,
                        0
                      ) || 0}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-3 border-t border-[#121212]/20 font-sans">
                {pendingOverwriteAction && (
                  <div
                    role="alert"
                    className="bg-[#FFF8E6] border border-[#946B12] p-3 space-y-2 text-xs text-[#121212]"
                  >
                    <p className="font-bold text-[#946B12] uppercase text-[10px] tracking-wider">
                      Unsaved Local Draft Protection
                    </p>
                    <p>
                      You have uncommitted edits on <code>{currentBranchName}</code>.{' '}
                      {pendingOverwriteAction === 'checkout'
                        ? `Loading snapshot ${selectedVersion.id.slice(0, 8)} into your editor will replace your current unsaved draft.`
                        : `Restoring snapshot ${selectedVersion.id.slice(0, 8)} creates a new commit and clears your current unsaved draft.`}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={async () => {
                          const action = pendingOverwriteAction;
                          setPendingOverwriteAction(null);
                          if (action === 'checkout') {
                            await onCheckoutToDraft(selectedVersion.id);
                          } else {
                            await onRestoreToCommit(selectedVersion.id);
                          }
                          onClose();
                        }}
                        className="px-2.5 py-1 bg-[#8B261D] text-[#F4F1EA] text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                      >
                        {pendingOverwriteAction === 'checkout'
                          ? 'Replace Draft & Load Snapshot'
                          : 'Discard Draft & Restore Commit'}
                      </button>
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => setPendingOverwriteAction(null)}
                        className="px-2.5 py-1 bg-[#FAF8F5] border border-[#121212] text-[#121212] text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                      >
                        Cancel (Keep Draft)
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isMutating}
                  onClick={async () => {
                    if (hasUncommittedChanges) {
                      setPendingOverwriteAction('checkout');
                      return;
                    }
                    await onCheckoutToDraft(selectedVersion.id);
                    onClose();
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-[#121212] hover:bg-[#2A2A2A] disabled:opacity-60 text-[#F4F1EA] font-bold text-xs uppercase tracking-[0.15em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] transition-all cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Load into Draft ({selectedVersion.id.slice(0, 8)})</span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => {
                      onCompareWithVersion(selectedVersion.id);
                      onClose();
                    }}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] text-xs font-bold uppercase shadow-[2px_2px_0px_0px_#121212] transition-all cursor-pointer"
                  >
                    <ArrowRight className="w-3 h-3 text-[#121212]" />
                    <span>Diff vs HEAD</span>
                  </button>

                  <button
                    type="button"
                    disabled={isMutating}
                    onClick={() => {
                      onCreateBranchFromVersion(selectedVersion.id);
                      onClose();
                    }}
                    className="flex items-center justify-center gap-1.5 py-1.5 px-2 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] text-xs font-bold uppercase shadow-[2px_2px_0px_0px_#121212] transition-all cursor-pointer"
                  >
                    <GitFork className="w-3 h-3 text-[#121212]" />
                    <span>Fork Branch</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isMutating || selectedVersion.id === currentVersionId}
                  onClick={async () => {
                    if (hasUncommittedChanges) {
                      setPendingOverwriteAction('restore');
                      return;
                    }
                    await onRestoreToCommit(selectedVersion.id);
                    onClose();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-[#8B261D]/10 hover:bg-[#8B261D]/20 disabled:opacity-45 text-[#8B261D] border border-[#8B261D]/40 text-xs font-bold uppercase transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 text-[#8B261D]" />
                  <span>Restore as New Commit</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

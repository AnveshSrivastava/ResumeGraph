import React from 'react';
import { AlertCircle, GitCommit, Loader2, ShieldCheck, X } from 'lucide-react';
import type { ApiCommitEntity, ApiJobApplicationSummary } from '../types/api';
import type { ResumeData } from '../types/resume';
import { ResumePreview } from './ResumePreview';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface SubmittedResumeModalProps {
  resumeId: string;
  application: ApiJobApplicationSummary;
  fallbackDraftData: ResumeData;
  onFetchCommitSnapshot: (commitId: string, signal?: AbortSignal) => Promise<ApiCommitEntity>;
  onClose: () => void;
}

export const SubmittedResumeModal: React.FC<SubmittedResumeModalProps> = ({
  resumeId,
  application,
  fallbackDraftData,
  onFetchCommitSnapshot,
  onClose,
}) => {
  const [commit, setCommit] = React.useState<ApiCommitEntity | null>(null);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [error, setError] = React.useState<string | null>(null);

  const branchLabel =
    application.branchDisplayName ??
    application.submittedBranchName ??
    'Detached Commit';

  React.useEffect(() => {
    if (!application.commitId) {
      setError('No immutable commit snapshot is linked to this record.');
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setCommit(null);

    void onFetchCommitSnapshot(application.commitId, controller.signal)
      .then((fetched) => {
        if (!controller.signal.aborted) {
          setCommit(fetched);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load the submitted resume commit snapshot.'
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [resumeId, application.id, application.commitId, onFetchCommitSnapshot]);

  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  useAccessibleModal(true, onClose, dialogRef);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#121212]/75 backdrop-blur-sm flex items-center justify-center p-4 print-modal-root"
      role="dialog"
      aria-modal="true"
      aria-labelledby="submitted-resume-modal-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] shadow-[8px_8px_0px_0px_#121212] w-full max-w-6xl h-[92vh] flex flex-col overflow-hidden print-modal-root"
      >
        {/* Modal Chrome Header (Explicitly hidden in @media print) */}
        <div className="no-print print:hidden px-5 py-3.5 border-b border-[#121212] bg-[#F4F1EA] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#264634]" />
              <h3
                id="submitted-resume-modal-title"
                className="font-serif-display font-bold text-lg italic text-[#121212]"
              >
                Submitted Resume Inspection — {application.company} ({application.jobTitle})
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#121212]/75">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#FAF8F5] border border-[#121212]">
                <GitCommit className="w-3 h-3" />
                {application.commitId?.slice(0, 8) ?? 'N/A'}
              </span>
              <span>Track: {branchLabel}</span>
              {application.isBranchDetached && (
                <span className="px-1.5 py-0.5 bg-[#FFFBEB] border border-[#946B12] text-[#78350F]">
                  Branch Detached
                </span>
              )}
              {application.appliedDate && <span>Applied: {application.appliedDate}</span>}
              <span className="text-[#264634]">
                Read-only historical view — active draft and branch remain untouched
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 bg-[#121212] text-[#F4F1EA] hover:bg-[#2A2A2A] text-xs font-sans font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close Inspection</span>
          </button>
        </div>

        {/* Body */}
        {loading && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-10 text-xs font-mono text-[#121212]/70 no-print print:hidden">
            <Loader2 className="w-6 h-6 animate-spin text-[#121212]" />
            <span>Loading immutable PostgreSQL commit snapshot...</span>
          </div>
        )}

        {error && !loading && (
          <div className="flex-1 flex items-center justify-center p-8 no-print print:hidden">
            <div
              role="alert"
              className="max-w-md bg-[#FEF2F2] border border-[#991B1B] p-5 text-xs text-[#991B1B] space-y-2"
            >
              <div className="flex items-center gap-2 font-bold uppercase">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Unable to Load Submitted Commit</span>
              </div>
              <p>{error}</p>
            </div>
          </div>
        )}

        {commit && !loading && !error && (
          <ResumePreview
            resumeId={resumeId}
            branchName={branchLabel}
            draftResumeData={fallbackDraftData}
            hasUncommittedChanges={false}
            headCommit={commit}
            versions={[]}
            onFetchCommitSnapshot={onFetchCommitSnapshot}
            lockedCommitMode={{ commit, branchLabel }}
          />
        )}
      </div>
    </div>
  );
};

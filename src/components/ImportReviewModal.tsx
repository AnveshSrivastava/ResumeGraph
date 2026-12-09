import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { ApiCreateResumeRequest, ApiParsedResumeImport } from '../types/api';
import type { ResumeData } from '../types/resume';
import { API_CORE_SECTION_KEYS } from '../types/api';
import {
  fromApiSnapshotToUiResumeData,
  toApiCreateResumeInput,
  validateResumeForPersistence,
} from '../utils/resumeAdapter';
import { ResumeEditor } from './ResumeEditor';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

export type ImportReviewModalState =
  | { status: 'closed' }
  | { status: 'parsing'; fileName: string }
  | { status: 'parsed'; preview: ApiParsedResumeImport }
  | {
      status: 'ai_failed_extracted';
      fileName: string;
      extractedText: string;
      pageCount?: number;
      errorCode: string;
      errorMessage: string;
    }
  | { status: 'error'; fileName: string; errorMessage: string };

interface ImportReviewModalProps {
  state: ImportReviewModalState;
  isSubmitting: boolean;
  onClose: () => void;
  onRetryStructuring: (extractedText: string, fileName: string) => Promise<void>;
  onConfirmImport: (payload: ApiCreateResumeRequest, idempotencyKey: string) => Promise<void>;
}

function createEmptyUiDraft(): ResumeData {
  return {
    id: 'import-draft-local',
    versionId: 'import-draft-v0',
    branchId: 'main',
    schemaVersion: 2,
    profile: {
      fullName: '',
      title: '',
      email: '',
      phone: '',
      location: '',
    },
    summary: { text: '' },
    links: [],
    experience: [],
    education: [],
    projects: [],
    skillCategories: [],
    certifications: [],
    achievements: [],
    publications: [],
    customSections: [],
    sectionOrder: [...API_CORE_SECTION_KEYS],
    visibleSections: {
      summary: true,
      links: true,
      experience: true,
      education: true,
      projects: true,
      skills: true,
      certifications: true,
      achievements: true,
      publications: true,
    },
  };
}

function makeFreshIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `import-${crypto.randomUUID()}`;
  }
  return `import-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const ImportReviewModal: React.FC<ImportReviewModalProps> = ({
  state,
  isSubmitting,
  onClose,
  onRetryStructuring,
  onConfirmImport,
}) => {
  const [title, setTitle] = React.useState('');
  const [initialCommitMessage, setInitialCommitMessage] = React.useState(
    'Initial commit from reviewed import'
  );
  const [reviewDraft, setReviewDraft] = React.useState<ResumeData | null>(null);
  const [showRawText, setShowRawText] = React.useState(false);
  const [manualFallbackActive, setManualFallbackActive] = React.useState(false);
  const [confirmErrors, setConfirmErrors] = React.useState<string[]>([]);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isRetryingAi, setIsRetryingAi] = React.useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = React.useState(false);
  const initialDraftJsonRef = React.useRef<string | null>(null);
  const dialogRef = React.useRef<HTMLDivElement | null>(null);

  // Track stable idempotency key per distinct payload so double-clicks / retries replay cleanly
  const idempotencyStateRef = React.useRef<{ signature: string; key: string }>({
    signature: '',
    key: makeFreshIdempotencyKey(),
  });
  const submitLockRef = React.useRef(false);

  React.useEffect(() => {
    setConfirmErrors([]);
    setSubmitError(null);
    setManualFallbackActive(false);

    if (state.status === 'parsed') {
      const uiDraft = fromApiSnapshotToUiResumeData(state.preview.draft, {
        resumeId: 'import-preview-local',
        branchId: 'main',
        versionId: 'import-preview-v0',
      });
      setTitle(state.preview.suggestedTitle);
      setInitialCommitMessage(`Initial commit from imported file: ${state.preview.fileName}`);
      setReviewDraft(uiDraft);
      initialDraftJsonRef.current = JSON.stringify(uiDraft);
      setConfirmDiscardOpen(false);
      setShowRawText(
        state.preview.unmappedLines.length > 0 || state.preview.warnings.length > 0
      );
      idempotencyStateRef.current = {
        signature: '',
        key: makeFreshIdempotencyKey(),
      };
    } else if (state.status === 'ai_failed_extracted') {
      const baseName = state.fileName.replace(/\.(pdf|docx)$/i, '').trim() || 'Imported Resume';
      setTitle(baseName);
      setInitialCommitMessage(`Initial commit from manual review: ${state.fileName}`);
      setReviewDraft(null);
      initialDraftJsonRef.current = null;
      setConfirmDiscardOpen(false);
      setShowRawText(true);
      idempotencyStateRef.current = {
        signature: '',
        key: makeFreshIdempotencyKey(),
      };
    } else if (state.status === 'closed') {
      setReviewDraft(null);
      initialDraftJsonRef.current = null;
      setConfirmDiscardOpen(false);
      setConfirmErrors([]);
      setSubmitError(null);
      setManualFallbackActive(false);
    }
  }, [state]);

  const hasDirtyImportChanges = Boolean(
    reviewDraft &&
      ((initialDraftJsonRef.current !== null &&
        JSON.stringify(reviewDraft) !== initialDraftJsonRef.current) ||
        (initialDraftJsonRef.current === null && state.status === 'ai_failed_extracted'))
  );

  const handleRequestClose = React.useCallback(() => {
    if (isSubmitting || isRetryingAi) return;
    if (hasDirtyImportChanges && !confirmDiscardOpen) {
      setConfirmDiscardOpen(true);
      return;
    }
    setConfirmDiscardOpen(false);
    onClose();
  }, [confirmDiscardOpen, hasDirtyImportChanges, isRetryingAi, isSubmitting, onClose]);

  useAccessibleModal(state.status !== 'closed', handleRequestClose, dialogRef);

  if (state.status === 'closed') return null;

  const canConfirmDraft =
    (state.status === 'parsed' || (state.status === 'ai_failed_extracted' && manualFallbackActive)) &&
    reviewDraft !== null;

  const extractedText =
    state.status === 'parsed'
      ? state.preview.extractedText
      : state.status === 'ai_failed_extracted'
        ? state.extractedText
        : '';

  const handleStartManualEntry = () => {
    setReviewDraft(createEmptyUiDraft());
    setManualFallbackActive(true);
    setConfirmErrors([]);
    setSubmitError(null);
  };

  const handleRetryAi = async () => {
    if (state.status !== 'ai_failed_extracted') return;
    setIsRetryingAi(true);
    setSubmitError(null);
    try {
      await onRetryStructuring(state.extractedText, state.fileName);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Retry of AI structuring failed.'
      );
    } finally {
      setIsRetryingAi(false);
    }
  };

  const handleConfirm = async () => {
    if (!reviewDraft || submitLockRef.current || isSubmitting) return;

    const trimmedTitle = title.trim();
    const trimmedCommit = initialCommitMessage.trim() || 'Initial commit from imported resume';
    const errors = validateResumeForPersistence(reviewDraft);
    if (!trimmedTitle) {
      errors.unshift('Resume title is required before creating the resume.');
    }

    if (errors.length > 0) {
      setConfirmErrors(errors);
      return;
    }

    setConfirmErrors([]);
    setSubmitError(null);
    const payload: ApiCreateResumeRequest = {
      title: trimmedTitle.slice(0, 255),
      data: toApiCreateResumeInput(reviewDraft),
      initialCommitMessage: trimmedCommit.slice(0, 500),
    };

    const payloadSignature = JSON.stringify(payload);
    if (idempotencyStateRef.current.signature !== payloadSignature) {
      idempotencyStateRef.current = {
        signature: payloadSignature,
        key: makeFreshIdempotencyKey(),
      };
    }

    submitLockRef.current = true;
    try {
      await onConfirmImport(payload, idempotencyStateRef.current.key);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to create resume from import review.'
      );
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-[#121212]/75 backdrop-blur-sm no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-review-modal-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-6xl h-[92vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <Upload className="w-4 h-4 text-[#264634]" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block">
                ISOLATED IMPORT REVIEW — NO PERSISTENCE UNTIL CONFIRMED
              </span>
              <h2
                id="import-review-modal-title"
                className="font-serif-display text-xl font-bold italic text-[#121212]"
              >
                {state.status === 'parsing'
                  ? `Inspecting "${state.fileName}"...`
                  : state.status === 'parsed'
                    ? `Review Structured Import: ${state.preview.fileName}`
                    : state.status === 'ai_failed_extracted'
                      ? `Text Extracted, AI Structuring Failed: ${state.fileName}`
                      : `Import Failed: ${state.fileName}`}
              </h2>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting || isRetryingAi}
            onClick={handleRequestClose}
            className="p-1.5 text-[#121212] hover:opacity-60 disabled:opacity-40 cursor-pointer"
            aria-label="Cancel import review"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {confirmDiscardOpen && (
          <div
            role="alert"
            className="px-5 py-2.5 bg-[#FFFBEB] border-b border-[#946B12] text-xs text-[#78350F] flex flex-wrap items-center justify-between gap-3"
          >
            <span className="font-semibold">
              You have unconfirmed edits inside this import review. Closing discards these temporary import edits.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="px-2.5 py-1 bg-[#FAF8F5] border border-[#121212] text-[#121212] font-bold uppercase text-[10px] cursor-pointer"
              >
                Keep Reviewing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose();
                }}
                className="px-2.5 py-1 bg-[#991B1B] text-[#FAF8F5] border border-[#991B1B] font-bold uppercase text-[10px] cursor-pointer"
              >
                Discard Import Review
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {state.status === 'parsing' && (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-[#121212]" />
              <p className="font-serif-display text-lg font-bold italic text-[#121212]">
                Extracting text and structuring resume sections...
              </p>
              <p className="font-editorial-body text-xs text-[#121212]/70 max-w-md italic">
                Your existing workspace and any unsaved local drafts remain untouched until you review and explicitly confirm.
              </p>
            </div>
          )}

          {state.status === 'error' && (
            <div className="flex-1 flex flex-col items-center justify-center p-8">
              <div className="max-w-lg w-full bg-[#FEF2F2] border border-[#991B1B] p-5 space-y-3 shadow-[4px_4px_0px_0px_#991B1B]">
                <div className="flex items-start gap-2 text-[#991B1B]">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="font-sans font-bold text-sm uppercase tracking-wider">
                      Document Could Not Be Imported
                    </h3>
                    <p className="text-xs leading-relaxed">{state.errorMessage}</p>
                  </div>
                </div>
                <p className="text-[11px] text-[#121212]/75 font-editorial-body italic">
                  Nothing was created in PostgreSQL, and your active resume draft was preserved.
                </p>
              </div>
            </div>
          )}

          {state.status === 'ai_failed_extracted' && !manualFallbackActive && (
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div
                role="alert"
                className="bg-[#FEF2F2] border border-[#991B1B] p-4 space-y-2 shadow-[3px_3px_0px_0px_#991B1B]"
              >
                <div className="flex items-start gap-2 text-[#991B1B]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-sans text-xs font-bold uppercase tracking-wider">
                      Text extraction succeeded, but AI structuring failed ({state.errorCode})
                    </p>
                    <p className="text-xs mt-1">{state.errorMessage}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isRetryingAi}
                    onClick={handleRetryAi}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                  >
                    {isRetryingAi ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Retry AI Structuring</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStartManualEntry}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Enter & Edit Manually with Raw Text</span>
                  </button>
                </div>
              </div>

              {submitError && (
                <div className="p-3 bg-[#FEF2F2] border border-[#991B1B] text-xs text-[#991B1B]">
                  {submitError}
                </div>
              )}

              <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-2">
                <span className="font-sans text-[10px] font-bold uppercase tracking-wider text-[#121212]">
                  Preserved Extracted Document Text ({state.extractedText.length} chars
                  {state.pageCount ? ` • ${state.pageCount} page(s)` : ''})
                </span>
                <pre className="p-3 bg-[#FAF8F5] border border-[#121212]/30 font-mono text-xs whitespace-pre-wrap max-h-96 overflow-y-auto text-[#121212]">
                  {state.extractedText}
                </pre>
              </div>
            </div>
          )}

          {canConfirmDraft && reviewDraft && (
            <>
              {/* Title, Metadata & Review Warnings */}
              <div className="px-5 py-3 border-b border-[#121212] bg-[#FAF8F5] space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-5">
                    <label
                      htmlFor="import-review-title-input"
                      className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
                    >
                      New Resume Title *
                    </label>
                    <input
                      id="import-review-title-input"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-1.5 text-xs text-[#121212] font-semibold"
                    />
                  </div>
                  <div className="md:col-span-5">
                    <label
                      htmlFor="import-review-commit-input"
                      className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
                    >
                      Initial Commit Message
                    </label>
                    <input
                      id="import-review-commit-input"
                      type="text"
                      value={initialCommitMessage}
                      onChange={(e) => setInitialCommitMessage(e.target.value)}
                      className="w-full bg-[#FAF8F5] border border-[#121212] px-3 py-1.5 text-xs text-[#121212]"
                    />
                  </div>
                  <div className="md:col-span-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowRawText((v) => !v)}
                      className="w-full px-3 py-1.5 bg-[#F4F1EA] hover:bg-[#EAE6DC] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer"
                    >
                      {showRawText ? 'Hide Raw Text' : 'Inspect Raw Text'}
                    </button>
                  </div>
                </div>

                {state.status === 'parsed' &&
                  (state.preview.warnings.length > 0 || state.preview.unmappedLines.length > 0) && (
                    <div className="bg-[#FFFBEB] border border-[#946B12] p-2.5 text-xs text-[#78350F] space-y-1">
                      <div className="flex items-center gap-1.5 font-sans font-bold text-[10px] uppercase tracking-wider">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Extraction & Coverage Review Notices</span>
                      </div>
                      {state.preview.warnings.map((w, i) => (
                        <p key={i} className="text-[11px]">
                          • {w}
                        </p>
                      ))}
                      {state.preview.unmappedLines.length > 0 && (
                        <details className="text-[11px] pt-0.5">
                          <summary className="cursor-pointer font-semibold underline">
                            View {state.preview.unmappedLines.length} unmapped extracted line(s)
                          </summary>
                          <ul className="mt-1 pl-4 list-disc font-mono text-[10px] space-y-0.5 max-h-28 overflow-y-auto">
                            {state.preview.unmappedLines.map((line, idx) => (
                              <li key={idx}>{line}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  )}

                {confirmErrors.length > 0 && (
                  <div
                    role="alert"
                    className="bg-[#FEF2F2] border border-[#991B1B] p-2.5 text-xs text-[#991B1B] space-y-0.5"
                  >
                    <p className="font-bold text-[10px] uppercase tracking-wider">
                      Please resolve required fields before creating the resume:
                    </p>
                    {confirmErrors.map((err, i) => (
                      <p key={i}>• {err}</p>
                    ))}
                  </div>
                )}

                {submitError && (
                  <div
                    role="alert"
                    className="bg-[#FEF2F2] border border-[#991B1B] p-2.5 text-xs text-[#991B1B]"
                  >
                    {submitError}
                  </div>
                )}
              </div>

              {/* Isolated Editor + Optional Raw Extracted Text Pane */}
              <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
                <div className="flex-1 flex overflow-hidden">
                  <ResumeEditor
                    resumeData={reviewDraft}
                    onChange={setReviewDraft}
                    hideAiOptimizer
                  />
                </div>
                {showRawText && extractedText && (
                  <aside className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-[#121212] bg-[#F4F1EA] p-4 flex flex-col overflow-hidden">
                    <span className="font-sans text-[10px] font-bold uppercase tracking-wider text-[#121212] block mb-2">
                      Extracted Raw Text Reference
                    </span>
                    <pre className="flex-1 overflow-y-auto p-2.5 bg-[#FAF8F5] border border-[#121212]/40 font-mono text-[11px] whitespace-pre-wrap text-[#121212] leading-relaxed">
                      {extractedText}
                    </pre>
                  </aside>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#121212] bg-[#F4F1EA] flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] font-editorial-body italic text-[#121212]/75">
            Active workspace resume and any unsaved local drafts remain untouched on cancel.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSubmitting || isRetryingAi}
              onClick={onClose}
              className="px-4 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            {canConfirmDraft && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirm}
                className="flex items-center gap-1.5 px-5 py-1.5 bg-[#264634] hover:bg-[#1b3225] text-[#F4F1EA] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] text-xs font-sans font-bold uppercase tracking-wider cursor-pointer disabled:opacity-60"
              >
                {isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{isSubmitting ? 'Creating Resume...' : 'Confirm & Save Resume'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

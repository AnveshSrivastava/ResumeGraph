import React from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileJson,
  FileText,
  GitCommit,
  Loader2,
  Printer,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ApiCommitEntity, ApiResumeData } from '../types/api';
import type { ResumeData, ResumeVersion } from '../types/resume';
import { toApiDraftSnapshotForAnalysis } from '../utils/resumeAdapter';
import {
  buildExportFilename,
  buildPlainTextResume,
  buildStructuredJsonExport,
  formatDisplayUrl,
  isSectionVisible,
  sanitizeExternalUrl,
  triggerDownloadFile,
} from '../utils/resumeExport';

interface ResumePreviewProps {
  resumeId: string;
  branchName: string;
  draftResumeData: ResumeData;
  draftBaseCommitId?: string | null;
  hasUnknownDraftBase?: boolean;
  hasUncommittedChanges: boolean;
  headCommit: ApiCommitEntity;
  versions: ResumeVersion[];
  onFetchCommitSnapshot: (commitId: string, signal?: AbortSignal) => Promise<ApiCommitEntity>;
  lockedCommitMode?: {
    commit: ApiCommitEntity;
    branchLabel: string;
  };
}

const SafeExternalLink: React.FC<{ url?: string; label?: string; className?: string }> = ({
  url,
  label,
  className = 'text-[#121212] underline font-medium',
}) => {
  if (!url?.trim()) return null;
  const safe = sanitizeExternalUrl(url);
  const text = label || formatDisplayUrl(url);
  if (!safe) {
    return <span className="text-[#121212]/70 font-mono">{text}</span>;
  }
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>
      {text}
    </a>
  );
};

function formatRange(startDate?: string, endDate?: string, isCurrent?: boolean): string {
  const s = startDate?.trim() || '';
  const e = isCurrent ? 'Present' : endDate?.trim() || '';
  if (s && e) return `${s} – ${e}`;
  return s || e;
}

export const ResumePreview: React.FC<ResumePreviewProps> = ({
  resumeId,
  branchName,
  draftResumeData,
  draftBaseCommitId,
  hasUnknownDraftBase = false,
  hasUncommittedChanges,
  headCommit,
  versions,
  onFetchCommitSnapshot,
  lockedCommitMode,
}) => {
  const isLockedCommit = Boolean(lockedCommitMode);
  const [sourceType, setSourceType] = React.useState<'working_draft' | 'commit'>(
    lockedCommitMode ? 'commit' : hasUncommittedChanges ? 'working_draft' : 'commit'
  );
  const [selectedCommitId, setSelectedCommitId] = React.useState<string>(
    lockedCommitMode ? lockedCommitMode.commit.id : headCommit.id
  );
  const [commitCache, setCommitCache] = React.useState<Record<string, ApiCommitEntity>>({
    [lockedCommitMode ? lockedCommitMode.commit.id : headCommit.id]: lockedCommitMode
      ? lockedCommitMode.commit
      : headCommit,
  });
  const [isLoadingCommit, setIsLoadingCommit] = React.useState(false);
  const [commitLoadError, setCommitLoadError] = React.useState<string | null>(null);

  const [template, setTemplate] = React.useState<'editorial' | 'modern' | 'minimal'>('editorial');
  const [pageSize, setPageSize] = React.useState<'a4' | 'letter'>('a4');
  const [zoomLevel, setZoomLevel] = React.useState<number>(100);
  const [includePrintFooter, setIncludePrintFooter] = React.useState<boolean>(true);

  const [copiedText, setCopiedText] = React.useState(false);
  const [copiedJson, setCopiedJson] = React.useState(false);
  const [exportError, setExportError] = React.useState<string | null>(null);
  const [showJsonModal, setShowJsonModal] = React.useState(false);
  const [includeHiddenJson, setIncludeHiddenJson] = React.useState(true);

  const activeContextRef = React.useRef({ resumeId, headCommitId: headCommit.id });
  activeContextRef.current = { resumeId, headCommitId: headCommit.id };

  // Reset commit cache and default target when switching resumes, branch HEADs, or locked inspection target
  React.useEffect(() => {
    if (lockedCommitMode) {
      setSourceType('commit');
      setCommitCache({ [lockedCommitMode.commit.id]: lockedCommitMode.commit });
      setSelectedCommitId(lockedCommitMode.commit.id);
      setCommitLoadError(null);
      setExportError(null);
      return;
    }
    setCommitCache({ [headCommit.id]: headCommit });
    setSelectedCommitId(headCommit.id);
    setCommitLoadError(null);
    setExportError(null);
  }, [resumeId, headCommit, lockedCommitMode]);

  // Fetch immutable commit snapshot lazily when selecting an older historical commit
  React.useEffect(() => {
    if (lockedCommitMode || sourceType !== 'commit') return;
    if (commitCache[selectedCommitId]) return;

    const controller = new AbortController();
    const requestResumeId = resumeId;
    const requestCommitId = selectedCommitId;
    setIsLoadingCommit(true);
    setCommitLoadError(null);

    void onFetchCommitSnapshot(requestCommitId, controller.signal)
      .then((commitEntity) => {
        if (
          controller.signal.aborted ||
          activeContextRef.current.resumeId !== requestResumeId
        ) {
          return;
        }
        setCommitCache((prev) => ({ ...prev, [requestCommitId]: commitEntity }));
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setCommitLoadError(
          err instanceof Error ? err.message : 'Failed to load immutable commit snapshot.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingCommit(false);
        }
      });

    return () => controller.abort();
  }, [sourceType, selectedCommitId, commitCache, resumeId, onFetchCommitSnapshot]);

  const effectiveSourceType = lockedCommitMode ? 'commit' : sourceType;
  const effectiveBranchLabel = lockedCommitMode ? lockedCommitMode.branchLabel : branchName;
  const activeCommitEntity = lockedCommitMode
    ? lockedCommitMode.commit
    : (commitCache[selectedCommitId] ?? headCommit);
  const activeCanonicalData: ApiResumeData = React.useMemo(() => {
    if (effectiveSourceType === 'commit') {
      return activeCommitEntity.snapshot;
    }
    return toApiDraftSnapshotForAnalysis(draftResumeData);
  }, [effectiveSourceType, activeCommitEntity, draftResumeData]);

  const jsonEnvelope = React.useMemo(
    () =>
      buildStructuredJsonExport({
        canonicalSnapshot: activeCanonicalData,
        sourceType: effectiveSourceType,
        resumeId,
        branchName: effectiveBranchLabel,
        ...(effectiveSourceType === 'commit' ? { commitId: activeCommitEntity.id } : {}),
        ...(effectiveSourceType === 'working_draft'
          ? {
              draftBaseCommitId,
              hasUnknownDraftBase,
            }
          : {}),
        includeHiddenSections: includeHiddenJson,
      }),
    [
      activeCanonicalData,
      effectiveSourceType,
      resumeId,
      effectiveBranchLabel,
      activeCommitEntity.id,
      draftBaseCommitId,
      hasUnknownDraftBase,
      includeHiddenJson,
    ]
  );

  const handlePrint = () => {
    setExportError(null);
    const previousTitle = document.title;
    const targetTitle = buildExportFilename({
      fullName: activeCanonicalData.personalInfo.fullName,
      branchName: effectiveBranchLabel,
      sourceType: effectiveSourceType,
      commitId: activeCommitEntity.id,
    });

    let restored = false;
    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      document.title = previousTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };

    document.title = targetTitle;
    window.addEventListener('afterprint', restoreTitle);

    try {
      window.print();
    } catch (err) {
      restoreTitle();
      setExportError(err instanceof Error ? err.message : 'Browser print dialog failed.');
      return;
    }

    // Fallback restoration in environments where afterprint does not fire synchronously
    setTimeout(restoreTitle, 1500);
  };

  const handleCopyPlaintext = async () => {
    setExportError(null);
    const plain = buildPlainTextResume(activeCanonicalData);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API is unavailable in this browser context.');
      }
      await navigator.clipboard.writeText(plain);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2500);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? `Clipboard copy failed: ${err.message}. Use Download .TXT instead.`
          : 'Clipboard copy failed. Use Download .TXT instead.'
      );
    }
  };

  const handleDownloadPlaintext = () => {
    setExportError(null);
    try {
      const plain = buildPlainTextResume(activeCanonicalData);
      const filename = buildExportFilename({
        fullName: activeCanonicalData.personalInfo.fullName,
        branchName,
        sourceType,
        commitId: activeCommitEntity.id,
        extension: 'txt',
      });
      triggerDownloadFile(filename, plain, 'text/plain;charset=utf-8');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to download plaintext file.');
    }
  };

  const handleCopyJson = async () => {
    setExportError(null);
    const serialized = JSON.stringify(jsonEnvelope, null, 2);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API is unavailable in this browser context.');
      }
      await navigator.clipboard.writeText(serialized);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 2500);
    } catch (err) {
      setExportError(
        err instanceof Error
          ? `JSON clipboard copy failed: ${err.message}. Use Download .JSON instead.`
          : 'JSON clipboard copy failed.'
      );
    }
  };

  const handleDownloadJson = () => {
    setExportError(null);
    try {
      const serialized = JSON.stringify(jsonEnvelope, null, 2);
      const filename = buildExportFilename({
        fullName: activeCanonicalData.personalInfo.fullName,
        branchName,
        sourceType,
        commitId: activeCommitEntity.id,
        extension: 'json',
      });
      triggerDownloadFile(filename, serialized, 'application/json;charset=utf-8');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to download JSON file.');
    }
  };

  const customSectionsMap = React.useMemo(
    () => new Map(activeCanonicalData.customSections.map((cs) => [cs.id, cs])),
    [activeCanonicalData.customSections]
  );

  let renderedSectionNumber = 0;
  const nextSectionLabel = () => {
    renderedSectionNumber += 1;
    return String(renderedSectionNumber).padStart(2, '0');
  };

  const headingRuleClass =
    template === 'minimal'
      ? 'flex items-baseline gap-2 pb-1 border-b border-[#121212] mb-2.5 print-section-heading'
      : 'flex items-baseline gap-2 pb-1 border-b border-[#121212] mb-2.5 print-section-heading';

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#F4F1EA] print-flow-root">
      {/* Print @page geometry rule (A4 default, Letter optional) */}
      <style media="print">{`@page { size: ${pageSize === 'a4' ? 'A4' : 'letter'}; margin: 14mm; }`}</style>

      {/* Top Toolbar (Hidden in print) */}
      <div className="no-print print:hidden bg-[#F4F1EA] border-b border-[#121212] px-4 md:px-8 py-3 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Source Selector: Locked Submitted Commit OR Working Draft vs Immutable Commit */}
          {isLockedCommit && lockedCommitMode ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-bold uppercase px-2 py-1 bg-[#121212] text-[#F4F1EA] flex items-center gap-1.5">
                <GitCommit className="w-3 h-3" />
                <span>Immutable Submitted Snapshot</span>
              </span>
              <span className="font-mono text-[10px] px-2 py-1 border border-[#121212] bg-[#FAF8F5] text-[#121212]">
                {lockedCommitMode.branchLabel} @ {lockedCommitMode.commit.id.slice(0, 8)} —{' '}
                {lockedCommitMode.commit.message}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-sans text-[10px] font-bold uppercase tracking-[0.18em] text-[#121212]/70">
                Source:
              </span>
              <div className="flex items-center bg-[#FAF8F5] border border-[#121212] p-0.5 shadow-[2px_2px_0px_0px_#121212]">
                <button
                  type="button"
                  onClick={() => setSourceType('working_draft')}
                  className={`px-2.5 py-1 font-sans text-[10px] font-bold uppercase tracking-wider cursor-pointer ${
                    sourceType === 'working_draft'
                      ? 'bg-[#121212] text-[#F4F1EA]'
                      : 'text-[#121212]/75 hover:text-[#121212]'
                  }`}
                >
                  Working Draft{hasUncommittedChanges ? ' *' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceType('commit')}
                  className={`px-2.5 py-1 font-sans text-[10px] font-bold uppercase tracking-wider cursor-pointer ${
                    sourceType === 'commit'
                      ? 'bg-[#121212] text-[#F4F1EA]'
                      : 'text-[#121212]/75 hover:text-[#121212]'
                  }`}
                >
                  Immutable Commit
                </button>
              </div>

              {sourceType === 'commit' ? (
                <div className="flex items-center gap-1.5">
                  <GitCommit className="w-3.5 h-3.5 text-[#121212]" />
                  <select
                    aria-label="Select immutable commit snapshot to preview"
                    value={selectedCommitId}
                    onChange={(e) => setSelectedCommitId(e.target.value)}
                    className="bg-[#FAF8F5] border border-[#121212] px-2 py-1 text-[11px] font-mono text-[#121212] max-w-[260px]"
                  >
                    {versions.length > 0 ? (
                      versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.id.slice(0, 8)} — {v.commitMessage.slice(0, 32)}
                        </option>
                      ))
                    ) : (
                      <option value={headCommit.id}>
                        {headCommit.id.slice(0, 8)} — {headCommit.message.slice(0, 32)}
                      </option>
                    )}
                  </select>
                  {isLoadingCommit && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#121212]" />}
                </div>
              ) : (
                <span className="font-mono text-[10px] px-2 py-1 border border-[#946B12] bg-[#FFFBEB] text-[#78350F]">
                  Uncommitted Draft (
                  {hasUnknownDraftBase
                    ? 'Unknown Historical Base'
                    : `base: ${(draftBaseCommitId ?? headCommit.id).slice(0, 8)}`}
                  )
                </span>
              )}
            </div>
          )}

          {/* Export Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPlaintext}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] font-sans text-xs font-bold uppercase tracking-[0.08em] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
            >
              {copiedText ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedText ? 'Copied Text' : 'Copy Plaintext'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPlaintext}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] font-sans text-xs font-bold uppercase tracking-[0.08em] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Download .TXT</span>
            </button>

            <button
              type="button"
              onClick={() => setShowJsonModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] font-sans text-xs font-bold uppercase tracking-[0.08em] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={isLoadingCommit}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] font-sans text-xs font-bold uppercase tracking-[0.12em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer disabled:opacity-60"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
          </div>
        </div>

        {/* Second Toolbar Row: Templates, Page Size, Zoom, Provenance Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center bg-[#FAF8F5] border border-[#121212] p-0.5 shadow-[2px_2px_0px_0px_#121212]">
              <button
                type="button"
                onClick={() => setTemplate('editorial')}
                className={`px-2.5 py-1 font-sans text-[10px] font-bold uppercase tracking-[0.08em] cursor-pointer ${
                  template === 'editorial'
                    ? 'bg-[#121212] text-[#F4F1EA]'
                    : 'text-[#121212]/70 hover:text-[#121212]'
                }`}
              >
                Editorial Broadside
              </button>
              <button
                type="button"
                onClick={() => setTemplate('modern')}
                className={`px-2.5 py-1 font-sans text-[10px] font-bold uppercase tracking-[0.08em] cursor-pointer ${
                  template === 'modern'
                    ? 'bg-[#121212] text-[#F4F1EA]'
                    : 'text-[#121212]/70 hover:text-[#121212]'
                }`}
              >
                Modern Grotesque
              </button>
              <button
                type="button"
                onClick={() => setTemplate('minimal')}
                className={`px-2.5 py-1 font-sans text-[10px] font-bold uppercase tracking-[0.08em] cursor-pointer ${
                  template === 'minimal'
                    ? 'bg-[#121212] text-[#F4F1EA]'
                    : 'text-[#121212]/70 hover:text-[#121212]'
                }`}
              >
                Monochrome ATS
              </button>
            </div>

            {/* Paper Size */}
            <div className="flex items-center gap-1 bg-[#FAF8F5] border border-[#121212] px-2 py-1 shadow-[2px_2px_0px_0px_#121212]">
              <span className="font-sans text-[9px] font-bold uppercase tracking-wider text-[#121212]/60">
                Paper:
              </span>
              <button
                type="button"
                onClick={() => setPageSize('a4')}
                className={`px-1.5 py-0.5 font-mono text-[10px] font-bold cursor-pointer ${
                  pageSize === 'a4' ? 'bg-[#121212] text-[#F4F1EA]' : 'text-[#121212]'
                }`}
              >
                A4
              </button>
              <button
                type="button"
                onClick={() => setPageSize('letter')}
                className={`px-1.5 py-0.5 font-mono text-[10px] font-bold cursor-pointer ${
                  pageSize === 'letter' ? 'bg-[#121212] text-[#F4F1EA]' : 'text-[#121212]'
                }`}
              >
                Letter
              </button>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center gap-1 bg-[#FAF8F5] px-2 py-1 border border-[#121212] shadow-[2px_2px_0px_0px_#121212] text-[#121212]">
              <button
                type="button"
                onClick={() => setZoomLevel(Math.max(60, zoomLevel - 10))}
                className="hover:bg-[#EAE6DC] p-0.5 cursor-pointer"
                title="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] font-bold w-10 text-center">{zoomLevel}%</span>
              <button
                type="button"
                onClick={() => setZoomLevel(Math.min(140, zoomLevel + 10))}
                className="hover:bg-[#EAE6DC] p-0.5 cursor-pointer"
                title="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel(100)}
                className="ml-1 text-[9px] uppercase font-mono font-bold px-1.5 py-0.5 border border-[#121212] bg-[#FAF8F5] hover:bg-[#121212] hover:text-[#F4F1EA] cursor-pointer"
              >
                100%
              </button>
            </div>
          </div>

          <label className="flex items-center gap-1.5 text-[11px] font-sans text-[#121212] cursor-pointer">
            <input
              type="checkbox"
              checked={includePrintFooter}
              onChange={(e) => setIncludePrintFooter(e.target.checked)}
            />
            <span>Include reference footer</span>
          </label>
        </div>

        {(exportError || commitLoadError) && (
          <div
            role="alert"
            className="flex items-center gap-2 p-2 bg-[#FEF2F2] border border-[#991B1B] text-xs text-[#991B1B]"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{commitLoadError || exportError}</span>
          </div>
        )}
      </div>

      {/* Main Canvas Scroll Area */}
      <div className="flex-1 overflow-auto p-4 md:p-10 flex justify-center bg-[#EAE6DC] print:p-0 print:bg-white print:overflow-visible print:block">
        <div
          style={{ transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top center' }}
          className="transition-transform duration-150 ease-out print-zoom-reset"
        >
          {/* Printable Resume Sheet Container (Single Unified Canonical Renderer) */}
          <div
            id="printable-resume-page"
            className={`${
              pageSize === 'a4' ? 'w-[794px] min-h-[1123px]' : 'w-[816px] min-h-[1056px]'
            } bg-white text-[#121212] border border-[#121212] shadow-[6px_6px_0px_0px_#121212] p-12 print:p-0 print:border-none print:shadow-none print:w-full transition-all ${
              template === 'editorial'
                ? 'font-editorial-body'
                : template === 'minimal'
                  ? 'font-mono-code'
                  : 'font-sans'
            }`}
          >
            {/* Header / Personal Info */}
            <div className="pb-4 border-b border-[#121212] print-keep-together">
              <div className="flex justify-between items-baseline gap-4 mb-1">
                <h1
                  className={`text-3xl font-bold tracking-tight text-[#121212] ${
                    template === 'editorial'
                      ? 'font-serif-display uppercase tracking-wider'
                      : 'font-sans'
                  }`}
                >
                  {activeCanonicalData.personalInfo.fullName}
                </h1>
                <span className="font-mono text-[9px] uppercase tracking-widest text-[#121212]/60 shrink-0 no-print print:hidden">
                  {sourceType === 'commit'
                    ? `COMMIT // ${branchName.toUpperCase()}-${activeCommitEntity.id.slice(0, 8)}`
                    : `DRAFT // ${branchName.toUpperCase()}`}
                </span>
              </div>

              {activeCanonicalData.personalInfo.headline && (
                <p
                  className={`text-sm font-semibold tracking-wide ${
                    template === 'editorial'
                      ? 'italic font-serif-display text-[#121212]'
                      : 'text-[#121212] font-medium'
                  }`}
                >
                  {activeCanonicalData.personalInfo.headline}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#121212]/80 mt-2.5 font-sans">
                {[
                  activeCanonicalData.personalInfo.email,
                  activeCanonicalData.personalInfo.phone,
                  activeCanonicalData.personalInfo.location,
                ]
                  .filter((val): val is string => Boolean(val?.trim()))
                  .map((val, i) => (
                    <React.Fragment key={`${val}-${i}`}>
                      {i > 0 && <span>•</span>}
                      <span>{val}</span>
                    </React.Fragment>
                  ))}

                {/* Inline Header Links when Links section is visible */}
                {isSectionVisible(activeCanonicalData.visibleSections, 'links') &&
                  activeCanonicalData.links.map((link) => (
                    <React.Fragment key={link.id}>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <span className="text-[#121212]/65">{link.label}:</span>
                        <SafeExternalLink url={link.url} label={formatDisplayUrl(link.url)} />
                      </span>
                    </React.Fragment>
                  ))}
              </div>
            </div>

            {/* Dynamic Ordered Sections Respecting sectionOrder & visibleSections */}
            {activeCanonicalData.sectionOrder.map((sectionKey) => {
              if (!isSectionVisible(activeCanonicalData.visibleSections, sectionKey)) {
                return null;
              }

              if (sectionKey === 'summary' && activeCanonicalData.summary.trim()) {
                return (
                  <section key="summary" className="mt-5 print-keep-together">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Executive Summary
                      </h2>
                    </div>
                    <p
                      className={`text-xs text-[#121212]/90 leading-relaxed ${
                        template === 'editorial' ? 'font-editorial-body italic text-justify' : 'font-sans'
                      }`}
                    >
                      {activeCanonicalData.summary}
                    </p>
                  </section>
                );
              }

              // `links` is rendered cleanly inside the header contact strip above when visible,
              // OR if ordered lower than summary we keep the header links concise and avoid duplicate spam.
              if (sectionKey === 'links') {
                return null;
              }

              if (sectionKey === 'experience' && activeCanonicalData.experience.length > 0) {
                return (
                  <section key="experience" className="mt-6">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Professional Experience
                      </h2>
                    </div>

                    <div className="space-y-4">
                      {activeCanonicalData.experience.map((exp) => {
                        const range = formatRange(exp.startDate, exp.endDate, exp.isCurrent);
                        const allowSplit = exp.highlights.length > 5;
                        return (
                          <div
                            key={exp.id}
                            className={allowSplit ? undefined : 'print-keep-together'}
                          >
                            <div className="print-entry-header">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-bold text-[#121212] font-sans">
                                  {exp.position}{' '}
                                  <span className="font-serif-display italic font-normal text-[#121212]/75">
                                    — {exp.company}
                                  </span>
                                </span>
                                {range && (
                                  <span className="text-[11px] font-medium text-[#121212] font-mono shrink-0">
                                    {range}
                                  </span>
                                )}
                              </div>
                              {exp.location && (
                                <div className="text-[11px] text-[#121212]/65 italic font-editorial-body">
                                  {exp.location}
                                </div>
                              )}
                              {exp.description && (
                                <p className="text-xs text-[#121212]/85 mt-1 font-sans">
                                  {exp.description}
                                </p>
                              )}
                            </div>

                            {exp.highlights.length > 0 && (
                              <ul className="list-disc pl-4 space-y-1 text-xs text-[#121212]/90 leading-normal font-sans mt-1">
                                {exp.highlights.map((b, i) => (
                                  <li key={i} className="print-bullet-item">
                                    {b}
                                  </li>
                                ))}
                              </ul>
                            )}

                            {exp.technologies.length > 0 && (
                              <div className="text-[10px] text-[#121212]/70 mt-1 font-mono">
                                <span className="font-bold text-[#121212]">Technologies:</span>{' '}
                                {exp.technologies.join(', ')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'projects' && activeCanonicalData.projects.length > 0) {
                return (
                  <section key="projects" className="mt-6">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Technical & Research Projects
                      </h2>
                    </div>

                    <div className="space-y-3.5">
                      {activeCanonicalData.projects.map((proj) => {
                        const range = formatRange(proj.startDate, proj.endDate, proj.isCurrent);
                        const allowSplit = proj.highlights.length > 5;
                        return (
                          <div
                            key={proj.id}
                            className={allowSplit ? undefined : 'print-keep-together'}
                          >
                            <div className="print-entry-header">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-bold text-[#121212] font-sans">
                                  {proj.name}
                                  {proj.role && (
                                    <span className="font-normal text-[#121212]/80">
                                      {' '}
                                      • {proj.role}
                                    </span>
                                  )}
                                  {proj.tagline && (
                                    <span className="font-normal font-editorial-body italic text-[#121212]/70">
                                      {' '}
                                      | {proj.tagline}
                                    </span>
                                  )}
                                </span>
                                {range && (
                                  <span className="text-[11px] font-medium text-[#121212] font-mono shrink-0">
                                    {range}
                                  </span>
                                )}
                              </div>

                              {(proj.url || proj.githubUrl) && (
                                <div className="flex flex-wrap gap-3 text-[10px] font-mono mt-0.5">
                                  {proj.url && (
                                    <span>
                                      Live: <SafeExternalLink url={proj.url} />
                                    </span>
                                  )}
                                  {proj.githubUrl && (
                                    <span>
                                      Repo: <SafeExternalLink url={proj.githubUrl} />
                                    </span>
                                  )}
                                </div>
                              )}

                              {proj.description && (
                                <p className="text-xs text-[#121212]/85 mt-1 font-sans">
                                  {proj.description}
                                </p>
                              )}
                            </div>

                            {proj.highlights.length > 0 && (
                              <ul className="list-disc pl-4 space-y-1 text-xs text-[#121212]/90 leading-normal mt-1 font-sans">
                                {proj.highlights.map((b, i) => (
                                  <li key={i} className="print-bullet-item">
                                    {b}
                                  </li>
                                ))}
                              </ul>
                            )}

                            {proj.metrics.length > 0 && (
                              <div className="text-[10px] text-[#121212]/80 mt-1 font-sans">
                                <span className="font-bold text-[#121212]">Metrics:</span>{' '}
                                {proj.metrics.join(' • ')}
                              </div>
                            )}

                            {proj.technologies.length > 0 && (
                              <div className="text-[10px] text-[#121212]/70 mt-0.5 font-mono">
                                <span className="font-bold text-[#121212]">Stack:</span>{' '}
                                {proj.technologies.join(', ')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'skills' && activeCanonicalData.skillCategories.length > 0) {
                return (
                  <section key="skills" className="mt-6 print-keep-together">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Skills & Competencies
                      </h2>
                    </div>

                    <div className="space-y-1.5 text-xs text-[#121212] font-sans">
                      {activeCanonicalData.skillCategories.map((cat) => (
                        <div key={cat.id} className="flex gap-2">
                          <span className="font-bold text-[#121212] w-48 shrink-0">
                            {cat.category}:
                          </span>
                          <span className="text-[#121212]/90">
                            {cat.skills
                              .map((s) => (s.level ? `${s.name} (${s.level})` : s.name))
                              .join(', ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'education' && activeCanonicalData.education.length > 0) {
                return (
                  <section key="education" className="mt-6">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Education & Credentials
                      </h2>
                    </div>

                    <div className="space-y-3">
                      {activeCanonicalData.education.map((edu) => {
                        const range = formatRange(edu.startDate, edu.endDate, edu.isCurrent);
                        const degField = [edu.degree, edu.fieldOfStudy].filter(Boolean).join(', ');
                        return (
                          <div key={edu.id} className="font-sans print-keep-together">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-xs font-bold text-[#121212]">
                                {edu.institution}
                                {edu.location && (
                                  <span className="font-normal text-[#121212]/70">
                                    {' '}
                                    — {edu.location}
                                  </span>
                                )}
                              </span>
                              {range && (
                                <span className="text-[11px] font-medium text-[#121212] font-mono shrink-0">
                                  {range}
                                </span>
                              )}
                            </div>
                            {(degField || edu.grade) && (
                              <div className="text-xs text-[#121212]/85">
                                {degField}
                                {edu.grade ? `${degField ? ' — ' : ''}Grade: ${edu.grade}` : ''}
                              </div>
                            )}
                            {edu.description && (
                              <p className="text-xs text-[#121212]/80 mt-0.5">{edu.description}</p>
                            )}
                            {edu.honors.length > 0 && (
                              <div className="text-[11px] text-[#121212]/80 mt-0.5">
                                <span className="font-semibold">Honors:</span>{' '}
                                {edu.honors.join('; ')}
                              </div>
                            )}
                            {edu.coursework.length > 0 && (
                              <div className="text-[11px] text-[#121212]/75 mt-0.5 font-mono">
                                <span className="font-semibold font-sans">Coursework:</span>{' '}
                                {edu.coursework.join(', ')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'certifications' && activeCanonicalData.certifications.length > 0) {
                return (
                  <section key="certifications" className="mt-6 print-keep-together">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Certifications
                      </h2>
                    </div>

                    <div className="space-y-1.5 text-xs font-sans">
                      {activeCanonicalData.certifications.map((cert) => (
                        <div key={cert.id} className="flex flex-wrap items-baseline justify-between gap-2">
                          <div>
                            <span className="font-bold">{cert.name}</span>
                            {cert.issuer && <span> — {cert.issuer}</span>}
                            {cert.credentialId && (
                              <span className="font-mono text-[10px] text-[#121212]/70">
                                {' '}
                                (ID: {cert.credentialId})
                              </span>
                            )}
                            {cert.url && (
                              <span className="ml-2 text-[10px] font-mono">
                                <SafeExternalLink url={cert.url} label="Verify" />
                              </span>
                            )}
                          </div>
                          {(cert.issueDate || cert.expiryDate) && (
                            <span className="font-mono text-[11px] text-[#121212]/75">
                              {[cert.issueDate, cert.expiryDate ? `Exp: ${cert.expiryDate}` : '']
                                .filter(Boolean)
                                .join(' | ')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'achievements' && activeCanonicalData.achievements.length > 0) {
                return (
                  <section key="achievements" className="mt-6 print-keep-together">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Honors & Achievements
                      </h2>
                    </div>

                    <div className="space-y-2 text-xs font-sans">
                      {activeCanonicalData.achievements.map((ach) => (
                        <div key={ach.id} className="print-keep-together">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-bold">
                              {ach.title}
                              {ach.issuer && (
                                <span className="font-normal text-[#121212]/80">
                                  {' '}
                                  — {ach.issuer}
                                </span>
                              )}
                              {ach.metric && (
                                <span className="font-mono text-[10px] ml-2 px-1 border border-[#121212]/30">
                                  {ach.metric}
                                </span>
                              )}
                            </span>
                            {ach.date && (
                              <span className="font-mono text-[11px] text-[#121212]/75 shrink-0">
                                {ach.date}
                              </span>
                            )}
                          </div>
                          {ach.description && (
                            <p className="text-xs text-[#121212]/85 mt-0.5">{ach.description}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                );
              }

              if (sectionKey === 'publications' && activeCanonicalData.publications.length > 0) {
                return (
                  <section key="publications" className="mt-6 print-keep-together">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        Publications
                      </h2>
                    </div>

                    <div className="space-y-2 text-xs font-sans">
                      {activeCanonicalData.publications.map((pub) => (
                        <div key={pub.id} className="print-keep-together">
                          <div className="flex items-baseline justify-between gap-2">
                            <span>
                              <span className="font-bold italic font-editorial-body">
                                "{pub.title}"
                              </span>
                              {pub.publisher && <span> — {pub.publisher}</span>}
                            </span>
                            {pub.date && (
                              <span className="font-mono text-[11px] text-[#121212]/75 shrink-0">
                                {pub.date}
                              </span>
                            )}
                          </div>
                          {pub.authors.length > 0 && (
                            <div className="text-[11px] text-[#121212]/80">
                              Authors: {pub.authors.join(', ')}
                            </div>
                          )}
                          {pub.url && (
                            <div className="text-[10px] font-mono">
                              <SafeExternalLink url={pub.url} />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                );
              }

              if (sectionKey.startsWith('custom:')) {
                const cs = customSectionsMap.get(sectionKey.slice('custom:'.length));
                if (!cs || cs.entries.length === 0) return null;

                return (
                  <section key={sectionKey} className="mt-6">
                    <div className={headingRuleClass}>
                      <span className="font-sans text-[9px] font-bold uppercase tracking-[0.2em] text-[#121212]/60">
                        {nextSectionLabel()}
                      </span>
                      <h2 className="text-xs font-sans font-bold uppercase tracking-[0.2em] text-[#121212]">
                        {cs.title}
                      </h2>
                    </div>

                    <div className="space-y-3">
                      {cs.entries.map((entry) => {
                        const dateStr =
                          formatRange(entry.startDate, entry.endDate, entry.isCurrent) ||
                          entry.date?.trim() ||
                          '';
                        const allowSplit = entry.highlights.length > 5;
                        return (
                          <div
                            key={entry.id}
                            className={allowSplit ? undefined : 'print-keep-together'}
                          >
                            <div className="print-entry-header">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-bold text-[#121212] font-sans">
                                  {entry.title}
                                  {entry.subtitle && (
                                    <span className="font-normal font-editorial-body italic text-[#121212]/75">
                                      {' '}
                                      — {entry.subtitle}
                                    </span>
                                  )}
                                </span>
                                {dateStr && (
                                  <span className="text-[11px] font-mono text-[#121212]/80 shrink-0">
                                    {dateStr}
                                  </span>
                                )}
                              </div>
                              {entry.location && (
                                <div className="text-[11px] text-[#121212]/65 italic font-editorial-body">
                                  {entry.location}
                                </div>
                              )}
                              {entry.description && (
                                <p className="text-xs text-[#121212]/85 mt-0.5 font-sans">
                                  {entry.description}
                                </p>
                              )}
                            </div>

                            {entry.highlights.length > 0 && (
                              <ul className="list-disc pl-4 space-y-1 text-xs text-[#121212]/90 leading-normal mt-1 font-sans">
                                {entry.highlights.map((h, i) => (
                                  <li key={i} className="print-bullet-item">
                                    {h}
                                  </li>
                                ))}
                              </ul>
                            )}

                            {entry.technologies.length > 0 && (
                              <div className="text-[10px] text-[#121212]/70 mt-1 font-mono">
                                <span className="font-bold text-[#121212]">Technologies:</span>{' '}
                                {entry.technologies.join(', ')}
                              </div>
                            )}

                            {entry.links.length > 0 && (
                              <div className="flex flex-wrap gap-3 text-[10px] font-mono mt-1">
                                {entry.links.map((l) => (
                                  <span key={l.id}>
                                    {l.label}: <SafeExternalLink url={l.url} />
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              }

              return null;
            })}

            {/* Micro Footer with Explicit Source Provenance */}
            {includePrintFooter && (
              <div className="mt-8 pt-2 border-t border-[#121212] flex items-center justify-between text-[9px] text-[#121212]/60 font-mono">
                <span>ResumeFlow Semantic Document</span>
                <span>
                  {effectiveSourceType === 'commit'
                    ? `Track: ${effectiveBranchLabel} • Commit: ${activeCommitEntity.id.slice(0, 8)}`
                    : `Track: ${effectiveBranchLabel} • Working Draft (${
                        hasUnknownDraftBase
                          ? 'Unknown Base'
                          : `base ${(draftBaseCommitId ?? headCommit.id).slice(0, 8)}`
                      })`}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Structured JSON Export Modal */}
      {showJsonModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm no-print print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="json-export-modal-title"
        >
          <div className="bg-[#FAF8F5] border border-[#121212] w-full max-w-3xl max-h-[88vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#121212] flex flex-wrap items-center justify-between gap-2 bg-[#F4F1EA]">
              <div className="flex items-center gap-2">
                <FileJson className="w-4 h-4 text-[#121212]" />
                <div>
                  <span
                    id="json-export-modal-title"
                    className="font-bold text-xs uppercase tracking-wider font-mono text-[#121212] block"
                  >
                    Structured Canonical JSON Export (v2)
                  </span>
                  <span className="font-mono text-[10px] text-[#121212]/70">
                    {jsonEnvelope.sourceType === 'commit'
                      ? `Immutable Commit: ${jsonEnvelope.commitId?.slice(0, 8)} • ${jsonEnvelope.exportScope}`
                      : `Working Draft (uncommitted, ${
                          jsonEnvelope.baseAncestry === 'unknown'
                            ? 'unknown base'
                            : `base ${jsonEnvelope.baseCommitId?.slice(0, 8)}`
                        }) • ${jsonEnvelope.exportScope}`}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="flex items-center gap-1 text-xs font-mono font-bold uppercase px-2.5 py-1 bg-[#FAF8F5] hover:bg-[#EAE6DC] text-[#121212] border border-[#121212] cursor-pointer"
                >
                  {copiedJson ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedJson ? 'Copied' : 'Copy JSON'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="flex items-center gap-1 text-xs font-mono font-bold uppercase px-2.5 py-1 bg-[#264634] text-[#F4F1EA] border border-[#121212] cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Download .JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowJsonModal(false)}
                  className="text-xs font-mono font-bold uppercase px-2.5 py-1 bg-[#121212] text-[#F4F1EA] border border-[#121212] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="px-5 py-2 bg-[#FAF8F5] border-b border-[#121212]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2 font-sans text-[#121212] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHiddenJson}
                  onChange={(e) => setIncludeHiddenJson(e.target.checked)}
                />
                <span>Include hidden sections (full canonical snapshot)</span>
              </label>
              <span className="font-mono text-[10px] text-[#121212]/65">
                {includeHiddenJson
                  ? 'Mode: complete_canonical_snapshot'
                  : 'Mode: visible_sections_subset'}
              </span>
            </div>

            <pre className="p-4 flex-1 overflow-auto font-mono text-xs text-[#121212] bg-[#FAF8F5] leading-relaxed">
              {JSON.stringify(jsonEnvelope, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

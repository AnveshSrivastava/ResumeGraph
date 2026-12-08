import React from 'react';
import {
  X,
  Sparkles,
  Target,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Zap,
  Plus,
  RefreshCw,
  Check,
  Trash2,
  History,
  GitCommit,
  Info,
} from 'lucide-react';
import { ResumeData } from '../types/resume';
import type {
  ApiCreateJdAnalysisRequest,
  ApiJdAnalysisDetail,
  ApiJdAnalysisSummary,
  ApiJdSuggestion,
} from '../types/api';
import { resumeApi } from '../services/resumeApi';
import { toApiDraftSnapshotForAnalysis } from '../utils/resumeAdapter';
import { applySuggestionToDraft, evaluateSuggestionStatus } from '../utils/jdSuggestions';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface JdOptimizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  resumeId: string;
  branchId: string;
  branchName: string;
  headCommitId: string;
  draftBaseCommitId: string | null;
  hasUncommittedChanges: boolean;
  isDraftBaseOutdated: boolean;
  hasUnknownDraftBase: boolean;
  resumeData: ResumeData;
  onApplyDraft: (
    updatedResume: ResumeData,
    context: { resumeId: string; branchId: string; appliedNote: string }
  ) => void;
  onOpenAiOptCommit: () => void;
}

const PRESET_JDS = [
  {
    company: 'Stripe',
    title: 'Staff Systems & Infrastructure Engineer',
    text: `Required:
- 4+ years building high-throughput distributed systems in Go or Rust
- Deep experience with PostgreSQL, storage engines, and Kafka
- Microservices and gRPC network protocols
Preferred:
- Experience with Kubernetes, Docker, and AWS infrastructure`,
  },
  {
    company: 'Google DeepMind',
    title: 'AI Systems Infrastructure Engineer',
    text: `Required:
- 3+ years Python and distributed computing systems
- Experience with PyTorch, CUDA, or LLM inference optimization
Preferred:
- Kubernetes cluster scheduling and Go services`,
  },
  {
    company: 'Linear',
    title: 'Senior Product & Systems Engineer',
    text: `Required:
- 4+ years TypeScript and React web application architecture
- SQLite, WebSockets, and client-side state engineering
Preferred:
- PostgreSQL and distributed sync experience`,
  },
];

function statusLabel(kind: ReturnType<typeof evaluateSuggestionStatus>['kind']): {
  badge: string;
  tone: string;
} {
  switch (kind) {
    case 'applicable':
      return { badge: 'Applicable to Draft', tone: 'text-[#264634] border-[#264634]/40 bg-[#ECFDF5]' };
    case 'already_applied':
      return { badge: 'Staged in Draft', tone: 'text-[#1B4965] border-[#1B4965]/40 bg-[#F0F7FA]' };
    case 'stale':
      return { badge: 'Stale — Target Edited', tone: 'text-[#946B12] border-[#946B12]/40 bg-[#FFF8E6]' };
    case 'ambiguous':
      return { badge: 'Ambiguous Duplicate Bullets', tone: 'text-[#991B1B] border-[#991B1B]/40 bg-[#FEF2F2]' };
    case 'target_deleted':
      return { badge: 'Target Deleted', tone: 'text-[#991B1B] border-[#991B1B]/40 bg-[#FEF2F2]' };
    case 'wrong_resume':
      return { badge: 'Different Resume', tone: 'text-[#991B1B] border-[#991B1B]/40 bg-[#FEF2F2]' };
    default:
      return { badge: 'Informational Only', tone: 'text-[#121212]/70 border-[#121212]/30 bg-[#F4F1EA]' };
  }
}

export const JdOptimizerModal: React.FC<JdOptimizerModalProps> = ({
  isOpen,
  onClose,
  resumeId,
  branchId,
  branchName,
  headCommitId,
  draftBaseCommitId,
  hasUncommittedChanges,
  isDraftBaseOutdated,
  hasUnknownDraftBase,
  resumeData,
  onApplyDraft,
  onOpenAiOptCommit,
}) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  useAccessibleModal(isOpen, onClose, dialogRef);
  const [jdText, setJdText] = React.useState<string>(PRESET_JDS[0].text);
  const [company, setCompany] = React.useState<string>(PRESET_JDS[0].company);
  const [jobTitle, setJobTitle] = React.useState<string>(PRESET_JDS[0].title);
  const [targetMode, setTargetMode] = React.useState<'commit' | 'draft'>(
    hasUncommittedChanges ? 'draft' : 'commit'
  );

  const [historyList, setHistoryList] = React.useState<ApiJdAnalysisSummary[]>([]);
  const [activeAnalysis, setActiveAnalysis] = React.useState<ApiJdAnalysisDetail | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = React.useState(false);
  const [isAnalyzing, setIsAnalyzing] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  // Refs prevent delayed responses from another resume/branch from polluting the active workspace
  const activeContextRef = React.useRef({ resumeId, branchId });
  activeContextRef.current = { resumeId, branchId };
  const latestDraftRef = React.useRef(resumeData);
  latestDraftRef.current = resumeData;
  const analyzeSeqRef = React.useRef(0);
  const historySeqRef = React.useRef(0);

  const isSameWorkspace = (capturedResumeId: string, capturedBranchId: string) =>
    activeContextRef.current.resumeId === capturedResumeId &&
    activeContextRef.current.branchId === capturedBranchId;

  // Reset modal workspace-scoped state ONLY when switching resumes or branches
  React.useEffect(() => {
    analyzeSeqRef.current += 1;
    historySeqRef.current += 1;
    setHistoryList([]);
    setActiveAnalysis(null);
    setErrorMsg(null);
    setIsAnalyzing(false);
    setIsLoadingHistory(false);
    setTargetMode(hasUncommittedChanges ? 'draft' : 'commit');
  }, [resumeId, branchId]);

  // Load saved analysis history for the active resume when modal opens
  React.useEffect(() => {
    if (!isOpen || !resumeId) return;
    const seq = ++historySeqRef.current;
    const capturedResumeId = resumeId;
    const capturedBranchId = branchId;
    setIsLoadingHistory(true);
    setErrorMsg(null);

    void resumeApi
      .listJdAnalyses(capturedResumeId)
      .then(async (items) => {
        if (!isSameWorkspace(capturedResumeId, capturedBranchId) || seq !== historySeqRef.current) {
          return;
        }
        setHistoryList(items);
        if (items.length > 0) {
          const detail = await resumeApi.getJdAnalysis(capturedResumeId, items[0].id);
          if (!isSameWorkspace(capturedResumeId, capturedBranchId) || seq !== historySeqRef.current) {
            return;
          }
          setActiveAnalysis(detail);
        }
      })
      .catch((err) => {
        if (!isSameWorkspace(capturedResumeId, capturedBranchId) || seq !== historySeqRef.current) {
          return;
        }
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load saved JD analyses.');
      })
      .finally(() => {
        if (isSameWorkspace(capturedResumeId, capturedBranchId) && seq === historySeqRef.current) {
          setIsLoadingHistory(false);
        }
      });
  }, [isOpen, resumeId, branchId]);

  if (!isOpen) return null;

  const handleSelectPreset = (preset: (typeof PRESET_JDS)[number]) => {
    setCompany(preset.company);
    setJobTitle(preset.title);
    setJdText(preset.text);
  };

  const handleAnalyze = async () => {
    if (!company.trim() || !jobTitle.trim() || !jdText.trim() || isAnalyzing) return;
    const seq = ++analyzeSeqRef.current;
    const capturedResumeId = resumeId;
    const capturedBranchId = branchId;

    setIsAnalyzing(true);
    setErrorMsg(null);

    try {
      const payload: ApiCreateJdAnalysisRequest =
        targetMode === 'draft'
          ? {
              targetType: 'draft',
              branchId: capturedBranchId,
              draftBaseCommitId: hasUnknownDraftBase ? null : draftBaseCommitId,
              draftSnapshot: toApiDraftSnapshotForAnalysis(latestDraftRef.current),
              company: company.trim(),
              jobTitle: jobTitle.trim(),
              jdText: jdText.trim(),
            }
          : {
              targetType: 'commit',
              commitId: headCommitId,
              branchId: capturedBranchId,
              company: company.trim(),
              jobTitle: jobTitle.trim(),
              jdText: jdText.trim(),
            };

      const result = await resumeApi.createJdAnalysis(capturedResumeId, payload);
      if (!isSameWorkspace(capturedResumeId, capturedBranchId) || seq !== analyzeSeqRef.current) {
        return;
      }
      setActiveAnalysis(result);
      setHistoryList((prev) => [
        result,
        ...prev.filter((item) => item.id !== result.id),
      ]);
    } catch (err) {
      if (!isSameWorkspace(capturedResumeId, capturedBranchId) || seq !== analyzeSeqRef.current) {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to compute JD alignment.');
    } finally {
      if (isSameWorkspace(capturedResumeId, capturedBranchId) && seq === analyzeSeqRef.current) {
        setIsAnalyzing(false);
      }
    }
  };

  const handleLoadHistoryItem = async (analysisId: string) => {
    const seq = ++historySeqRef.current;
    const capturedResumeId = resumeId;
    const capturedBranchId = branchId;
    setErrorMsg(null);
    try {
      const detail = await resumeApi.getJdAnalysis(capturedResumeId, analysisId);
      if (!isSameWorkspace(capturedResumeId, capturedBranchId) || seq !== historySeqRef.current) {
        return;
      }
      setActiveAnalysis(detail);
      setCompany(detail.company);
      setJobTitle(detail.jobTitle);
      setJdText(detail.rawText);
    } catch (err) {
      if (!isSameWorkspace(capturedResumeId, capturedBranchId) || seq !== historySeqRef.current) {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load analysis details.');
    }
  };

  const handleDeleteAnalysis = async (analysisId: string) => {
    const capturedResumeId = resumeId;
    const capturedBranchId = branchId;
    try {
      await resumeApi.deleteJdAnalysis(capturedResumeId, analysisId);
      if (!isSameWorkspace(capturedResumeId, capturedBranchId)) return;
      setHistoryList((prev) => prev.filter((item) => item.id !== analysisId));
      if (activeAnalysis?.id === analysisId) {
        setActiveAnalysis(null);
      }
    } catch (err) {
      if (!isSameWorkspace(capturedResumeId, capturedBranchId)) return;
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete analysis.');
    }
  };

  const handleApplySuggestion = (sug: ApiJdSuggestion) => {
    if (!activeAnalysis) return;
    // Validate against the latest React draft state immediately before updating
    const attempt = applySuggestionToDraft(
      sug,
      activeAnalysis,
      activeContextRef.current.resumeId,
      latestDraftRef.current
    );
    if (!attempt.ok || !attempt.updatedDraft) {
      setErrorMsg(attempt.status?.reason ?? 'Suggestion can no longer be applied cleanly.');
      return;
    }
    setErrorMsg(null);
    onApplyDraft(attempt.updatedDraft, {
      resumeId: activeContextRef.current.resumeId,
      branchId: activeContextRef.current.branchId,
      appliedNote: `Staged JD alignment (${activeAnalysis.company} — ${activeAnalysis.jobTitle})`,
    });
  };

  const applicableSuggestions =
    activeAnalysis?.suggestions.filter((s) => s.applicability === 'applicable') ?? [];
  const gapSuggestions =
    activeAnalysis?.suggestions.filter((s) => s.applicability === 'informational_gap') ?? [];
  const hasAnyStagedSuggestion =
    activeAnalysis !== null &&
    applicableSuggestions.some(
      (s) =>
        evaluateSuggestionStatus(s, activeAnalysis, resumeId, resumeData).kind === 'already_applied'
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#121212]/70 backdrop-blur-sm animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="jd-alignment-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="bg-[#FAF8F5] border border-[#121212] w-full max-w-6xl max-h-[92vh] flex flex-col shadow-[8px_8px_0px_0px_#121212] overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#121212] flex items-center justify-between bg-[#F4F1EA]">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
                POSTGRESQL // EVIDENCE-GROUNDED TAILORING
              </span>
              <h2
                id="jd-alignment-title"
                className="font-serif-display text-xl font-bold italic tracking-tight text-[#121212]"
              >
                JD Alignment & Grounded Suggestion Studio
              </h2>
              <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
                Heuristic requirement alignment; suggestions stage into your local draft for diff &amp; explicit{' '}
                <code>ai-opt</code> commit.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close JD Alignment Studio"
            className="p-1.5 text-[#121212] hover:opacity-60 transition-opacity cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left Column: JD Input, Target Provenance & Saved History (5 cols) */}
          <div className="md:col-span-5 border-r border-[#121212] overflow-y-auto p-5 space-y-4 bg-[#F4F1EA]">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#121212]/70 font-sans">
                Target Opportunity Specification
              </span>
              <span className="text-[10px] font-mono text-[#121212]/60">Presets</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {PRESET_JDS.map((preset) => (
                <button
                  type="button"
                  key={preset.company}
                  onClick={() => handleSelectPreset(preset)}
                  className={`p-2 border text-left transition-all text-xs shadow-[2px_2px_0px_0px_#121212] cursor-pointer ${
                    company === preset.company
                      ? 'bg-[#121212] text-[#F4F1EA] border-[#121212]'
                      : 'bg-[#FAF8F5] border-[#121212] text-[#121212]'
                  }`}
                >
                  <p className="font-bold font-serif-display italic">{preset.company}</p>
                  <p className="text-[9px] font-sans truncate opacity-80">{preset.title}</p>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-sans">
              <div>
                <label
                  htmlFor="jd-company-input"
                  className="text-[10px] font-bold uppercase text-[#121212] block mb-1"
                >
                  Company
                </label>
                <input
                  id="jd-company-input"
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="jd-role-input"
                  className="text-[10px] font-bold uppercase text-[#121212] block mb-1"
                >
                  Role Title
                </label>
                <input
                  id="jd-role-input"
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
                />
              </div>
            </div>

            <div className="bg-[#FAF8F5] border border-[#121212] p-2.5 space-y-1.5 text-[11px]">
              <span className="text-[9px] font-sans font-bold uppercase tracking-wider text-[#121212]/70 block">
                Snapshot Provenance Target ({branchName})
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTargetMode('commit')}
                  className={`px-2 py-1 border border-[#121212] font-mono text-[10px] font-bold cursor-pointer ${
                    targetMode === 'commit'
                      ? 'bg-[#121212] text-[#F4F1EA]'
                      : 'bg-[#F4F1EA] text-[#121212]'
                  }`}
                >
                  Commit HEAD ({headCommitId.slice(0, 8)})
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('draft')}
                  className={`px-2 py-1 border border-[#121212] font-mono text-[10px] font-bold cursor-pointer ${
                    targetMode === 'draft'
                      ? 'bg-[#121212] text-[#F4F1EA]'
                      : 'bg-[#F4F1EA] text-[#121212]'
                  }`}
                >
                  Working Draft
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="jd-text-input"
                className="text-[10px] font-bold uppercase text-[#121212] block mb-1 font-sans"
              >
                Job Description Text
              </label>
              <textarea
                id="jd-text-input"
                rows={7}
                value={jdText}
                onChange={(e) => setJdText(e.target.value)}
                placeholder="Paste job description requirements here (min 20 characters)..."
                className="w-full bg-[#FAF8F5] border border-[#121212] p-3 text-xs text-[#121212] font-sans leading-relaxed focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={isAnalyzing || !company.trim() || !jobTitle.trim() || jdText.trim().length < 20}
              className="w-full py-2 px-3 bg-[#121212] hover:bg-[#2A2A2A] disabled:opacity-50 text-[#F4F1EA] font-sans font-bold text-xs uppercase tracking-[0.15em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              {isAnalyzing ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Computing JD Alignment...</span>
                </>
              ) : (
                <>
                  <Zap className="w-3.5 h-3.5" />
                  <span>Analyze JD Alignment</span>
                </>
              )}
            </button>

            {/* Saved History for Active Resume */}
            <div className="pt-2 border-t border-[#121212]/20 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#121212]/70">
                <span className="flex items-center gap-1">
                  <History className="w-3 h-3" /> Saved Analyses ({historyList.length})
                </span>
                {isLoadingHistory && <RefreshCw className="w-3 h-3 animate-spin" />}
              </div>
              {historyList.length === 0 ? (
                <p className="text-[11px] text-[#121212]/60 italic">
                  No saved JD analyses for this resume yet.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {historyList.map((item) => (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 p-2 border border-[#121212] text-[11px] ${
                        activeAnalysis?.id === item.id ? 'bg-[#EAE6DC]' : 'bg-[#FAF8F5]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleLoadHistoryItem(item.id)}
                        className="text-left flex-1 min-w-0 cursor-pointer"
                      >
                        <p className="font-bold truncate">
                          {item.company} — {item.jobTitle}
                        </p>
                        <p className="font-mono text-[9px] text-[#121212]/65">
                          {item.targetType === 'commit'
                            ? `Commit ${item.commitId?.slice(0, 8)}`
                            : 'Draft snapshot'}{' '}
                          •{' '}
                          {item.alignmentScore === null
                            ? 'Insufficient reqs'
                            : `${item.alignmentScore}%`}
                        </p>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete analysis ${item.company}`}
                        onClick={() => void handleDeleteAnalysis(item.id)}
                        className="p-1 text-[#991B1B] hover:opacity-70 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Alignment Score, Breakdown & Suggestions (7 cols) */}
          <div className="md:col-span-7 overflow-y-auto p-5 space-y-5 bg-[#FAF8F5]">
            {errorMsg && (
              <div
                role="alert"
                className="bg-[#FEF2F2] border border-[#991B1B] p-3 text-xs text-[#991B1B]"
              >
                {errorMsg}
              </div>
            )}

            {(isDraftBaseOutdated || hasUnknownDraftBase) && (
              <div className="bg-[#FFF8E6] border border-[#946B12] p-3 text-xs text-[#121212]">
                <strong>Draft Ancestry Protection Active:</strong> Staged suggestions remain cleanly
                inside your current local draft without overwriting HEAD or altering your{' '}
                {hasUnknownDraftBase ? 'unknown legacy base' : `original T_old base (${draftBaseCommitId?.slice(0, 8)})`}.
              </div>
            )}

            {activeAnalysis ? (
              <>
                {/* Heuristic JD Alignment Banner */}
                <div className="bg-[#F4F1EA] border border-[#121212] p-4 flex flex-wrap items-center justify-between gap-3 shadow-[3px_3px_0px_0px_#121212]">
                  <div className="space-y-1 flex-1 min-w-0">
                    <span className="text-[9px] font-sans font-bold uppercase tracking-[0.2em] text-[#121212]/60 block">
                      JD Alignment Score (Heuristic)
                    </span>
                    <h3 className="text-xl font-bold font-serif-display italic text-[#121212]">
                      {activeAnalysis.company}{' '}
                      <span className="text-[#121212]/60 text-sm font-normal font-sans">
                        — {activeAnalysis.jobTitle}
                      </span>
                    </h3>
                    <div className="flex flex-wrap gap-2 text-[10px] font-mono text-[#121212]/75">
                      <span className="px-1.5 py-0.5 border border-[#121212]/40 bg-[#FAF8F5]">
                        Provider: {activeAnalysis.providerName} ({activeAnalysis.modelId})
                      </span>
                      {activeAnalysis.fallbackReason && (
                        <span className="px-1.5 py-0.5 border border-[#946B12] bg-[#FFF8E6] text-[#946B12]">
                          Fallback: {activeAnalysis.fallbackReason}
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 border border-[#121212]/40 bg-[#FAF8F5]">
                        Evaluated:{' '}
                        {activeAnalysis.targetType === 'commit'
                          ? `Commit ${activeAnalysis.commitId?.slice(0, 8)}`
                          : `Draft${
                              activeAnalysis.draftBaseCommitId
                                ? ` (base ${activeAnalysis.draftBaseCommitId.slice(0, 8)})`
                                : ' (unknown base)'
                            }`}
                      </span>
                    </div>
                  </div>

                  <div className="text-center">
                    {activeAnalysis.scoreBreakdown.insufficientRequirements ||
                    activeAnalysis.alignmentScore === null ? (
                      <div className="text-xs font-bold font-mono px-3 py-2 border border-[#946B12] bg-[#FFF8E6] text-[#946B12]">
                        Insufficient Requirements
                      </div>
                    ) : (
                      <>
                        <div className="text-2xl font-bold font-mono px-3 py-1 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
                          {activeAnalysis.alignmentScore}%
                        </div>
                        <span className="text-[9px] text-[#121212]/60 uppercase font-mono font-bold mt-0.5 block">
                          Heuristic Alignment
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <p className="text-[11px] font-editorial-body italic text-[#121212]/75 flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{activeAnalysis.scoreBreakdown.disclaimer}</span>
                </p>

                {/* Requirements Alignment Matrix */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#121212]/70 font-sans">
                    <span>Structured Requirements Alignment (2:1 Required vs Preferred)</span>
                    <span className="font-mono">
                      Req {activeAnalysis.scoreBreakdown.requiredMatched}/
                      {activeAnalysis.scoreBreakdown.requiredTotal} · Pref{' '}
                      {activeAnalysis.scoreBreakdown.preferredMatched}/
                      {activeAnalysis.scoreBreakdown.preferredTotal}
                    </span>
                  </div>

                  <div className="bg-[#FAF8F5] border border-[#121212] p-3 space-y-2 text-xs shadow-[2px_2px_0px_0px_#121212]">
                    {activeAnalysis.matchingBreakdown.length === 0 ? (
                      <p className="text-[#121212]/70 italic">
                        No structured requirements were extracted from this job description text.
                      </p>
                    ) : (
                      activeAnalysis.matchingBreakdown.map((req) => (
                        <div
                          key={req.requirementId}
                          className="border-b border-[#121212]/15 last:border-0 pb-2 last:pb-0 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#121212]">{req.text}</span>
                            <div className="flex items-center gap-1.5 font-mono text-[9px]">
                              <span className="px-1.5 py-0.5 border border-[#121212]/30 uppercase">
                                {req.priority} ({req.weight}x)
                              </span>
                              {req.operator !== 'SINGLE' && (
                                <span className="px-1.5 py-0.5 border border-[#121212]/30">
                                  {req.operator}
                                </span>
                              )}
                              <span
                                className={`px-1.5 py-0.5 font-bold uppercase border ${
                                  req.status === 'matched'
                                    ? 'bg-[#ECFDF5] text-[#264634] border-[#264634]/40'
                                    : req.status === 'partial'
                                      ? 'bg-[#FFF8E6] text-[#946B12] border-[#946B12]/40'
                                      : 'bg-[#FEF2F2] text-[#8B261D] border-[#8B261D]/40'
                                }`}
                              >
                                {req.status} ({req.strength})
                              </span>
                            </div>
                          </div>
                          {req.evidenceSources.length > 0 && (
                            <p className="text-[10px] font-mono text-[#121212]/70">
                              Evidence: {req.evidenceSources.join(', ')}
                            </p>
                          )}
                          {req.durationNote && (
                            <p className="text-[10px] font-editorial-body italic text-[#121212]/75">
                              {req.durationNote}
                            </p>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Applicable Evidence-Grounded Suggestions */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#121212] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Applicable Evidence-Grounded Edits ({applicableSuggestions.length})</span>
                    </span>
                    <span className="text-[10px] text-[#121212]/65 font-sans flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-[#264634]" />
                      Quote-checked (human review required)
                    </span>
                  </div>

                  {applicableSuggestions.length === 0 ? (
                    <p className="text-xs italic text-[#121212]/70">
                      No direct rewording edits generated for this snapshot.
                    </p>
                  ) : (
                    applicableSuggestions.map((sug) => {
                      const live = evaluateSuggestionStatus(
                        sug,
                        activeAnalysis,
                        resumeId,
                        resumeData
                      );
                      const pill = statusLabel(live.kind);

                      return (
                        <div
                          key={sug.id}
                          className="bg-[#FAF8F5] border border-[#121212] p-4 space-y-2.5 shadow-[3px_3px_0px_0px_#121212]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#121212]/20 pb-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[9px] px-1.5 py-0.5 bg-[#121212] text-[#F4F1EA]">
                                {sug.kind}
                              </span>
                              <span className="font-mono text-[10px] text-[#121212]/75">
                                {sug.fieldPath}
                              </span>
                            </div>
                            <span
                              className={`text-[9px] font-mono font-bold border px-1.5 py-0.5 ${pill.tone}`}
                            >
                              {pill.badge}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2 text-xs">
                            <div className="bg-[#F4F1EA] p-2.5 border border-[#121212]/25">
                              <span className="text-[9px] font-mono uppercase text-[#121212]/60 block mb-0.5">
                                Expected Original
                              </span>
                              <p className="whitespace-pre-wrap">
                                {Array.isArray(sug.expectedOriginalValue)
                                  ? sug.expectedOriginalValue.join('\n')
                                  : sug.expectedOriginalValue}
                              </p>
                            </div>
                            <div className="bg-[#ECFDF5] p-2.5 border border-[#264634]/40">
                              <span className="text-[9px] font-mono uppercase text-[#264634] block mb-0.5">
                                Proposed Grounded Revision
                              </span>
                              <p className="whitespace-pre-wrap">
                                {Array.isArray(sug.proposedValue)
                                  ? sug.proposedValue.join('\n')
                                  : sug.proposedValue}
                              </p>
                            </div>
                          </div>

                          {sug.supportingEvidence.length > 0 && (
                            <div className="text-[10px] font-mono text-[#121212]/75 bg-[#F4F1EA] px-2 py-1 border border-[#121212]/20">
                              Evidence: &ldquo;{sug.supportingEvidence[0].quote}&rdquo;
                            </div>
                          )}

                          <p className="text-[11px] font-editorial-body italic text-[#121212]/80">
                            {sug.rationale}
                          </p>

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleApplySuggestion(sug)}
                              disabled={live.kind !== 'applicable'}
                              className={`flex items-center gap-1 px-3 py-1 border border-[#121212] text-xs font-sans font-bold uppercase shadow-[2px_2px_0px_0px_#121212] ${
                                live.kind === 'already_applied'
                                  ? 'bg-[#264634] text-[#F4F1EA] cursor-default'
                                  : live.kind === 'applicable'
                                    ? 'bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] cursor-pointer'
                                    : 'bg-[#EAE6DC] text-[#121212]/45 cursor-not-allowed'
                              }`}
                            >
                              {live.kind === 'already_applied' ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Staged in Draft</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3 h-3" />
                                  <span>Apply to Working Draft</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Informational Gaps (Never Auto-Injected) */}
                {gapSuggestions.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[10px] font-sans font-bold uppercase tracking-[0.2em] text-[#8B261D] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Informational Gaps &amp; Candidate Confirmation Required ({gapSuggestions.length})</span>
                    </span>
                    <div className="space-y-2">
                      {gapSuggestions.map((gap) => (
                        <div
                          key={gap.id}
                          className="bg-[#FEF2F2] border border-[#8B261D]/40 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[9px] uppercase font-bold text-[#8B261D]">
                              {gap.kind} ({gap.groundingStatus})
                            </span>
                            {gap.addressedRequirements.length > 0 && (
                              <span className="font-mono text-[10px]">
                                {gap.addressedRequirements.join(', ')}
                              </span>
                            )}
                          </div>
                          <p className="text-[#121212]">{gap.rationale}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-3">
                <Target className="w-8 h-8 text-[#121212]/40" />
                <p className="text-xs text-[#121212]/70 font-editorial-body italic max-w-sm">
                  Select a preset or paste a target job description, choose Commit HEAD or Working
                  Draft provenance, and click Analyze JD Alignment.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[#121212] bg-[#F4F1EA] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-sans text-[#121212]/75">
            Changes applied here stay in your local draft until you review and commit via PostgreSQL version control.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-[#FAF8F5] hover:bg-[#EAE6DC] border border-[#121212] text-xs font-sans font-bold uppercase cursor-pointer"
            >
              Close
            </button>
            {hasUncommittedChanges && !isDraftBaseOutdated && !hasUnknownDraftBase && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAiOptCommit();
                }}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-[#8B261D] hover:bg-[#6e1d16] text-[#F4F1EA] border border-[#121212] text-xs font-sans font-bold uppercase cursor-pointer"
              >
                <GitCommit className="w-3.5 h-3.5" />
                <span>
                  {hasAnyStagedSuggestion ? 'Commit Tailored Draft (ai-opt)' : 'Open Commit Modal'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  GitBranch,
  GitCommit,
  Info,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import type {
  ApiAlgorithmVersionScoreSummary,
  ApiResumeAnalyticsReport,
  ApiSampleSizeStatus,
} from '../types/api';
import { formatStatusLabel } from './tracker/trackerHelpers';

interface AnalyticsDashboardProps {
  report: ApiResumeAnalyticsReport | null;
  isLoading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
}

function SampleSizeBadge({
  status,
  count,
  threshold,
}: {
  status: ApiSampleSizeStatus;
  count: number;
  threshold: number;
}) {
  if (status === 'empty') {
    return (
      <span className="font-mono text-[9px] font-bold uppercase px-1.5 py-0.5 border border-[#121212]/40 bg-[#EAE6DC] text-[#121212]/70">
        No Retained Submissions (n = 0)
      </span>
    );
  }
  if (status === 'small_sample') {
    return (
      <span className="font-mono text-[9px] font-bold uppercase px-1.5 py-0.5 border border-[#946B12] bg-[#FFFBEB] text-[#78350F]">
        Small Sample (n = {count} &lt; {threshold})
      </span>
    );
  }
  return (
    <span className="font-mono text-[9px] font-bold uppercase px-1.5 py-0.5 border border-[#264634] bg-[#ECFDF5] text-[#264634]">
      Observed (n = {count})
    </span>
  );
}

function formatRate(rate: number | null): string {
  return rate === null ? 'Unavailable' : `${rate}%`;
}

function renderAlgorithmScoreList(summaries: ApiAlgorithmVersionScoreSummary[]) {
  if (summaries.length === 0) {
    return (
      <span className="text-[11px] font-mono text-[#121212]/60 italic">
        No numeric alignment scores (0 scored runs)
      </span>
    );
  }
  return (
    <div className="space-y-1">
      {summaries.map((s) => (
        <div
          key={s.algorithmVersion}
          className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono bg-[#F4F1EA] px-2.5 py-1.5 border border-[#121212]/25"
        >
          <span className="font-bold text-[#121212]">{s.algorithmVersion}</span>
          <span className="text-[#121212]/80">
            Avg: <strong>{s.averageScore !== null ? `${s.averageScore}%` : 'Unavailable'}</strong> • Range:{' '}
            {s.minScore !== null && s.maxScore !== null ? `${s.minScore}–${s.maxScore}%` : '—'} • n={s.scoredCount}
          </span>
        </div>
      ))}
    </div>
  );
}

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  report,
  isLoading,
  error,
  onRefresh,
}) => {
  if (isLoading && !report) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 bg-[#F4F1EA] gap-3 text-xs font-mono text-[#121212]/70">
        <Loader2 className="w-6 h-6 animate-spin text-[#121212]" />
        <span>Computing empirical ledger from PostgreSQL snapshot...</span>
      </div>
    );
  }

  if (error && !report) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-[#F4F1EA]">
        <div
          role="alert"
          className="max-w-md bg-[#FEF2F2] border border-[#991B1B] p-6 shadow-[4px_4px_0px_0px_#991B1B] space-y-3 text-xs text-[#991B1B]"
        >
          <div className="flex items-center gap-2 font-bold uppercase tracking-wider">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Failed to Load Empirical Analytics</span>
          </div>
          <p>{error}</p>
          <button
            type="button"
            onClick={() => {
              void onRefresh();
            }}
            className="px-3 py-1.5 bg-[#121212] text-[#F4F1EA] font-mono text-[10px] font-bold uppercase cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!report) {
    return null;
  }

  const { funnel, branchOutcomes, evolution, skillCoverageAndAlignment, reportCompleteness } = report;
  const maxSectionRate = Math.max(
    1,
    ...evolution.sectionModificationFrequency.map((s) => s.modificationRatePercent ?? 0)
  );

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 bg-[#F4F1EA] space-y-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="border-b border-[#121212] pb-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 border border-[#121212] bg-[#FAF8F5] text-[#121212] shadow-[2px_2px_0px_0px_#121212]">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-0.5">
                EMPIRICAL LEDGER // READ-ONLY SNAPSHOT
              </span>
              <h2 className="font-serif-display text-2xl font-bold italic tracking-tight text-[#121212]">
                Resume &amp; Application Analytics — {report.resumeTitle}
              </h2>
              <p className="font-editorial-body text-xs text-[#121212]/70 italic mt-0.5">
                Based on currently retained PostgreSQL records as of {report.computedAt.slice(0, 19).replace('T', ' ')} UTC.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] text-[#121212] border border-[#121212] px-2.5 py-1.5 bg-[#FAF8F5]">
              {reportCompleteness.totalCommits} Commits • {funnel.submittedTotalCount} Submitted Apps • {reportCompleteness.totalJdAnalyses} JD Runs
            </span>
            <button
              type="button"
              onClick={() => {
                void onRefresh();
              }}
              disabled={isLoading}
              className="px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] border border-[#121212] text-[10px] font-sans font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isLoading ? 'Refreshing...' : 'Refresh Analytics'}</span>
            </button>
          </div>
        </div>

        {/* Non-Causality & Retained-Records Disclosure */}
        <div className="bg-[#FAF8F5] border border-[#121212] p-3.5 text-xs text-[#121212] flex items-start gap-2.5 shadow-[2px_2px_0px_0px_#121212]">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#121212]" />
          <div className="space-y-1">
            <p className="font-semibold">
              Descriptive Empirical Observations Only (No Causality or Predictive Claims)
            </p>
            <p className="text-[#121212]/75 text-[11px]">
              All metrics summarize currently retained records using exact numerators and denominators. They do not imply statistical significance, hiring probability, or that resume wording caused observed application outcomes. Unsubmitted saved/withdrawn opportunities are excluded from submission rates, and superseded stage corrections are excluded from effective stage outcomes.
            </p>
          </div>
        </div>

        {!reportCompleteness.isComplete && (
          <div
            role="alert"
            className="bg-[#FFFBEB] border border-[#946B12] p-3.5 text-xs text-[#78350F] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <strong className="uppercase text-[10px]">Incomplete Inline Section-Diff Analysis</strong>
              {reportCompleteness.notes.map((n, idx) => (
                <p key={idx}>{n}</p>
              ))}
            </div>
          </div>
        )}

        {error && report && (
          <div
            role="alert"
            className="bg-[#FEF2F2] border border-[#991B1B] p-3 text-xs text-[#991B1B] flex items-center justify-between"
          >
            <span>Refresh failed: {error} (showing prior snapshot)</span>
            <button
              type="button"
              onClick={() => {
                void onRefresh();
              }}
              className="underline font-mono cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* AREA 1: Application Outcomes & Recorded Stage Progression */}
        <section className="bg-[#FAF8F5] border border-[#121212] p-6 space-y-5 shadow-[3px_3px_0px_0px_#121212]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#121212]/20 pb-3">
            <div>
              <h3 className="text-sm font-bold font-sans uppercase tracking-[0.15em] text-[#121212] flex items-center gap-2">
                <Target className="w-4 h-4" />
                <span>1. Application Outcomes &amp; Recorded Stage Progression (Non-Sequential)</span>
              </h3>
              <p className="text-[11px] font-editorial-body italic text-[#121212]/70 mt-0.5">
                {funnel.disclaimer}
              </p>
            </div>
            <SampleSizeBadge
              status={funnel.sampleSizeStatus}
              count={funnel.submittedTotalCount}
              threshold={funnel.smallSampleThreshold}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-1">
              <span className="text-[9px] font-sans font-bold uppercase tracking-wider text-[#121212]/65 block">
                Submitted Applications
              </span>
              <div className="font-serif-display text-3xl font-bold italic text-[#121212]">
                {funnel.submittedTotalCount}
              </div>
              <p className="text-[11px] font-mono text-[#121212]/70">
                Unsubmitted excluded: {funnel.unsubmittedSummary.savedCount} saved,{' '}
                {funnel.unsubmittedSummary.withdrawnBeforeApplyCount} withdrawn pre-apply
              </p>
            </div>

            <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-1">
              <span className="text-[9px] font-sans font-bold uppercase tracking-wider text-[#121212]/65 block">
                Reached Interview Stage
              </span>
              <div className="font-serif-display text-3xl font-bold italic text-[#121212]">
                {formatRate(funnel.progressionMetrics.interviewRatePercent)}
              </div>
              <p className="text-[11px] font-mono text-[#121212]/70">
                {funnel.progressionMetrics.interviewReachedCount} of {funnel.submittedTotalCount} submitted
              </p>
            </div>

            <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-1">
              <span className="text-[9px] font-sans font-bold uppercase tracking-wider text-[#121212]/65 block">
                Reached Offer Stage
              </span>
              <div className="font-serif-display text-3xl font-bold italic text-[#121212]">
                {formatRate(funnel.progressionMetrics.offerRatePercent)}
              </div>
              <p className="text-[11px] font-mono text-[#121212]/70">
                {funnel.progressionMetrics.offerReachedCount} of {funnel.submittedTotalCount} submitted ({funnel.progressionMetrics.acceptedCount} accepted)
              </p>
            </div>

            <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-1">
              <span className="text-[9px] font-sans font-bold uppercase tracking-wider text-[#121212]/65 block">
                Ledger Audit &amp; Outcomes
              </span>
              <div className="font-serif-display text-2xl font-bold italic text-[#121212]">
                {funnel.progressionMetrics.rejectedCount} Rejected / {funnel.progressionMetrics.activeInPipelineCount} Active
              </div>
              <p className="text-[11px] font-mono text-[#121212]/70">
                {funnel.correctedTransitionsExcludedCount} corrected excluded • {funnel.progressionMetrics.reopenedApplicationsCount} reopened
              </p>
            </div>
          </div>

          {/* Stage Progression Table */}
          {funnel.submittedTotalCount === 0 ? (
            <div className="p-4 border border-dashed border-[#121212]/40 bg-[#F4F1EA] text-xs font-editorial-body italic text-[#121212]/70">
              No submitted applications recorded on this resume yet. Saved and withdrawn pre-submission opportunities are tracked in Application Pipeline Ledger and excluded from submission denominators.
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#121212]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#121212] text-[#F4F1EA] font-sans text-[10px] uppercase tracking-wider">
                    <th className="px-3 py-2">Stage</th>
                    <th className="px-3 py-2">Unique Apps Reached</th>
                    <th className="px-3 py-2">Rate (of {funnel.submittedTotalCount} Submitted)</th>
                    <th className="px-3 py-2">Repeated Effective Occurrences</th>
                    <th className="px-3 py-2">Currently in Stage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#121212]/15 bg-white">
                  {funnel.stageProgression.map((row) => (
                    <tr key={row.stage}>
                      <td className="px-3 py-2 font-mono font-bold text-[#121212]">
                        {formatStatusLabel(row.stage)}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {row.uniqueApplicationsReachedCount} / {funnel.submittedTotalCount}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold">
                        {formatRate(row.rateOverSubmittedPercent)}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {row.totalEffectiveOccurrencesCount} event(s)
                      </td>
                      <td className="px-3 py-2 font-mono">{row.currentStatusCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* AREA 2: Observed Resume Branch Outcomes */}
        <section className="bg-[#FAF8F5] border border-[#121212] p-6 space-y-4 shadow-[3px_3px_0px_0px_#121212]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#121212]/20 pb-3">
            <div>
              <h3 className="text-sm font-bold font-sans uppercase tracking-[0.15em] text-[#121212] flex items-center gap-2">
                <GitBranch className="w-4 h-4" />
                <span>2. Observed Outcomes by Submission Branch Attribution</span>
              </h3>
              <p className="text-[11px] font-editorial-body italic text-[#121212]/70 mt-0.5">
                {branchOutcomes.disclaimer}
              </p>
            </div>
            <span className="font-mono text-[10px] text-[#121212]/70">
              Total Submitted: {branchOutcomes.totalSubmittedApplications}
            </span>
          </div>

          <div className="space-y-3">
            {branchOutcomes.buckets.map((bucket) => (
              <div
                key={bucket.bucketKey}
                className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 border border-[#121212] shrink-0"
                      style={{ backgroundColor: bucket.color }}
                    />
                    <span className="font-mono font-bold text-xs text-[#121212]">
                      {bucket.kind === 'active_branch' && bucket.branchName
                        ? `${bucket.branchName} (${bucket.displayName})`
                        : bucket.displayName}
                    </span>
                    {bucket.isDefault && (
                      <span className="text-[9px] font-mono uppercase px-1.5 py-0.2 bg-[#121212] text-[#F4F1EA]">
                        Default
                      </span>
                    )}
                    <SampleSizeBadge
                      status={bucket.sampleSizeStatus}
                      count={bucket.submittedCount}
                      threshold={funnel.smallSampleThreshold}
                    />
                  </div>

                  <div className="font-mono text-xs text-[#121212]">
                    Interview: <strong>{formatRate(bucket.interviewRatePercent)}</strong> ({bucket.interviewCount}/{bucket.submittedCount}) • Offer:{' '}
                    <strong>{formatRate(bucket.offerRatePercent)}</strong> ({bucket.offerCount}/{bucket.submittedCount})
                  </div>
                </div>

                {bucket.kind === 'detached_historical_branch' &&
                  bucket.observedHistoricalBranchNames.length > 0 && (
                    <p className="text-[11px] font-mono text-[#78350F] bg-[#FFFBEB] border border-[#946B12]/50 px-2 py-1">
                      Observed deleted branch names (not merged by name across separate deletions):{' '}
                      {bucket.observedHistoricalBranchNames.join(', ')}
                    </p>
                  )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#121212]/75">
                  <span>Screening: {bucket.screeningCount}</span>
                  <span>Assessments: {bucket.onlineAssessmentCount}</span>
                  <span>Accepted: {bucket.acceptedCount}</span>
                  <span>Rejected: {bucket.rejectedCount}</span>
                  <span>Withdrawn: {bucket.withdrawnCount}</span>
                  <span>Active: {bucket.activeCount}</span>
                  {bucket.unsubmittedSavedCount > 0 && (
                    <span className="text-[#121212]/60">
                      ({bucket.unsubmittedSavedCount} unsubmitted saved — excluded)
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <ul className="list-disc pl-5 text-[11px] text-[#121212]/70 space-y-0.5">
            {branchOutcomes.attributionNotes.map((n, idx) => (
              <li key={idx}>{n}</li>
            ))}
          </ul>
        </section>

        {/* AREA 3: Resume Evolution & Section Modification Frequency */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-[#FAF8F5] border border-[#121212] p-6 space-y-4 shadow-[3px_3px_0px_0px_#121212]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#121212]/20 pb-3">
              <div>
                <h3 className="text-sm font-bold font-sans uppercase tracking-[0.15em] text-[#121212] flex items-center gap-2">
                  <Layers className="w-4 h-4" />
                  <span>3. Section Modification Frequency (Independent Bars)</span>
                </h3>
                <p className="text-[11px] font-editorial-body italic text-[#121212]/70 mt-0.5">
                  Analyzed {evolution.analyzedEditingCommitsCount} primary-parent editing commit(s) (feat/fix/refactor/ai-opt).
                </p>
              </div>
              <span className="font-mono text-[10px] text-[#121212]/75">
                Excluded: {evolution.excludedCommitCounts.initial} initial, {evolution.excludedCommitCounts.merge} merge, {evolution.excludedCommitCounts.restore} restore
              </span>
            </div>

            {evolution.sectionModificationFrequencyStatus === 'no_editing_commits' ? (
              <div className="p-4 border border-dashed border-[#121212]/40 bg-[#F4F1EA] text-xs font-editorial-body italic text-[#121212]/70">
                No eligible editing commits yet (rates unavailable). Commit edits in Editor or AI JD Alignment to measure section modification frequency.
              </div>
            ) : (
              <div className="space-y-2.5">
                {evolution.sectionModificationFrequency.map((sec) => {
                  const pct = sec.modificationRatePercent ?? 0;
                  const barWidth = sec.modificationRatePercent === null ? 0 : (pct / maxSectionRate) * 100;
                  return (
                    <div key={sec.sectionKey} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-[#121212] font-medium">
                          {sec.sectionName}
                        </span>
                        <span className="font-mono text-[11px] text-[#121212]">
                          <strong>{formatRate(sec.modificationRatePercent)}</strong> ({sec.commitsTouchingSection}/{evolution.analyzedEditingCommitsCount} commits • {sec.totalEntityChanges} entity changes)
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-[#EAE6DC] border border-[#121212] overflow-hidden">
                        <div
                          className="h-full bg-[#121212]"
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <ul className="list-disc pl-5 text-[11px] text-[#121212]/70 space-y-0.5 pt-1">
              {evolution.evolutionNotes.map((n, idx) => (
                <li key={idx}>{n}</li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-5 bg-[#FAF8F5] border border-[#121212] p-6 space-y-4 shadow-[3px_3px_0px_0px_#121212]">
            <div className="border-b border-[#121212]/20 pb-3">
              <h3 className="text-sm font-bold font-sans uppercase tracking-[0.15em] text-[#121212] flex items-center gap-2">
                <GitCommit className="w-4 h-4" />
                <span>Commit &amp; AI Optimization Activity</span>
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-[#F4F1EA] border border-[#121212] p-3">
                <span className="text-[9px] font-bold uppercase text-[#121212]/65 block">
                  Total Commits
                </span>
                <span className="font-serif-display text-2xl font-bold italic">
                  {evolution.totalCommits}
                </span>
              </div>
              <div className="bg-[#F4F1EA] border border-[#121212] p-3">
                <span className="text-[9px] font-bold uppercase text-[#121212]/65 block">
                  AI-Opt Commits
                </span>
                <span className="font-serif-display text-2xl font-bold italic">
                  {evolution.countsByCategory.aiOpt}
                </span>
                <span className="block font-mono text-[10px] text-[#121212]/70">
                  {formatRate(evolution.aiOptimizationShareOfNonInitialPercent)} of non-initial
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
              <span className="px-2 py-0.5 border border-[#121212] bg-[#FAF8F5]">initial: {evolution.countsByCategory.initial}</span>
              <span className="px-2 py-0.5 border border-[#121212] bg-[#FAF8F5]">feat: {evolution.countsByCategory.feat}</span>
              <span className="px-2 py-0.5 border border-[#121212] bg-[#FAF8F5]">fix: {evolution.countsByCategory.fix}</span>
              <span className="px-2 py-0.5 border border-[#121212] bg-[#FAF8F5]">refactor: {evolution.countsByCategory.refactor}</span>
              <span className="px-2 py-0.5 border border-[#121212] bg-[#FAF8F5]">ai-opt: {evolution.countsByCategory.aiOpt}</span>
              <span className="px-2 py-0.5 border border-[#121212] bg-[#FAF8F5]">merge: {evolution.countsByCategory.merge}</span>
              <span className="px-2 py-0.5 border border-[#121212] bg-[#FAF8F5]">restore: {evolution.countsByCategory.restore}</span>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#121212]/15">
              <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]/75">
                Branch History (Historical Commit Origin, Not Exclusive DAG)
              </div>
              {evolution.branches.map((br) => (
                <div
                  key={br.branchId}
                  className="flex items-center justify-between text-[11px] font-mono bg-[#F4F1EA] px-2.5 py-1.5 border border-[#121212]/25"
                >
                  <span className="font-bold">
                    {br.name} ({br.displayName})
                  </span>
                  <span>{br.directCommitCount} originated commits</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* AREA 4: Documented Skill Coverage & Historical JD Alignment */}
        <section className="bg-[#FAF8F5] border border-[#121212] p-6 space-y-5 shadow-[3px_3px_0px_0px_#121212]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#121212]/20 pb-3">
            <div>
              <h3 className="text-sm font-bold font-sans uppercase tracking-[0.15em] text-[#121212] flex items-center gap-2">
                <Zap className="w-4 h-4" />
                <span>4. Documented Skill Coverage &amp; JD Alignment Provenance</span>
              </h3>
              <p className="text-[11px] font-editorial-body italic text-[#121212]/70 mt-0.5">
                {skillCoverageAndAlignment.documentedSkillCoverage.coverageNote}
              </p>
            </div>
          </div>

          {/* Skill Coverage Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-1">
              <span className="text-[9px] font-bold uppercase text-[#121212]/65 block">
                Initial Commit vs Default HEAD ({skillCoverageAndAlignment.documentedSkillCoverage.defaultBranchName ?? 'N/A'})
              </span>
              <div className="font-serif-display text-2xl font-bold italic">
                {skillCoverageAndAlignment.documentedSkillCoverage.initialUniqueSkillsCount} →{' '}
                {skillCoverageAndAlignment.documentedSkillCoverage.defaultHeadUniqueSkillsCount} documented skills
              </div>
              <p className="font-mono text-[10px] text-[#121212]/70">
                Union across active branch HEADs: {skillCoverageAndAlignment.documentedSkillCoverage.unionAcrossBranchHeadsCount}
              </p>
            </div>

            <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-1.5">
              <span className="text-[9px] font-bold uppercase text-[#264634] block">
                Added in Default HEAD ({skillCoverageAndAlignment.documentedSkillCoverage.addedInDefaultHead.length})
              </span>
              <div className="flex flex-wrap gap-1">
                {skillCoverageAndAlignment.documentedSkillCoverage.addedInDefaultHead.length === 0 ? (
                  <span className="text-[11px] italic text-[#121212]/60">None</span>
                ) : (
                  skillCoverageAndAlignment.documentedSkillCoverage.addedInDefaultHead.map((s) => (
                    <span
                      key={s.normalizedKey}
                      className="px-1.5 py-0.5 bg-[#ECFDF5] border border-[#264634] text-[#264634] font-mono text-[10px]"
                    >
                      + {s.displayName}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[#F4F1EA] border border-[#121212] p-4 space-y-1.5">
              <span className="text-[9px] font-bold uppercase text-[#991B1B] block">
                Removed from Default HEAD ({skillCoverageAndAlignment.documentedSkillCoverage.removedFromDefaultHead.length})
              </span>
              <div className="flex flex-wrap gap-1">
                {skillCoverageAndAlignment.documentedSkillCoverage.removedFromDefaultHead.length === 0 ? (
                  <span className="text-[11px] italic text-[#121212]/60">None</span>
                ) : (
                  skillCoverageAndAlignment.documentedSkillCoverage.removedFromDefaultHead.map((s) => (
                    <span
                      key={s.normalizedKey}
                      className="px-1.5 py-0.5 bg-[#FEF2F2] border border-[#991B1B] text-[#991B1B] font-mono text-[10px]"
                    >
                      - {s.displayName}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Default branch linear primary-parent timeline */}
          <div className="space-y-2">
            <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]/75 block">
              Default-Branch Primary-Parent Skill Coverage Timeline
            </span>
            <div className="flex flex-wrap gap-2">
              {skillCoverageAndAlignment.documentedSkillCoverage.defaultBranchAncestryTimeline.map(
                (pt) => (
                  <div
                    key={pt.commitId}
                    className="px-2.5 py-1.5 bg-[#F4F1EA] border border-[#121212]/30 font-mono text-[10px]"
                  >
                    <span className="font-bold">{pt.commitId.slice(0, 8)}</span> ({pt.category}) —{' '}
                    <strong>{pt.uniqueSkillsCount}</strong> skills
                    {(pt.addedCountSinceParent > 0 || pt.removedCountSinceParent > 0) && (
                      <span className="text-[#121212]/70">
                        {' '}
                        (+{pt.addedCountSinceParent}/-{pt.removedCountSinceParent})
                      </span>
                    )}
                  </div>
                )
              )}
            </div>
          </div>

          {/* JD Alignment Analysis Runs & Cohort Attribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-3 border-t border-[#121212]/15">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-sans font-bold uppercase tracking-wider">
                <Sparkles className="w-4 h-4 text-[#946B12]" />
                <span>
                  JD Alignment Analysis Runs ({skillCoverageAndAlignment.jdAlignmentSummary.totalAnalysisRuns} Runs)
                </span>
              </div>
              <p className="text-[11px] font-mono text-[#121212]/75">
                {skillCoverageAndAlignment.jdAlignmentSummary.commitTargetRunsCount} commit-targeted •{' '}
                {skillCoverageAndAlignment.jdAlignmentSummary.draftTargetRunsCount} draft-targeted •{' '}
                {skillCoverageAndAlignment.jdAlignmentSummary.scoredRunsCount} scored •{' '}
                {skillCoverageAndAlignment.jdAlignmentSummary.insufficientRequirementsRunsCount} insufficient-requirement (nullable)
              </p>
              {renderAlgorithmScoreList(
                skillCoverageAndAlignment.jdAlignmentSummary.byAlgorithmVersion
              )}
              <p className="text-[11px] font-editorial-body italic text-[#121212]/70">
                {skillCoverageAndAlignment.jdAlignmentSummary.methodologyNote}
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-sans font-bold uppercase tracking-wider">
                <ShieldCheck className="w-4 h-4 text-[#264634]" />
                <span>Submitted Application JD Attribution (Separated Cohorts)</span>
              </div>

              <div className="border border-[#121212] bg-white p-3 space-y-2 text-xs">
                <div className="font-mono font-bold text-[#264634]">
                  Available at Submission (pre_submission:{' '}
                  {skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.preSubmissionCount ?? 0}
                  , at_submission:{' '}
                  {skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.atSubmissionCount ?? 0}
                  )
                </div>
                <p className="text-[10px] font-mono text-[#121212]/70">
                  Total: {skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.totalApplications} • Insufficient Req:{' '}
                  {skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.insufficientRequirementsCount} • Deleted Analysis Records:{' '}
                  {skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.deletedAnalysisRecordCount}
                </p>
                {renderAlgorithmScoreList(
                  skillCoverageAndAlignment.applicationJdAttribution.availableAtSubmission.byAlgorithmVersion
                )}
              </div>

              <div className="border border-[#946B12] bg-[#FFFBEB] p-3 space-y-2 text-xs">
                <div className="font-mono font-bold text-[#78350F]">
                  Retrospective (Post-Submission Only — Never Blended):{' '}
                  {skillCoverageAndAlignment.applicationJdAttribution.retrospectivePostSubmission.totalApplications} Apps
                </div>
                <p className="text-[10px] font-mono text-[#78350F]/85">
                  Insufficient Req: {skillCoverageAndAlignment.applicationJdAttribution.retrospectivePostSubmission.insufficientRequirementsCount} • Deleted Analysis Records:{' '}
                  {skillCoverageAndAlignment.applicationJdAttribution.retrospectivePostSubmission.deletedAnalysisRecordCount} • Unlinked Submitted:{' '}
                  {skillCoverageAndAlignment.applicationJdAttribution.unlinkedSubmittedCount}
                </p>
                {renderAlgorithmScoreList(
                  skillCoverageAndAlignment.applicationJdAttribution.retrospectivePostSubmission.byAlgorithmVersion
                )}
              </div>
            </div>
          </div>

          {/* Requirement Coverage & Recurring Missing Terms */}
          <div className="pt-3 border-t border-[#121212]/15 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-sans font-bold uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Requirement Coverage Across {skillCoverageAndAlignment.requirementCoverage.eligibleAnalysisRunsDenominator} Eligible Positive-Requirement Run(s)
              </span>
              <span className="font-mono text-[10px] text-[#121212]/70">
                Negative exclusions omitted from missing terms:{' '}
                {skillCoverageAndAlignment.requirementCoverage.negativeRequirementsExcludedCount}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 bg-[#F4F1EA] border border-[#121212]/30">
                <strong>Required ({skillCoverageAndAlignment.requirementCoverage.required.total}):</strong>{' '}
                {skillCoverageAndAlignment.requirementCoverage.required.matched} matched •{' '}
                {skillCoverageAndAlignment.requirementCoverage.required.partial} partial •{' '}
                {skillCoverageAndAlignment.requirementCoverage.required.missing} missing
              </div>
              <div className="p-3 bg-[#F4F1EA] border border-[#121212]/30">
                <strong>Preferred ({skillCoverageAndAlignment.requirementCoverage.preferred.total}):</strong>{' '}
                {skillCoverageAndAlignment.requirementCoverage.preferred.matched} matched •{' '}
                {skillCoverageAndAlignment.requirementCoverage.preferred.partial} partial •{' '}
                {skillCoverageAndAlignment.requirementCoverage.preferred.missing} missing
              </div>
            </div>

            {skillCoverageAndAlignment.requirementCoverage.topRecurringMissingTerms.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]/70 block">
                  Recurring Unmatched Terms (Counted at Most Once Per Analysis Run)
                </span>
                <div className="flex flex-wrap gap-2">
                  {skillCoverageAndAlignment.requirementCoverage.topRecurringMissingTerms.map(
                    (term) => (
                      <span
                        key={term.normalizedTerm}
                        className="px-2.5 py-1 bg-[#FAF8F5] border border-[#121212] font-mono text-[11px]"
                      >
                        {term.displayTerm}: {term.analysisRunsCount}/
                        {skillCoverageAndAlignment.requirementCoverage.eligibleAnalysisRunsDenominator} runs (
                        {formatRate(term.shareOfEligibleRunsPercent)})
                      </span>
                    )
                  )}
                </div>
              </div>
            )}

            <p className="text-[11px] font-editorial-body italic text-[#121212]/70">
              {skillCoverageAndAlignment.requirementCoverage.note}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
};

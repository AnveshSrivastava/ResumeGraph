import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '../config/db';
import {
  applicationEvents,
  branches,
  commitParents,
  commits,
  jdAnalyses,
  jobApplications,
  resumes,
  type ApplicationEventSelect,
  type ApplicationStatus,
  type BranchSelect,
  type CommitParentSelect,
  type CommitSelect,
  type JdAnalysisSelect,
  type JdLinkedContext,
  type JobApplicationSelect,
} from '../db/schema';
import { AppError } from '../middlewares/errorHandler';
import { uuidParamSchema } from '../schemas/resume.schema';
import type { ResumeData } from '../types/resume';
import type { RequirementMatchBreakdown } from '../schemas/jdAnalysis.schema';
import { computeEffectiveStageHistory } from './application.service';
import { diffService } from './diff.service';

type DbClient = typeof db;

export const MAX_ANALYTICS_INLINE_DIFF_COMMITS = 1000;
export const SMALL_SAMPLE_THRESHOLD = 5;

export const CANONICAL_DIFF_SECTION_KEYS = [
  'personalInfo',
  'summary',
  'links',
  'experience',
  'projects',
  'skills',
  'education',
  'certifications',
  'achievements',
  'publications',
  'customSections',
  'layout',
] as const;

export type CanonicalDiffSectionKey = (typeof CANONICAL_DIFF_SECTION_KEYS)[number];

export const SECTION_DISPLAY_NAMES: Record<CanonicalDiffSectionKey, string> = {
  personalInfo: 'Candidate Header & Contact',
  summary: 'Executive Summary',
  links: 'Profile Links',
  experience: 'Work Experience',
  projects: 'Projects',
  skills: 'Skills & Competencies',
  education: 'Education',
  certifications: 'Certifications',
  achievements: 'Achievements & Honors',
  publications: 'Publications',
  customSections: 'Custom Sections',
  layout: 'Section Order & Visibility',
};

export const POST_SUBMISSION_STAGES = [
  'applied',
  'screening',
  'online_assessment',
  'interview',
  'offer',
  'accepted',
  'rejected',
  'withdrawn',
] as const;

export type SampleSizeStatus = 'empty' | 'small_sample' | 'observed';

export interface StageProgressionRowDto {
  stage: (typeof POST_SUBMISSION_STAGES)[number];
  uniqueApplicationsReachedCount: number;
  currentStatusCount: number;
  totalEffectiveOccurrencesCount: number;
  rateOverSubmittedPercent: number | null;
}

export interface ApplicationFunnelDto {
  sampleSizeStatus: SampleSizeStatus;
  smallSampleThreshold: number;
  submittedTotalCount: number;
  unsubmittedSummary: {
    totalUnsubmittedCount: number;
    savedCount: number;
    withdrawnBeforeApplyCount: number;
  };
  progressionMetrics: {
    anyProgressBeyondAppliedCount: number;
    anyProgressRatePercent: number | null;
    interviewReachedCount: number;
    interviewRatePercent: number | null;
    offerReachedCount: number;
    offerRatePercent: number | null;
    acceptedCount: number;
    acceptedRatePercent: number | null;
    rejectedCount: number;
    withdrawnAfterSubmitCount: number;
    activeInPipelineCount: number;
    reopenedApplicationsCount: number;
  };
  stageProgression: StageProgressionRowDto[];
  correctedTransitionsExcludedCount: number;
  disclaimer: string;
}

export interface BranchOutcomeRowDto {
  bucketKey: string;
  kind: 'active_branch' | 'detached_historical_branch' | 'branchless_commit';
  branchId: string | null;
  branchName: string | null;
  displayName: string;
  color: string;
  isDefault: boolean;
  observedHistoricalBranchNames: string[];
  submittedCount: number;
  sampleSizeStatus: SampleSizeStatus;
  screeningCount: number;
  onlineAssessmentCount: number;
  interviewCount: number;
  offerCount: number;
  acceptedCount: number;
  rejectedCount: number;
  withdrawnCount: number;
  activeCount: number;
  interviewRatePercent: number | null;
  offerRatePercent: number | null;
  unsubmittedSavedCount: number;
}

export interface BranchOutcomesDto {
  totalSubmittedApplications: number;
  buckets: BranchOutcomeRowDto[];
  attributionNotes: string[];
  disclaimer: string;
}

export interface SectionModificationRowDto {
  sectionKey: CanonicalDiffSectionKey;
  sectionName: string;
  commitsTouchingSection: number;
  modificationRatePercent: number | null;
  totalEntityChanges: number;
}

export interface ResumeEvolutionDto {
  totalCommits: number;
  countsByCategory: {
    initial: number;
    feat: number;
    fix: number;
    refactor: number;
    aiOpt: number;
    merge: number;
    restore: number;
  };
  aiOptimizationShareOfNonInitialPercent: number | null;
  analyzedEditingCommitsCount: number;
  excludedCommitCounts: {
    initial: number;
    merge: number;
    restore: number;
    missingParent: number;
  };
  sectionModificationFrequencyStatus: 'complete' | 'no_editing_commits' | 'exceeds_inline_diff_limit';
  sectionModificationFrequency: SectionModificationRowDto[];
  commitActivityByDate: Array<{ date: string; totalCommits: number; aiOptCommits: number }>;
  branches: Array<{
    branchId: string;
    name: string;
    displayName: string;
    color: string;
    isDefault: boolean;
    headCommitId: string | null;
    directCommitCount: number;
    createdAt: string;
  }>;
  evolutionNotes: string[];
}

export interface DocumentedSkillEntryDto {
  normalizedKey: string;
  displayName: string;
  sources: Array<'skill_category' | 'experience' | 'project' | 'custom_section'>;
}

export interface AlgorithmVersionScoreSummaryDto {
  algorithmVersion: string;
  scoredCount: number;
  averageScore: number | null;
  minScore: number | null;
  maxScore: number | null;
}

export interface ApplicationJdCohortSummaryDto {
  totalApplications: number;
  preSubmissionCount?: number;
  atSubmissionCount?: number;
  scoredCount: number;
  insufficientRequirementsCount: number;
  deletedAnalysisRecordCount: number;
  byAlgorithmVersion: AlgorithmVersionScoreSummaryDto[];
}

export interface SkillCoverageAndAlignmentDto {
  documentedSkillCoverage: {
    initialCommitId: string | null;
    defaultBranchId: string | null;
    defaultBranchName: string | null;
    defaultBranchHeadCommitId: string | null;
    initialUniqueSkillsCount: number;
    defaultHeadUniqueSkillsCount: number;
    unionAcrossBranchHeadsCount: number;
    addedInDefaultHead: DocumentedSkillEntryDto[];
    removedFromDefaultHead: DocumentedSkillEntryDto[];
    defaultHeadSkills: DocumentedSkillEntryDto[];
    branchHeadCoverage: Array<{
      branchId: string;
      name: string;
      displayName: string;
      isDefault: boolean;
      headCommitId: string | null;
      uniqueSkillsCount: number;
    }>;
    defaultBranchAncestryTimeline: Array<{
      commitId: string;
      createdAt: string;
      category: string;
      uniqueSkillsCount: number;
      addedCountSinceParent: number;
      removedCountSinceParent: number;
    }>;
    coverageNote: string;
  };
  jdAlignmentSummary: {
    totalAnalysisRuns: number;
    commitTargetRunsCount: number;
    draftTargetRunsCount: number;
    scoredRunsCount: number;
    insufficientRequirementsRunsCount: number;
    byAlgorithmVersion: AlgorithmVersionScoreSummaryDto[];
    analysesTimeline: Array<{
      id: string;
      evaluatedAt: string;
      company: string;
      jobTitle: string;
      targetType: 'commit' | 'draft';
      commitId: string | null;
      branchId: string | null;
      algorithmVersion: string;
      alignmentScore: number | null;
      insufficientRequirements: boolean;
    }>;
    methodologyNote: string;
  };
  applicationJdAttribution: {
    availableAtSubmission: ApplicationJdCohortSummaryDto;
    retrospectivePostSubmission: ApplicationJdCohortSummaryDto;
    unlinkedSubmittedCount: number;
  };
  requirementCoverage: {
    eligibleAnalysisRunsDenominator: number;
    negativeRequirementsExcludedCount: number;
    totalPositiveRequirementsEvaluated: number;
    required: { total: number; matched: number; partial: number; missing: number };
    preferred: { total: number; matched: number; partial: number; missing: number };
    topRecurringMissingTerms: Array<{
      normalizedTerm: string;
      displayTerm: string;
      analysisRunsCount: number;
      shareOfEligibleRunsPercent: number | null;
    }>;
    note: string;
  };
}

export interface ResumeAnalyticsReportDto {
  resumeId: string;
  resumeTitle: string;
  computedAt: string;
  reportCompleteness: {
    isComplete: boolean;
    totalCommits: number;
    totalApplications: number;
    totalJdAnalyses: number;
    notes: string[];
  };
  funnel: ApplicationFunnelDto;
  branchOutcomes: BranchOutcomesDto;
  evolution: ResumeEvolutionDto;
  skillCoverageAndAlignment: SkillCoverageAndAlignmentDto;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function computeRate(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return round1((numerator / denominator) * 100);
}

export function classifySampleSize(count: number): SampleSizeStatus {
  if (count <= 0) return 'empty';
  if (count < SMALL_SAMPLE_THRESHOLD) return 'small_sample';
  return 'observed';
}

function normalizeSkillKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function extractDocumentedSkills(snapshot: ResumeData): DocumentedSkillEntryDto[] {
  const byKey = new Map<
    string,
    {
      displayName: string;
      sources: Set<DocumentedSkillEntryDto['sources'][number]>;
    }
  >();

  const record = (
    raw: string | undefined,
    source: DocumentedSkillEntryDto['sources'][number]
  ) => {
    if (!raw) return;
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;
    const key = normalizeSkillKey(trimmed);
    const existing = byKey.get(key);
    if (existing) {
      existing.sources.add(source);
    } else {
      byKey.set(key, { displayName: trimmed, sources: new Set([source]) });
    }
  };

  for (const cat of snapshot.skillCategories ?? []) {
    for (const sk of cat.skills ?? []) {
      record(sk.name, 'skill_category');
    }
  }
  for (const exp of snapshot.experience ?? []) {
    for (const t of exp.technologies ?? []) {
      record(t, 'experience');
    }
  }
  for (const proj of snapshot.projects ?? []) {
    for (const t of proj.technologies ?? []) {
      record(t, 'project');
    }
  }
  for (const cs of snapshot.customSections ?? []) {
    for (const entry of cs.entries ?? []) {
      for (const t of entry.technologies ?? []) {
        record(t, 'custom_section');
      }
    }
  }

  return Array.from(byKey.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([normalizedKey, val]) => ({
      normalizedKey,
      displayName: val.displayName,
      sources: Array.from(val.sources),
    }));
}

function groupScoresByAlgorithmVersion(
  items: Array<{ algorithmVersion: string; score: number | null }>
): AlgorithmVersionScoreSummaryDto[] {
  const byVersion = new Map<string, number[]>();
  for (const item of items) {
    if (item.score === null) continue;
    const arr = byVersion.get(item.algorithmVersion) ?? [];
    arr.push(item.score);
    byVersion.set(item.algorithmVersion, arr);
  }

  return Array.from(byVersion.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([algorithmVersion, scores]) => {
      const sum = scores.reduce((acc, s) => acc + s, 0);
      return {
        algorithmVersion,
        scoredCount: scores.length,
        averageScore: scores.length > 0 ? round1(sum / scores.length) : null,
        minScore: scores.length > 0 ? Math.min(...scores) : null,
        maxScore: scores.length > 0 ? Math.max(...scores) : null,
      };
    });
}

export function buildApplicationHistoriesMap(
  apps: JobApplicationSelect[],
  allEvents: ApplicationEventSelect[]
) {
  const eventsByAppId = new Map<string, ApplicationEventSelect[]>();
  for (const ev of allEvents) {
    const arr = eventsByAppId.get(ev.applicationId) ?? [];
    arr.push(ev);
    eventsByAppId.set(ev.applicationId, arr);
  }

  const historiesByAppId = new Map<
    string,
    ReturnType<typeof computeEffectiveStageHistory>
  >();
  for (const app of apps) {
    historiesByAppId.set(app.id, computeEffectiveStageHistory(eventsByAppId.get(app.id) ?? []));
  }
  return historiesByAppId;
}

export function computeApplicationFunnel(
  apps: JobApplicationSelect[],
  historiesByAppId: Map<string, ReturnType<typeof computeEffectiveStageHistory>>
): ApplicationFunnelDto {
  const submitted = apps.filter((a) => a.submittedAt !== null);
  const unsubmitted = apps.filter((a) => a.submittedAt === null);

  const savedCount = unsubmitted.filter((a) => a.status === 'saved').length;
  const withdrawnBeforeApplyCount = unsubmitted.filter((a) => a.status === 'withdrawn').length;

  const submittedTotal = submitted.length;
  const stageStats = new Map<
    (typeof POST_SUBMISSION_STAGES)[number],
    { uniqueReached: number; currentCount: number; occurrences: number }
  >();
  for (const stage of POST_SUBMISSION_STAGES) {
    stageStats.set(stage, { uniqueReached: 0, currentCount: 0, occurrences: 0 });
  }

  let anyProgressBeyondAppliedCount = 0;
  let interviewReachedCount = 0;
  let offerReachedCount = 0;
  let acceptedCount = 0;
  let rejectedCount = 0;
  let withdrawnAfterSubmitCount = 0;
  let activeInPipelineCount = 0;
  let reopenedApplicationsCount = 0;
  let correctedTransitionsExcludedCount = 0;

  const progressStages = new Set<ApplicationStatus>([
    'screening',
    'online_assessment',
    'interview',
    'offer',
    'accepted',
  ]);

  for (const app of submitted) {
    const hist = historiesByAppId.get(app.id) ?? computeEffectiveStageHistory([]);
    const reachedSet = new Set(hist.effectiveReachedStatuses);

    correctedTransitionsExcludedCount += hist.events.filter(
      (e) => e.supersededByEventId !== null
    ).length;

    const currentStageRow = stageStats.get(app.status as (typeof POST_SUBMISSION_STAGES)[number]);
    if (currentStageRow) {
      currentStageRow.currentCount += 1;
    }

    for (const st of POST_SUBMISSION_STAGES) {
      if (reachedSet.has(st)) {
        stageStats.get(st)!.uniqueReached += 1;
      }
    }

    // Only count non-correction events toward repeated stage occurrences so corrections do not inflate rounds
    for (const ev of hist.effectiveEvents) {
      if (ev.isCorrection) continue;
      const st = ev.toStatus as (typeof POST_SUBMISSION_STAGES)[number];
      const row = stageStats.get(st);
      if (row) {
        row.occurrences += 1;
      }
    }

    if (hist.effectiveReachedStatuses.some((s) => progressStages.has(s))) {
      anyProgressBeyondAppliedCount += 1;
    }
    if (reachedSet.has('interview')) {
      interviewReachedCount += 1;
    }
    if (reachedSet.has('offer')) {
      offerReachedCount += 1;
    }

    if (app.status === 'accepted') acceptedCount += 1;
    else if (app.status === 'rejected') rejectedCount += 1;
    else if (app.status === 'withdrawn') withdrawnAfterSubmitCount += 1;
    else activeInPipelineCount += 1;

    const wasReopened = hist.effectiveEvents.some(
      (ev) =>
        !ev.isCorrection &&
        (ev.fromStatus === 'rejected' || ev.fromStatus === 'withdrawn') &&
        ev.toStatus !== 'rejected' &&
        ev.toStatus !== 'withdrawn'
    );
    if (wasReopened) {
      reopenedApplicationsCount += 1;
    }
  }

  return {
    sampleSizeStatus: classifySampleSize(submittedTotal),
    smallSampleThreshold: SMALL_SAMPLE_THRESHOLD,
    submittedTotalCount: submittedTotal,
    unsubmittedSummary: {
      totalUnsubmittedCount: unsubmitted.length,
      savedCount,
      withdrawnBeforeApplyCount,
    },
    progressionMetrics: {
      anyProgressBeyondAppliedCount,
      anyProgressRatePercent: computeRate(anyProgressBeyondAppliedCount, submittedTotal),
      interviewReachedCount,
      interviewRatePercent: computeRate(interviewReachedCount, submittedTotal),
      offerReachedCount,
      offerRatePercent: computeRate(offerReachedCount, submittedTotal),
      acceptedCount,
      acceptedRatePercent: computeRate(acceptedCount, submittedTotal),
      rejectedCount,
      withdrawnAfterSubmitCount,
      activeInPipelineCount,
      reopenedApplicationsCount,
    },
    stageProgression: POST_SUBMISSION_STAGES.map((stage) => {
      const s = stageStats.get(stage)!;
      return {
        stage,
        uniqueApplicationsReachedCount: s.uniqueReached,
        currentStatusCount: s.currentCount,
        totalEffectiveOccurrencesCount: s.occurrences,
        rateOverSubmittedPercent: computeRate(s.uniqueReached, submittedTotal),
      };
    }),
    correctedTransitionsExcludedCount,
    disclaimer:
      'Based on currently retained records using effective stage history (superseded accidental transitions excluded). Descriptive counts only — do not imply sequential stages or hiring probability.',
  };
}

export function computeBranchOutcomes(
  branchRows: BranchSelect[],
  apps: JobApplicationSelect[],
  historiesByAppId: Map<string, ReturnType<typeof computeEffectiveStageHistory>>
): BranchOutcomesDto {
  const unsubmittedSavedByBranchId = new Map<string, number>();
  for (const app of apps) {
    if (app.submittedAt === null && app.status === 'saved' && app.branchId) {
      unsubmittedSavedByBranchId.set(
        app.branchId,
        (unsubmittedSavedByBranchId.get(app.branchId) ?? 0) + 1
      );
    }
  }

  type Acc = {
    bucketKey: string;
    kind: BranchOutcomeRowDto['kind'];
    branchId: string | null;
    branchName: string | null;
    displayName: string;
    color: string;
    isDefault: boolean;
    observedNames: Set<string>;
    submittedCount: number;
    screeningCount: number;
    onlineAssessmentCount: number;
    interviewCount: number;
    offerCount: number;
    acceptedCount: number;
    rejectedCount: number;
    withdrawnCount: number;
    activeCount: number;
    unsubmittedSavedCount: number;
  };

  const makeEmptyAcc = (params: {
    bucketKey: string;
    kind: BranchOutcomeRowDto['kind'];
    branchId: string | null;
    branchName: string | null;
    displayName: string;
    color: string;
    isDefault: boolean;
    unsubmittedSavedCount: number;
  }): Acc => ({
    ...params,
    observedNames: new Set<string>(),
    submittedCount: 0,
    screeningCount: 0,
    onlineAssessmentCount: 0,
    interviewCount: 0,
    offerCount: 0,
    acceptedCount: 0,
    rejectedCount: 0,
    withdrawnCount: 0,
    activeCount: 0,
  });

  const activeById = new Map<string, Acc>();
  for (const br of branchRows) {
    activeById.set(
      br.id,
      makeEmptyAcc({
        bucketKey: `branch:${br.id}`,
        kind: 'active_branch',
        branchId: br.id,
        branchName: br.name,
        displayName: br.displayName,
        color: br.color,
        isDefault: br.isDefault,
        unsubmittedSavedCount: unsubmittedSavedByBranchId.get(br.id) ?? 0,
      })
    );
  }

  const detachedHistorical = makeEmptyAcc({
    bucketKey: '__detached_historical__',
    kind: 'detached_historical_branch',
    branchId: null,
    branchName: null,
    displayName: 'Detached Historical Branches (Branch Deleted)',
    color: '#946B12',
    isDefault: false,
    unsubmittedSavedCount: 0,
  });

  const branchless = makeEmptyAcc({
    bucketKey: '__branchless_commit__',
    kind: 'branchless_commit',
    branchId: null,
    branchName: null,
    displayName: 'Intentionally Branchless Submissions',
    color: '#525252',
    isDefault: false,
    unsubmittedSavedCount: 0,
  });

  const submitted = apps.filter((a) => a.submittedAt !== null);

  for (const app of submitted) {
    const hist = historiesByAppId.get(app.id) ?? computeEffectiveStageHistory([]);
    const reached = new Set(hist.effectiveReachedStatuses);

    let target: Acc;
    if (app.branchId && activeById.has(app.branchId)) {
      target = activeById.get(app.branchId)!;
    } else if (app.submittedBranchName !== null) {
      target = detachedHistorical;
      target.observedNames.add(app.submittedBranchName);
    } else {
      target = branchless;
    }

    target.submittedCount += 1;
    if (reached.has('screening')) target.screeningCount += 1;
    if (reached.has('online_assessment')) target.onlineAssessmentCount += 1;
    if (reached.has('interview')) target.interviewCount += 1;
    if (reached.has('offer')) target.offerCount += 1;
    if (app.status === 'accepted') target.acceptedCount += 1;
    else if (app.status === 'rejected') target.rejectedCount += 1;
    else if (app.status === 'withdrawn') target.withdrawnCount += 1;
    else target.activeCount += 1;
  }

  const orderedAccs: Acc[] = [...activeById.values()];
  if (detachedHistorical.submittedCount > 0) {
    orderedAccs.push(detachedHistorical);
  }
  if (branchless.submittedCount > 0) {
    orderedAccs.push(branchless);
  }

  return {
    totalSubmittedApplications: submitted.length,
    buckets: orderedAccs.map((a) => ({
      bucketKey: a.bucketKey,
      kind: a.kind,
      branchId: a.branchId,
      branchName: a.branchName,
      displayName: a.displayName,
      color: a.color,
      isDefault: a.isDefault,
      observedHistoricalBranchNames: Array.from(a.observedNames).sort(),
      submittedCount: a.submittedCount,
      sampleSizeStatus: classifySampleSize(a.submittedCount),
      screeningCount: a.screeningCount,
      onlineAssessmentCount: a.onlineAssessmentCount,
      interviewCount: a.interviewCount,
      offerCount: a.offerCount,
      acceptedCount: a.acceptedCount,
      rejectedCount: a.rejectedCount,
      withdrawnCount: a.withdrawnCount,
      activeCount: a.activeCount,
      interviewRatePercent: computeRate(a.interviewCount, a.submittedCount),
      offerRatePercent: computeRate(a.offerCount, a.submittedCount),
      unsubmittedSavedCount: a.unsubmittedSavedCount,
    })),
    attributionNotes: [
      'Active branches are grouped by immutable branch UUID so renaming a branch preserves unified metrics.',
      'Phase 8 stores branchId (nullable on delete) and submittedBranchName without a separate deleted-branch UUID; therefore deleted-branch submissions are aggregated in one Detached Historical Branches bucket rather than inferred by name.',
      'Intentionally branchless commit submissions are reported separately from detached deleted branches.',
    ],
    disclaimer:
      'Observed outcomes grouped by submission branch attribution. Correlations are descriptive over currently retained records and never establish causal resume effect.',
  };
}

export function computeResumeEvolution(
  branchRows: BranchSelect[],
  commitRows: CommitSelect[],
  parentRows: CommitParentSelect[]
): ResumeEvolutionDto {
  const counts = {
    initial: 0,
    feat: 0,
    fix: 0,
    refactor: 0,
    aiOpt: 0,
    merge: 0,
    restore: 0,
  };

  const activityMap = new Map<string, { totalCommits: number; aiOptCommits: number }>();
  const directCommitsByBranch = new Map<string, number>();
  const commitById = new Map<string, CommitSelect>();

  for (const c of commitRows) {
    commitById.set(c.id, c);
    if (c.branchId) {
      directCommitsByBranch.set(c.branchId, (directCommitsByBranch.get(c.branchId) ?? 0) + 1);
    }

    switch (c.category) {
      case 'initial':
        counts.initial += 1;
        break;
      case 'feat':
        counts.feat += 1;
        break;
      case 'fix':
        counts.fix += 1;
        break;
      case 'refactor':
        counts.refactor += 1;
        break;
      case 'ai-opt':
        counts.aiOpt += 1;
        break;
      case 'merge':
        counts.merge += 1;
        break;
      case 'restore':
        counts.restore += 1;
        break;
      default:
        break;
    }

    const day = c.createdAt.toISOString().slice(0, 10);
    const cur = activityMap.get(day) ?? { totalCommits: 0, aiOptCommits: 0 };
    cur.totalCommits += 1;
    if (c.category === 'ai-opt') cur.aiOptCommits += 1;
    activityMap.set(day, cur);
  }

  const primaryParentByCommitId = new Map<string, string>();
  for (const p of parentRows) {
    if (p.position === 0) {
      primaryParentByCommitId.set(p.commitId, p.parentCommitId);
    }
  }

  const nonInitialCount = commitRows.length - counts.initial;
  const aiOptimizationShareOfNonInitialPercent = computeRate(counts.aiOpt, nonInitialCount);

  const ELIGIBLE_EDIT_CATEGORIES = new Set(['feat', 'fix', 'refactor', 'ai-opt']);
  const sectionCounts = new Map<
    CanonicalDiffSectionKey,
    { commitsTouching: number; entityChanges: number }
  >();
  for (const key of CANONICAL_DIFF_SECTION_KEYS) {
    sectionCounts.set(key, { commitsTouching: 0, entityChanges: 0 });
  }

  let analyzedEditingCommitsCount = 0;
  let missingParent = 0;
  let sectionModificationFrequencyStatus: ResumeEvolutionDto['sectionModificationFrequencyStatus'] =
    'complete';

  if (commitRows.length > MAX_ANALYTICS_INLINE_DIFF_COMMITS) {
    sectionModificationFrequencyStatus = 'exceeds_inline_diff_limit';
  } else {
    for (const c of commitRows) {
      if (!ELIGIBLE_EDIT_CATEGORIES.has(c.category)) continue;
      const parentId = primaryParentByCommitId.get(c.id);
      const parentCommit = parentId ? commitById.get(parentId) : undefined;
      if (!parentCommit) {
        missingParent += 1;
        continue;
      }

      analyzedEditingCommitsCount += 1;
      const diff = diffService.computeStructuralDiff(
        parentCommit.snapshot as ResumeData,
        c.snapshot as ResumeData,
        {
          fromCommitId: parentCommit.id,
          toCommitId: c.id,
        }
      );

      const touchedInCommit = new Set<CanonicalDiffSectionKey>();
      for (const sec of diff.level1Sections) {
        if (sec.status === 'unchanged') continue;
        const key = sec.sectionKey as CanonicalDiffSectionKey;
        const bucket = sectionCounts.get(key);
        if (!bucket) continue;
        if (!touchedInCommit.has(key)) {
          touchedInCommit.add(key);
          bucket.commitsTouching += 1;
        }
        bucket.entityChanges += sec.changeCount;
      }
    }
    if (analyzedEditingCommitsCount === 0) {
      sectionModificationFrequencyStatus = 'no_editing_commits';
    }
  }

  return {
    totalCommits: commitRows.length,
    countsByCategory: counts,
    aiOptimizationShareOfNonInitialPercent,
    analyzedEditingCommitsCount,
    excludedCommitCounts: {
      initial: counts.initial,
      merge: counts.merge,
      restore: counts.restore,
      missingParent,
    },
    sectionModificationFrequencyStatus,
    sectionModificationFrequency: CANONICAL_DIFF_SECTION_KEYS.map((key) => {
      const stats = sectionCounts.get(key)!;
      return {
        sectionKey: key,
        sectionName: SECTION_DISPLAY_NAMES[key],
        commitsTouchingSection: stats.commitsTouching,
        modificationRatePercent:
          sectionModificationFrequencyStatus === 'exceeds_inline_diff_limit'
            ? null
            : computeRate(stats.commitsTouching, analyzedEditingCommitsCount),
        totalEntityChanges: stats.entityChanges,
      };
    }),
    commitActivityByDate: Array.from(activityMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, val]) => ({
        date,
        totalCommits: val.totalCommits,
        aiOptCommits: val.aiOptCommits,
      })),
    branches: branchRows.map((br) => ({
      branchId: br.id,
      name: br.name,
      displayName: br.displayName,
      color: br.color,
      isDefault: br.isDefault,
      headCommitId: br.headCommitId ?? null,
      directCommitCount: directCommitsByBranch.get(br.id) ?? 0,
      createdAt: br.createdAt.toISOString(),
    })),
    evolutionNotes: [
      'Section modification frequency evaluates primary-parent diffs across feat, fix, refactor, and ai-opt editing commits.',
      'Initial, merge, and restore commits are included in overall commit totals and category counts, and excluded from section-editing rates (though merge and restore commits can still alter document snapshots).',
      'Section rates are independent (commits modifying multiple sections count toward each touched section, so percentages may sum above 100%).',
      'Branch directCommitCount reflects historical commit-origin metadata (commit.branchId), not exclusive DAG ancestry.',
    ],
  };
}

export function computeSkillCoverageAndAlignment(
  resumeRow: { defaultBranchId: string | null },
  branchRows: BranchSelect[],
  commitRows: CommitSelect[],
  parentRows: CommitParentSelect[],
  apps: JobApplicationSelect[],
  jdRows: JdAnalysisSelect[]
): SkillCoverageAndAlignmentDto {
  const commitById = new Map(commitRows.map((c) => [c.id, c]));
  const primaryParentByCommitId = new Map<string, string>();
  const allParentsByCommitId = new Map<string, string[]>();
  for (const p of parentRows) {
    if (p.position === 0) {
      primaryParentByCommitId.set(p.commitId, p.parentCommitId);
    }
    const list = allParentsByCommitId.get(p.commitId) ?? [];
    list.push(p.parentCommitId);
    allParentsByCommitId.set(p.commitId, list);
  }

  // Initial commit: earliest commit with no parents (or earliest category='initial')
  const rootCommit =
    commitRows.find(
      (c) =>
        (allParentsByCommitId.get(c.id)?.length ?? 0) === 0 || c.category === 'initial'
    ) ?? null;

  const defaultBranch =
    branchRows.find((b) =>
      resumeRow.defaultBranchId ? b.id === resumeRow.defaultBranchId : b.isDefault
    ) ??
    branchRows.find((b) => b.isDefault) ??
    null;

  const defaultHeadCommit =
    defaultBranch?.headCommitId ? commitById.get(defaultBranch.headCommitId) ?? null : null;

  const initialSkills = rootCommit
    ? extractDocumentedSkills(rootCommit.snapshot as ResumeData)
    : [];
  const defaultHeadSkills = defaultHeadCommit
    ? extractDocumentedSkills(defaultHeadCommit.snapshot as ResumeData)
    : [];

  const initialKeys = new Set(initialSkills.map((s) => s.normalizedKey));
  const defaultHeadKeys = new Set(defaultHeadSkills.map((s) => s.normalizedKey));

  const addedInDefaultHead = defaultHeadSkills.filter(
    (s) => !initialKeys.has(s.normalizedKey)
  );
  const removedFromDefaultHead = initialSkills.filter(
    (s) => !defaultHeadKeys.has(s.normalizedKey)
  );

  // Union of unique documented skills across active branch HEAD snapshots
  const unionBranchKeys = new Set<string>();
  const branchHeadCoverage = branchRows.map((br) => {
    const head = br.headCommitId ? commitById.get(br.headCommitId) ?? null : null;
    const skills = head ? extractDocumentedSkills(head.snapshot as ResumeData) : [];
    for (const sk of skills) unionBranchKeys.add(sk.normalizedKey);
    return {
      branchId: br.id,
      name: br.name,
      displayName: br.displayName,
      isDefault: br.isDefault,
      headCommitId: br.headCommitId ?? null,
      uniqueSkillsCount: skills.length,
    };
  });

  // Walk default branch primary-parent lineage root -> HEAD (never interleaving unrelated branches)
  const ancestryReversed: CommitSelect[] = [];
  const visitedLineage = new Set<string>();
  let cursorId = defaultHeadCommit?.id ?? null;
  while (cursorId && !visitedLineage.has(cursorId)) {
    visitedLineage.add(cursorId);
    const c = commitById.get(cursorId);
    if (!c) break;
    ancestryReversed.push(c);
    cursorId = primaryParentByCommitId.get(cursorId) ?? null;
  }
  const defaultBranchLineage = ancestryReversed.reverse();
  const defaultBranchAncestryTimeline = defaultBranchLineage.map((commit, idx) => {
    const skills = extractDocumentedSkills(commit.snapshot as ResumeData);
    const curKeys = new Set(skills.map((s) => s.normalizedKey));
    const prevCommit = idx > 0 ? defaultBranchLineage[idx - 1] : null;
    const prevKeys = prevCommit
      ? new Set(
          extractDocumentedSkills(prevCommit.snapshot as ResumeData).map(
            (s) => s.normalizedKey
          )
        )
      : curKeys;

    let addedCountSinceParent = 0;
    let removedCountSinceParent = 0;
    if (prevCommit) {
      for (const k of curKeys) {
        if (!prevKeys.has(k)) addedCountSinceParent += 1;
      }
      for (const k of prevKeys) {
        if (!curKeys.has(k)) removedCountSinceParent += 1;
      }
    }

    return {
      commitId: commit.id,
      createdAt: commit.createdAt.toISOString(),
      category: commit.category,
      uniqueSkillsCount: skills.length,
      addedCountSinceParent,
      removedCountSinceParent,
    };
  });

  // JD Analysis Runs & Algorithm Version Grouping
  let commitTargetRunsCount = 0;
  let draftTargetRunsCount = 0;
  let scoredRunsCount = 0;
  let insufficientRequirementsRunsCount = 0;

  const sortedJdRows = [...jdRows].sort(
    (a, b) => a.evaluatedAt.getTime() - b.evaluatedAt.getTime()
  );

  const jdScoreItems: Array<{ algorithmVersion: string; score: number | null }> = [];
  for (const r of sortedJdRows) {
    if (r.targetType === 'commit') commitTargetRunsCount += 1;
    else draftTargetRunsCount += 1;

    if (r.alignmentScore === null || r.alignmentScore === undefined) {
      insufficientRequirementsRunsCount += 1;
    } else {
      scoredRunsCount += 1;
    }
    jdScoreItems.push({
      algorithmVersion: r.algorithmVersion,
      score: r.alignmentScore ?? null,
    });
  }

  // Application-linked JD attribution (only submitted apps)
  const submittedApps = apps.filter((a) => a.submittedAt !== null);
  const availPre = submittedApps.filter((a) => a.jdLinkedContext === 'pre_submission');
  const availAtSub = submittedApps.filter((a) => a.jdLinkedContext === 'submission');
  const availCombined = [...availPre, ...availAtSub];
  const retrospective = submittedApps.filter((a) => a.jdLinkedContext === 'retrospective');
  const unlinkedSubmittedCount = submittedApps.filter(
    (a) => a.jdEvaluatedSnapshotHash === null
  ).length;

  const buildCohort = (
    rows: JobApplicationSelect[],
    includePreAndAtCounts: boolean
  ): ApplicationJdCohortSummaryDto => {
    const scored = rows.filter((r) => r.jdAlignmentScoreSnapshot !== null);
    const insuff = rows.filter((r) => r.jdAlignmentScoreSnapshot === null);
    const deletedCount = rows.filter(
      (r) => r.jdAnalysisId === null && r.jdEvaluatedSnapshotHash !== null
    ).length;

    return {
      totalApplications: rows.length,
      ...(includePreAndAtCounts
        ? {
            preSubmissionCount: availPre.length,
            atSubmissionCount: availAtSub.length,
          }
        : {}),
      scoredCount: scored.length,
      insufficientRequirementsCount: insuff.length,
      deletedAnalysisRecordCount: deletedCount,
      byAlgorithmVersion: groupScoresByAlgorithmVersion(
        rows.map((r) => ({
          algorithmVersion: r.jdAnalysisAlgorithmVersion ?? 'unknown',
          score: r.jdAlignmentScoreSnapshot ?? null,
        }))
      ),
    };
  };

  // Requirement coverage & recurring missing terms (strictly positive requirements, max once per run)
  let eligibleAnalysisRunsDenominator = 0;
  let negativeRequirementsExcludedCount = 0;
  let totalPositiveRequirementsEvaluated = 0;
  const required = { total: 0, matched: 0, partial: 0, missing: 0 };
  const preferred = { total: 0, matched: 0, partial: 0, missing: 0 };
  const missingTermRuns = new Map<string, { displayTerm: string; runs: number }>();

  for (const run of sortedJdRows) {
    const breakdown = (run.matchingBreakdown as RequirementMatchBreakdown[] | null) ?? [];
    let hasPositiveInRun = false;
    const seenMissingTermsInRun = new Map<string, string>();

    for (const req of breakdown) {
      if (req.kind === 'negative') {
        negativeRequirementsExcludedCount += 1;
        continue;
      }
      hasPositiveInRun = true;
      totalPositiveRequirementsEvaluated += 1;

      const bucket = req.priority === 'preferred' ? preferred : required;
      bucket.total += 1;
      if (req.status === 'matched') bucket.matched += 1;
      else if (req.status === 'partial') bucket.partial += 1;
      else bucket.missing += 1;

      if (req.status === 'missing' || req.status === 'partial') {
        for (const rawTerm of req.missingTerms ?? []) {
          const clean = rawTerm.trim().replace(/\s+/g, ' ');
          if (!clean) continue;
          const key = clean.toLowerCase();
          if (!seenMissingTermsInRun.has(key)) {
            seenMissingTermsInRun.set(key, clean);
          }
        }
      }
    }

    if (hasPositiveInRun) {
      eligibleAnalysisRunsDenominator += 1;
      for (const [key, displayTerm] of seenMissingTermsInRun.entries()) {
        const cur = missingTermRuns.get(key);
        if (cur) {
          cur.runs += 1;
        } else {
          missingTermRuns.set(key, { displayTerm, runs: 1 });
        }
      }
    }
  }

  const topRecurringMissingTerms = Array.from(missingTermRuns.entries())
    .sort((a, b) => b[1].runs - a[1].runs || a[0].localeCompare(b[0]))
    .slice(0, 15)
    .map(([normalizedTerm, data]) => ({
      normalizedTerm,
      displayTerm: data.displayTerm,
      analysisRunsCount: data.runs,
      shareOfEligibleRunsPercent: computeRate(data.runs, eligibleAnalysisRunsDenominator),
    }));

  return {
    documentedSkillCoverage: {
      initialCommitId: rootCommit?.id ?? null,
      defaultBranchId: defaultBranch?.id ?? null,
      defaultBranchName: defaultBranch?.name ?? null,
      defaultBranchHeadCommitId: defaultHeadCommit?.id ?? null,
      initialUniqueSkillsCount: initialSkills.length,
      defaultHeadUniqueSkillsCount: defaultHeadSkills.length,
      unionAcrossBranchHeadsCount: unionBranchKeys.size,
      addedInDefaultHead,
      removedFromDefaultHead,
      defaultHeadSkills,
      branchHeadCoverage,
      defaultBranchAncestryTimeline,
      coverageNote:
        'Documented skill coverage compares trimmed, case-normalized entries across skill categories and experience/project/custom technologies without inferring unverified skill equivalences or competency growth. Default-branch timeline follows primary-parent ancestry.',
    },
    jdAlignmentSummary: {
      totalAnalysisRuns: sortedJdRows.length,
      commitTargetRunsCount,
      draftTargetRunsCount,
      scoredRunsCount,
      insufficientRequirementsRunsCount,
      byAlgorithmVersion: groupScoresByAlgorithmVersion(jdScoreItems),
      analysesTimeline: sortedJdRows.map((r) => {
        const sb = r.scoreBreakdown as { insufficientRequirements?: boolean } | null;
        return {
          id: r.id,
          evaluatedAt: r.evaluatedAt.toISOString(),
          company: r.company,
          jobTitle: r.jobTitle,
          targetType: r.targetType as 'commit' | 'draft',
          commitId: r.commitId ?? null,
          branchId: r.branchId ?? null,
          algorithmVersion: r.algorithmVersion,
          alignmentScore: r.alignmentScore ?? null,
          insufficientRequirements:
            Boolean(sb?.insufficientRequirements) || r.alignmentScore === null,
        };
      }),
      methodologyNote:
        'Counts represent JD analysis runs (not unique job postings), grouped separately by scoring algorithmVersion. Nullable insufficient-requirement scores are never coerced to zero. Differing JDs and snapshots make alignment scores unsuitable as proof of resume improvement or hiring likelihood.',
    },
    applicationJdAttribution: {
      availableAtSubmission: buildCohort(availCombined, true),
      retrospectivePostSubmission: buildCohort(retrospective, false),
      unlinkedSubmittedCount,
    },
    requirementCoverage: {
      eligibleAnalysisRunsDenominator,
      negativeRequirementsExcludedCount,
      totalPositiveRequirementsEvaluated,
      required,
      preferred,
      topRecurringMissingTerms,
      note: 'Each normalized missing term from positive requirements is counted at most once per JD analysis run; negative exclusion requirements are excluded. Repeated analyses of the same JD affect observed run frequencies.',
    },
  };
}

export class AnalyticsService {
  constructor(private readonly database: DbClient = db) {}

  async getResumeAnalytics(
    userId: string,
    resumeId: string
  ): Promise<ResumeAnalyticsReportDto> {
    uuidParamSchema.parse(userId);
    uuidParamSchema.parse(resumeId);

    return this.database.transaction(
      async (tx) => {
        const [resumeRow] = await tx
          .select({
            id: resumes.id,
            title: resumes.title,
            defaultBranchId: resumes.defaultBranchId,
          })
          .from(resumes)
          .where(
            and(
              eq(resumes.id, resumeId),
              eq(resumes.userId, userId),
              isNull(resumes.deletedAt)
            )
          )
          .limit(1);

        if (!resumeRow) {
          throw new AppError(
            `Resume not found with id: ${resumeId}`,
            404,
            undefined,
            'RESUME_NOT_FOUND'
          );
        }

        // Sequential reads inside one repeatable-read read-only transaction share a single PG client cleanly
        const branchRows = await tx
          .select()
          .from(branches)
          .where(eq(branches.resumeId, resumeId))
          .orderBy(asc(branches.createdAt), asc(branches.id));

        const commitRows = await tx
          .select()
          .from(commits)
          .where(eq(commits.resumeId, resumeId))
          .orderBy(asc(commits.createdAt), asc(commits.id));

        const parentRows = await tx
          .select()
          .from(commitParents)
          .where(eq(commitParents.resumeId, resumeId));

        const appRows = await tx
          .select()
          .from(jobApplications)
          .where(eq(jobApplications.resumeId, resumeId))
          .orderBy(asc(jobApplications.createdAt), asc(jobApplications.id));

        const eventRows = await tx
          .select()
          .from(applicationEvents)
          .where(eq(applicationEvents.resumeId, resumeId))
          .orderBy(asc(applicationEvents.applicationId), asc(applicationEvents.sequenceNumber));

        const jdRows = await tx
          .select()
          .from(jdAnalyses)
          .where(eq(jdAnalyses.resumeId, resumeId))
          .orderBy(asc(jdAnalyses.evaluatedAt), asc(jdAnalyses.id));

        const historiesByAppId = buildApplicationHistoriesMap(appRows, eventRows);
        const funnel = computeApplicationFunnel(appRows, historiesByAppId);
        const branchOutcomes = computeBranchOutcomes(
          branchRows,
          appRows,
          historiesByAppId
        );
        const evolution = computeResumeEvolution(branchRows, commitRows, parentRows);
        const skillCoverageAndAlignment = computeSkillCoverageAndAlignment(
          resumeRow,
          branchRows,
          commitRows,
          parentRows,
          appRows,
          jdRows
        );

        const completenessNotes: string[] = [];
        const isComplete =
          evolution.sectionModificationFrequencyStatus !== 'exceeds_inline_diff_limit';
        if (!isComplete) {
          completenessNotes.push(
            `Resume history has ${commitRows.length} commits, exceeding the ${MAX_ANALYTICS_INLINE_DIFF_COMMITS}-commit inline section-diff ceiling. Section modification rates are omitted as unavailable rather than truncated.`
          );
        }

        return {
          resumeId: resumeRow.id,
          resumeTitle: resumeRow.title,
          computedAt: new Date().toISOString(),
          reportCompleteness: {
            isComplete,
            totalCommits: commitRows.length,
            totalApplications: appRows.length,
            totalJdAnalyses: jdRows.length,
            notes: completenessNotes,
          },
          funnel,
          branchOutcomes,
          evolution,
          skillCoverageAndAlignment,
        };
      },
      {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      }
    );
  }
}

export const analyticsService = new AnalyticsService();

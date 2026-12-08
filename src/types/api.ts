export type ApiCoreSectionKey =
  | 'summary'
  | 'links'
  | 'experience'
  | 'education'
  | 'projects'
  | 'skills'
  | 'certifications'
  | 'achievements'
  | 'publications';

export const API_CORE_SECTION_KEYS: readonly ApiCoreSectionKey[] = [
  'summary',
  'links',
  'experience',
  'education',
  'projects',
  'skills',
  'certifications',
  'achievements',
  'publications',
] as const;

export type ApiSkillLevel = 'Expert' | 'Proficient' | 'Familiar';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  createdAt?: string;
}

export interface RegisterRequest {
  email: string;
  fullName: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthSessionData {
  user: AuthUser;
  csrfToken: string;
  expiresAt: string;
}

export interface LogoutAllData {
  revokedCount: number;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  message?: string;
}

export interface ApiPersonalInfo {
  fullName: string;
  headline?: string;
  email?: string;
  phone?: string;
  location?: string;
}

export interface ApiLinkItem {
  id: string;
  label: string;
  url: string;
}

export interface ApiExperienceItem {
  id: string;
  company: string;
  position: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  isCurrent: boolean;
  description?: string;
  highlights: string[];
  technologies: string[];
}

export interface ApiEducationItem {
  id: string;
  institution: string;
  degree?: string;
  fieldOfStudy?: string;
  location?: string;
  startDate?: string;
  endDate?: string;
  isCurrent: boolean;
  grade?: string;
  description?: string;
  honors: string[];
  coursework: string[];
}

export interface ApiProjectItem {
  id: string;
  name: string;
  tagline?: string;
  role?: string;
  url?: string;
  githubUrl?: string;
  startDate?: string;
  endDate?: string;
  isCurrent: boolean;
  description?: string;
  highlights: string[];
  technologies: string[];
  metrics: string[];
}

export interface ApiSkillItem {
  id: string;
  name: string;
  level?: ApiSkillLevel;
}

export interface ApiSkillCategory {
  id: string;
  category: string;
  skills: ApiSkillItem[];
}

export interface ApiCertificationItem {
  id: string;
  name: string;
  issuer?: string;
  issueDate?: string;
  expiryDate?: string;
  url?: string;
  credentialId?: string;
}

export interface ApiAchievementItem {
  id: string;
  title: string;
  issuer?: string;
  date?: string;
  description?: string;
  metric?: string;
}

export interface ApiPublicationItem {
  id: string;
  title: string;
  publisher?: string;
  date?: string;
  url?: string;
  authors: string[];
}

export interface ApiCustomEntryItem {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  isCurrent?: boolean;
  location?: string;
  highlights: string[];
  technologies: string[];
  links: ApiLinkItem[];
}

export interface ApiCustomSection {
  id: string;
  title: string;
  entries: ApiCustomEntryItem[];
}

export interface ApiResumeData {
  schemaVersion: 2;
  personalInfo: ApiPersonalInfo;
  summary: string;
  links: ApiLinkItem[];
  experience: ApiExperienceItem[];
  education: ApiEducationItem[];
  projects: ApiProjectItem[];
  skillCategories: ApiSkillCategory[];
  certifications: ApiCertificationItem[];
  achievements: ApiAchievementItem[];
  publications: ApiPublicationItem[];
  customSections: ApiCustomSection[];
  sectionOrder: string[];
  visibleSections: Record<string, boolean>;
}

export type ApiCreateLinkInput = Omit<ApiLinkItem, 'id'>;
export type ApiCreateExperienceInput = Omit<
  ApiExperienceItem,
  'id' | 'isCurrent' | 'highlights' | 'technologies'
> & {
  isCurrent?: boolean;
  highlights?: string[];
  technologies?: string[];
};
export type ApiCreateEducationInput = Omit<
  ApiEducationItem,
  'id' | 'isCurrent' | 'honors' | 'coursework'
> & {
  isCurrent?: boolean;
  honors?: string[];
  coursework?: string[];
};
export type ApiCreateProjectInput = Omit<
  ApiProjectItem,
  'id' | 'isCurrent' | 'highlights' | 'technologies' | 'metrics'
> & {
  isCurrent?: boolean;
  highlights?: string[];
  technologies?: string[];
  metrics?: string[];
};
export type ApiCreateSkillItemInput = Omit<ApiSkillItem, 'id'>;
export type ApiCreateSkillCategoryInput = {
  category: string;
  skills?: ApiCreateSkillItemInput[];
};
export type ApiCreateCertificationInput = Omit<ApiCertificationItem, 'id'>;
export type ApiCreateAchievementInput = Omit<ApiAchievementItem, 'id'>;
export type ApiCreatePublicationInput = Omit<ApiPublicationItem, 'id' | 'authors'> & {
  authors?: string[];
};
export type ApiCreateCustomEntryInput = Omit<
  ApiCustomEntryItem,
  'id' | 'highlights' | 'technologies' | 'links'
> & {
  highlights?: string[];
  technologies?: string[];
  links?: ApiCreateLinkInput[];
};
export type ApiCreateCustomSectionInput = {
  title: string;
  entries?: ApiCreateCustomEntryInput[];
};

export interface ApiCreateResumeDataInput {
  personalInfo: ApiPersonalInfo;
  summary?: string;
  links?: ApiCreateLinkInput[];
  experience?: ApiCreateExperienceInput[];
  education?: ApiCreateEducationInput[];
  projects?: ApiCreateProjectInput[];
  skillCategories?: ApiCreateSkillCategoryInput[];
  certifications?: ApiCreateCertificationInput[];
  achievements?: ApiCreateAchievementInput[];
  publications?: ApiCreatePublicationInput[];
  customSections?: ApiCreateCustomSectionInput[];
  sectionOrder?: string[];
  visibleSections?: Record<string, boolean>;
}

export interface ApiCreateResumeRequest {
  title: string;
  data: ApiCreateResumeDataInput;
  initialCommitMessage?: string;
}

export interface ApiResumeSummary {
  id: string;
  userId: string;
  title: string;
  defaultBranchId: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiBranchEntity {
  id: string;
  resumeId: string;
  name: string;
  displayName: string;
  color: string;
  description: string;
  headCommitId: string | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ApiCommitEntity {
  id: string;
  resumeId: string;
  branchId: string | null;
  parentCommitIds: string[];
  message: string;
  category: 'initial' | 'feat' | 'fix' | 'refactor' | 'ai-opt' | 'merge' | 'restore';
  schemaVersion: number;
  snapshot: ApiResumeData;
  createdAt: string;
}

export interface ApiResumeWithGraph {
  resume: ApiResumeSummary;
  branches: ApiBranchEntity[];
  activeBranch: ApiBranchEntity;
  headCommit: ApiCommitEntity;
}

export interface ApiExtractedDocument {
  fileName: string;
  mimeType: string;
  text: string;
  characterCount: number;
  pageCount?: number;
}

export interface ApiParsedResumeImport {
  fileName: string;
  mimeType: string;
  characterCount: number;
  pageCount?: number;
  extractedText: string;
  suggestedTitle: string;
  draft: ApiResumeData;
  unmappedLines: string[];
  warnings: string[];
}

export interface ApiCommitEntityCounts {
  experience: number;
  projects: number;
  skills: number;
  education: number;
}

export interface ApiCommitSummary {
  id: string;
  resumeId: string;
  branchId: string | null;
  parentCommitIds: string[];
  message: string;
  category: ApiCommitEntity['category'];
  schemaVersion: number;
  entityCounts: ApiCommitEntityCounts;
  createdAt: string;
}

export interface ApiResumeHistoryGraph {
  resume: ApiResumeSummary;
  branches: ApiBranchEntity[];
  commits: ApiCommitSummary[];
  rootCommitId: string | null;
}

export interface ApiUpdateLinkInput extends Partial<Omit<ApiLinkItem, 'id'>> {
  id?: string;
}

export interface ApiUpdateExperienceInput
  extends Partial<Omit<ApiExperienceItem, 'id'>> {
  id?: string;
}

export interface ApiUpdateEducationInput
  extends Partial<Omit<ApiEducationItem, 'id'>> {
  id?: string;
}

export interface ApiUpdateProjectInput extends Partial<Omit<ApiProjectItem, 'id'>> {
  id?: string;
}

export interface ApiUpdateSkillItemInput
  extends Partial<Omit<ApiSkillItem, 'id' | 'level'>> {
  id?: string;
  level?: ApiSkillLevel | null;
}

export interface ApiUpdateSkillCategoryInput {
  id?: string;
  category?: string;
  skills?: ApiUpdateSkillItemInput[];
}

export interface ApiUpdateCertificationInput
  extends Partial<Omit<ApiCertificationItem, 'id'>> {
  id?: string;
}

export interface ApiUpdateAchievementInput
  extends Partial<Omit<ApiAchievementItem, 'id'>> {
  id?: string;
}

export interface ApiUpdatePublicationInput
  extends Partial<Omit<ApiPublicationItem, 'id'>> {
  id?: string;
}

export interface ApiUpdateCustomEntryInput
  extends Partial<Omit<ApiCustomEntryItem, 'id' | 'links'>> {
  id?: string;
  links?: ApiUpdateLinkInput[];
}

export interface ApiUpdateCustomSectionInput {
  id?: string;
  title?: string;
  entries?: ApiUpdateCustomEntryInput[];
}

export interface ApiUpdateResumeDataInput {
  personalInfo?: Partial<ApiPersonalInfo>;
  summary?: string;
  links?: ApiUpdateLinkInput[];
  experience?: ApiUpdateExperienceInput[];
  education?: ApiUpdateEducationInput[];
  projects?: ApiUpdateProjectInput[];
  skillCategories?: ApiUpdateSkillCategoryInput[];
  certifications?: ApiUpdateCertificationInput[];
  achievements?: ApiUpdateAchievementInput[];
  publications?: ApiUpdatePublicationInput[];
  customSections?: ApiUpdateCustomSectionInput[];
  sectionOrder?: string[];
  visibleSections?: Record<string, boolean>;
}

export interface ApiCreateBranchRequest {
  name: string;
  displayName: string;
  sourceCommitId: string;
  color?: string;
  description?: string;
}

export interface ApiCreateCommitRequest {
  expectedHeadCommitId: string;
  message: string;
  category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
  data: ApiUpdateResumeDataInput;
}

export interface ApiRestoreCommitRequest {
  expectedHeadCommitId: string;
  message?: string;
}

export interface ApiCreateCommitResult {
  branch: ApiBranchEntity;
  commit: ApiCommitEntity;
}

export interface ApiStructuralDiffResult {
  fromCommitId: string;
  toCommitId: string;
  fromBranchName: string;
  toBranchName: string;
  level1Sections: {
    sectionKey: string;
    sectionName: string;
    status: 'added' | 'removed' | 'modified' | 'unchanged';
    changeCount: number;
    summary: string;
  }[];
  level2Entities: {
    sectionKey: string;
    entityId: string;
    title: string;
    status: 'added' | 'removed' | 'modified' | 'unchanged';
    description: string;
  }[];
  level3Attributes: {
    sectionKey: string;
    entityTitle: string;
    attributeName: string;
    oldValue: string;
    newValue: string;
    type: 'text' | 'list_item_add' | 'list_item_remove' | 'tech_stack';
  }[];
  level4SemanticMeaning: {
    sectionKey: string;
    interpretation: string;
    confidence: 'High' | 'Medium' | 'Low';
    impact: string;
    reasoning: string;
  }[];
  stats: {
    totalAdditions: number;
    totalDeletions: number;
    totalModifications: number;
    semanticShiftScore: number;
  };
}

export type ApiMergeConflictType =
  | 'summary_divergence'
  | 'contradictory_field'
  | 'ordered_list_conflict'
  | 'modify_delete_conflict'
  | 'ordering_conflict'
  | 'visibility_conflict';

export type ApiMergeConflictValueKind =
  | 'required_string'
  | 'optional_string'
  | 'boolean'
  | 'string_array'
  | 'ordered_id_array'
  | 'entity_object';

export interface ApiMergeAutoAction {
  sectionKey: string;
  entityId: string;
  title: string;
  action: 'added_from_source' | 'kept_from_target' | 'removed_from_source' | 'non_conflicting_update';
  detail: string;
}

export interface ApiMergeConflictDescriptor {
  id: string;
  sectionKey: string;
  entityId: string;
  fieldPath: string;
  title: string;
  type: ApiMergeConflictType;
  valueKind: ApiMergeConflictValueKind;
  entitySchemaKey?: string;
  allowedIds?: string[];
  description: string;
  baseValue: unknown;
  sourceValue: unknown;
  targetValue: unknown;
}

export interface ApiMergeResolution {
  conflictId: string;
  choice: 'source' | 'target' | 'custom';
  customValue?: unknown;
}

export interface ApiMergePreviewRequest {
  sourceBranchId: string;
  targetBranchId: string;
  partialResolutions?: ApiMergeResolution[];
}

export interface ApiMergePreviewResult {
  status: 'already_up_to_date' | 'clean' | 'conflicts';
  isFastForwardEligible: boolean;
  lcaCommit: ApiCommitSummary;
  sourceBranch: ApiBranchEntity;
  targetBranch: ApiBranchEntity;
  sourceHeadCommitId: string;
  targetHeadCommitId: string;
  autoMergedEntities: ApiMergeAutoAction[];
  conflicts: ApiMergeConflictDescriptor[];
}

export interface ApiMergeExecuteRequest {
  sourceBranchId: string;
  targetBranchId: string;
  expectedSourceHeadCommitId: string;
  expectedTargetHeadCommitId: string;
  message?: string;
  resolutions: ApiMergeResolution[];
}

export interface ApiDraftRecoveryPreviewRequest {
  baseCommitId: string;
  expectedTargetHeadCommitId: string;
  draftData: ApiUpdateResumeDataInput;
  partialResolutions?: ApiMergeResolution[];
}

export interface ApiDraftRecoveryPreviewResult {
  status: 'clean' | 'conflicts';
  baseCommit: ApiCommitSummary;
  targetBranch: ApiBranchEntity;
  targetHeadCommitId: string;
  autoMergedEntities: ApiMergeAutoAction[];
  conflicts: ApiMergeConflictDescriptor[];
}

export interface ApiDraftRecoveryCommitRequest {
  baseCommitId: string;
  expectedTargetHeadCommitId: string;
  draftData: ApiUpdateResumeDataInput;
  message: string;
  category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
  resolutions: ApiMergeResolution[];
}

// Phase 6 — AI-Powered JD Alignment & Evidence-Grounded Tailoring
export interface ApiStructuredJdRequirement {
  id: string;
  text: string;
  priority: 'required' | 'preferred';
  kind: 'positive' | 'negative';
  operator: 'SINGLE' | 'AND' | 'OR';
  terms: string[];
  minYears?: number | null;
  category:
    | 'technical_skill'
    | 'domain'
    | 'experience_duration'
    | 'qualification'
    | 'responsibility';
}

export interface ApiJdScoreBreakdown {
  algorithmVersion: string;
  disclaimer: string;
  insufficientRequirements: boolean;
  requiredWeight: 2;
  preferredWeight: 1;
  requiredTotal: number;
  requiredMatched: number;
  requiredPartial: number;
  preferredTotal: number;
  preferredMatched: number;
  preferredPartial: number;
  demonstratedCount: number;
  mentionedOnlyCount: number;
  weightedNumerator: number;
  weightedDenominator: number;
  overallScore: number | null;
}

export interface ApiRequirementMatchBreakdown {
  requirementId: string;
  text: string;
  priority: 'required' | 'preferred';
  kind: 'positive' | 'negative';
  operator: 'SINGLE' | 'AND' | 'OR';
  category: ApiStructuredJdRequirement['category'];
  weight: number;
  status: 'matched' | 'partial' | 'missing';
  strength:
    | 'demonstrated'
    | 'mentioned_only'
    | 'not_found'
    | 'negative_clear'
    | 'negative_violated';
  credit: number;
  matchedTerms: string[];
  missingTerms: string[];
  evidenceSources: string[];
  estimatedRelevantExperienceYears?: number | null;
  requiredYears?: number | null;
  durationNote?: string;
}

export interface ApiProviderEvidenceRef {
  sectionKey: 'summary' | 'experience' | 'projects' | 'education' | 'certifications' | 'skills';
  entityId: string;
  quote: string;
}

export interface ApiJdSuggestion {
  id: string;
  applicability: 'applicable' | 'informational_gap';
  kind:
    | 'rephrase'
    | 'grammar'
    | 'emphasis'
    | 'reorder_bullets'
    | 'missing_skill'
    | 'missing_qualification'
    | 'missing_experience';
  sectionKey: 'summary' | 'experience' | 'projects' | null;
  entityId: string | null;
  fieldPath: string | null;
  expectedOriginalValue: string | string[] | null;
  proposedValue: string | string[] | null;
  supportingEvidence: ApiProviderEvidenceRef[];
  rationale: string;
  addressedRequirements: string[];
  groundingStatus: 'verified_quote' | 'rejected_to_informational' | 'informational_only';
  groundingNote?: string;
}

export type ApiJdFallbackReason =
  | 'api_key_missing'
  | 'provider_timeout'
  | 'provider_error'
  | 'invalid_provider_output';

export interface ApiJdAnalysisSummary {
  id: string;
  resumeId: string;
  targetType: 'commit' | 'draft';
  branchId: string | null;
  commitId: string | null;
  draftBaseCommitId: string | null;
  evaluatedSnapshotHash: string;
  evaluatedAt: string;
  algorithmVersion: string;
  providerName: string;
  modelId: string;
  fallbackReason: ApiJdFallbackReason | null;
  company: string;
  jobTitle: string;
  alignmentScore: number | null;
  createdAt: string;
}

export interface ApiJdAnalysisDetail extends ApiJdAnalysisSummary {
  rawText: string;
  evaluatedSnapshot: ApiResumeData | null;
  entityIdMap?: Record<string, string>;
  requirements: ApiStructuredJdRequirement[];
  scoreBreakdown: ApiJdScoreBreakdown;
  matchingBreakdown: ApiRequirementMatchBreakdown[];
  suggestions: ApiJdSuggestion[];
}

export type ApiCreateJdAnalysisRequest =
  | {
      targetType: 'commit';
      commitId: string;
      branchId?: string;
      company: string;
      jobTitle: string;
      jdText: string;
    }
  | {
      targetType: 'draft';
      branchId?: string;
      draftBaseCommitId?: string | null;
      draftSnapshot: ApiResumeData;
      entityIdMap?: Record<string, string>;
      company: string;
      jobTitle: string;
      jdText: string;
    };

// Phase 8 — Application Pipeline Ledger & Submission Provenance
export type ApiApplicationStatus =
  | 'saved'
  | 'applied'
  | 'screening'
  | 'online_assessment'
  | 'interview'
  | 'offer'
  | 'accepted'
  | 'rejected'
  | 'withdrawn';

export type ApiApplicationEventType = 'created' | 'stage_transition' | 'stage_correction';
export type ApiJdLinkedContext = 'pre_submission' | 'submission' | 'retrospective';

export interface ApiApplicationEvent {
  id: string;
  resumeId: string;
  applicationId: string;
  sequenceNumber: number;
  applicationVersion: number;
  eventType: ApiApplicationEventType;
  fromStatus: ApiApplicationStatus | null;
  toStatus: ApiApplicationStatus;
  eventDate: string;
  note: string;
  isCorrection: boolean;
  correctsEventId: string | null;
  supersededByEventId: string | null;
  createdAt: string;
}

export interface ApiJobApplicationSummary {
  id: string;
  resumeId: string;
  company: string;
  jobTitle: string;
  location: string | null;
  salaryRange: string | null;
  jobUrl: string | null;
  notes: string;
  status: ApiApplicationStatus;
  branchId: string | null;
  submittedBranchName: string | null;
  branchDisplayName: string | null;
  isBranchDetached: boolean;
  commitId: string | null;
  commitMessage: string | null;
  commitCategory: string | null;
  commitCreatedAt: string | null;
  jdAnalysisId: string | null;
  jdAlignmentScoreSnapshot: number | null;
  jdEvaluatedSnapshotHash: string | null;
  jdAnalysisAlgorithmVersion: string | null;
  jdAnalyzedAt: string | null;
  jdLinkedAt: string | null;
  jdLinkedContext: ApiJdLinkedContext | null;
  isJdAnalysisDeleted: boolean;
  appliedDate: string | null;
  submittedAt: string | null;
  hasSubmitted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ApiJobApplicationDetail extends ApiJobApplicationSummary {
  events: ApiApplicationEvent[];
  effectiveEvents: ApiApplicationEvent[];
  effectiveReachedStatuses: ApiApplicationStatus[];
}

export interface ApiCompatibleJdAnalysis {
  id: string;
  resumeId: string;
  targetType: 'commit' | 'draft';
  branchId: string | null;
  commitId: string | null;
  evaluatedSnapshotHash: string;
  evaluatedAt: string;
  algorithmVersion: string;
  company: string;
  jobTitle: string;
  alignmentScore: number | null;
  insufficientRequirements: boolean;
  compatibilityReason: 'exact_commit_match' | 'exact_snapshot_hash_match';
  createdAt: string;
}

export interface ApiCreateApplicationRequest {
  company: string;
  jobTitle: string;
  location?: string | null;
  salaryRange?: string | null;
  jobUrl?: string | null;
  notes?: string;
  status?: 'saved' | 'applied';
  branchId?: string | null;
  commitId?: string | null;
  jdAnalysisId?: string | null;
  appliedDate?: string;
}

export interface ApiUpdateApplicationRequest {
  expectedVersion: number;
  company?: string;
  jobTitle?: string;
  location?: string | null;
  salaryRange?: string | null;
  jobUrl?: string | null;
  notes?: string;
  branchId?: string | null;
  commitId?: string | null;
  jdAnalysisId?: string | null;
}

export interface ApiTransitionApplicationRequest {
  expectedVersion: number;
  toStatus: ApiApplicationStatus;
  eventDate?: string;
  appliedDate?: string;
  note?: string;
  isCorrection?: boolean;
  correctsEventId?: string | null;
  branchId?: string | null;
  commitId?: string | null;
  jdAnalysisId?: string | null;
}

// Phase 9 — Empirical Resume & Application Analytics (Read-Only)
export type ApiSampleSizeStatus = 'empty' | 'small_sample' | 'observed';

export type ApiCanonicalDiffSectionKey =
  | 'personalInfo'
  | 'summary'
  | 'links'
  | 'experience'
  | 'projects'
  | 'skills'
  | 'education'
  | 'certifications'
  | 'achievements'
  | 'publications'
  | 'customSections'
  | 'layout';

export interface ApiStageProgressionRow {
  stage:
    | 'applied'
    | 'screening'
    | 'online_assessment'
    | 'interview'
    | 'offer'
    | 'accepted'
    | 'rejected'
    | 'withdrawn';
  uniqueApplicationsReachedCount: number;
  currentStatusCount: number;
  totalEffectiveOccurrencesCount: number;
  rateOverSubmittedPercent: number | null;
}

export interface ApiApplicationFunnel {
  sampleSizeStatus: ApiSampleSizeStatus;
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
  stageProgression: ApiStageProgressionRow[];
  correctedTransitionsExcludedCount: number;
  disclaimer: string;
}

export interface ApiBranchOutcomeRow {
  bucketKey: string;
  kind: 'active_branch' | 'detached_historical_branch' | 'branchless_commit';
  branchId: string | null;
  branchName: string | null;
  displayName: string;
  color: string;
  isDefault: boolean;
  observedHistoricalBranchNames: string[];
  submittedCount: number;
  sampleSizeStatus: ApiSampleSizeStatus;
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

export interface ApiBranchOutcomes {
  totalSubmittedApplications: number;
  buckets: ApiBranchOutcomeRow[];
  attributionNotes: string[];
  disclaimer: string;
}

export interface ApiSectionModificationRow {
  sectionKey: ApiCanonicalDiffSectionKey;
  sectionName: string;
  commitsTouchingSection: number;
  modificationRatePercent: number | null;
  totalEntityChanges: number;
}

export interface ApiResumeEvolution {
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
  sectionModificationFrequencyStatus:
    | 'complete'
    | 'no_editing_commits'
    | 'exceeds_inline_diff_limit';
  sectionModificationFrequency: ApiSectionModificationRow[];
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

export interface ApiDocumentedSkillEntry {
  normalizedKey: string;
  displayName: string;
  sources: Array<'skill_category' | 'experience' | 'project' | 'custom_section'>;
}

export interface ApiAlgorithmVersionScoreSummary {
  algorithmVersion: string;
  scoredCount: number;
  averageScore: number | null;
  minScore: number | null;
  maxScore: number | null;
}

export interface ApiApplicationJdCohortSummary {
  totalApplications: number;
  preSubmissionCount?: number;
  atSubmissionCount?: number;
  scoredCount: number;
  insufficientRequirementsCount: number;
  deletedAnalysisRecordCount: number;
  byAlgorithmVersion: ApiAlgorithmVersionScoreSummary[];
}

export interface ApiSkillCoverageAndAlignment {
  documentedSkillCoverage: {
    initialCommitId: string | null;
    defaultBranchId: string | null;
    defaultBranchName: string | null;
    defaultBranchHeadCommitId: string | null;
    initialUniqueSkillsCount: number;
    defaultHeadUniqueSkillsCount: number;
    unionAcrossBranchHeadsCount: number;
    addedInDefaultHead: ApiDocumentedSkillEntry[];
    removedFromDefaultHead: ApiDocumentedSkillEntry[];
    defaultHeadSkills: ApiDocumentedSkillEntry[];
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
    byAlgorithmVersion: ApiAlgorithmVersionScoreSummary[];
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
    availableAtSubmission: ApiApplicationJdCohortSummary;
    retrospectivePostSubmission: ApiApplicationJdCohortSummary;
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

export interface ApiResumeAnalyticsReport {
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
  funnel: ApiApplicationFunnel;
  branchOutcomes: ApiBranchOutcomes;
  evolution: ApiResumeEvolution;
  skillCoverageAndAlignment: ApiSkillCoverageAndAlignment;
}

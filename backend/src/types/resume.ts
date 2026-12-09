export const CORE_SECTION_KEYS = [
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

export type CoreSectionKey = (typeof CORE_SECTION_KEYS)[number];

export type SkillLevel = 'Expert' | 'Proficient' | 'Familiar';

export interface PersonalInfo {
  fullName: string;
  headline?: string;
  email?: string;
  phone?: string;
  location?: string;
}

export interface LinkItem {
  id: string;
  label: string;
  url: string;
}

export interface ExperienceItem {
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

export interface EducationItem {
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

export interface ProjectItem {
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

export interface SkillItem {
  id: string;
  name: string;
  level?: SkillLevel;
}

export interface SkillCategory {
  id: string;
  category: string;
  skills: SkillItem[];
}

export interface CertificationItem {
  id: string;
  name: string;
  issuer?: string;
  issueDate?: string;
  expiryDate?: string;
  url?: string;
  credentialId?: string;
}

export interface AchievementItem {
  id: string;
  title: string;
  issuer?: string;
  date?: string;
  description?: string;
  metric?: string;
}

export interface PublicationItem {
  id: string;
  title: string;
  publisher?: string;
  date?: string;
  url?: string;
  authors: string[];
}

export interface CustomEntryItem {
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
  links: LinkItem[];
}

export interface CustomSection {
  id: string;
  title: string;
  entries: CustomEntryItem[];
}

/**
 * Canonical stored ResumeData contract (schemaVersion: 2).
 * Every repeatable section and entry has an immutable backend-assigned UUID.
 */
export interface ResumeData {
  schemaVersion: 2;
  personalInfo: PersonalInfo;
  summary: string;
  links: LinkItem[];
  experience: ExperienceItem[];
  education: EducationItem[];
  projects: ProjectItem[];
  skillCategories: SkillCategory[];
  certifications: CertificationItem[];
  achievements: AchievementItem[];
  publications: PublicationItem[];
  customSections: CustomSection[];
  sectionOrder: string[];
  visibleSections: Record<string, boolean>;
}

// ---------------------------------------------------------------------------
// Client Input Types (IDs omitted on create; backend owns ID generation)
// ---------------------------------------------------------------------------

export type CreateLinkInput = Omit<LinkItem, 'id'>;
export type CreateExperienceInput = Omit<ExperienceItem, 'id' | 'isCurrent' | 'highlights' | 'technologies'> & {
  isCurrent?: boolean;
  highlights?: string[];
  technologies?: string[];
};
export type CreateEducationInput = Omit<EducationItem, 'id' | 'isCurrent' | 'honors' | 'coursework'> & {
  isCurrent?: boolean;
  honors?: string[];
  coursework?: string[];
};
export type CreateProjectInput = Omit<ProjectItem, 'id' | 'isCurrent' | 'highlights' | 'technologies' | 'metrics'> & {
  isCurrent?: boolean;
  highlights?: string[];
  technologies?: string[];
  metrics?: string[];
};
export type CreateSkillItemInput = Omit<SkillItem, 'id'>;
export type CreateSkillCategoryInput = {
  category: string;
  skills?: CreateSkillItemInput[];
};
export type CreateCertificationInput = Omit<CertificationItem, 'id'>;
export type CreateAchievementInput = Omit<AchievementItem, 'id'>;
export type CreatePublicationInput = Omit<PublicationItem, 'id' | 'authors'> & {
  authors?: string[];
};
export type CreateCustomEntryInput = Omit<CustomEntryItem, 'id' | 'highlights' | 'technologies' | 'links'> & {
  highlights?: string[];
  technologies?: string[];
  links?: CreateLinkInput[];
};
export type CreateCustomSectionInput = {
  title: string;
  entries?: CreateCustomEntryInput[];
};

export interface CreateResumeDataInput {
  personalInfo: PersonalInfo;
  summary?: string;
  links?: CreateLinkInput[];
  experience?: CreateExperienceInput[];
  education?: CreateEducationInput[];
  projects?: CreateProjectInput[];
  skillCategories?: CreateSkillCategoryInput[];
  certifications?: CreateCertificationInput[];
  achievements?: CreateAchievementInput[];
  publications?: CreatePublicationInput[];
  customSections?: CreateCustomSectionInput[];
  sectionOrder?: string[];
  visibleSections?: Record<string, boolean>;
}

export type UpdateLinkInput = Partial<Omit<LinkItem, 'id'>> & { id?: string };
export type UpdateExperienceInput = Partial<Omit<ExperienceItem, 'id'>> & { id?: string };
export type UpdateEducationInput = Partial<Omit<EducationItem, 'id'>> & { id?: string };
export type UpdateProjectInput = Partial<Omit<ProjectItem, 'id'>> & { id?: string };
export type UpdateSkillItemInput = Partial<Omit<SkillItem, 'id' | 'level'>> & {
  id?: string;
  level?: SkillLevel | null;
};
export type UpdateSkillCategoryInput = {
  id?: string;
  category?: string;
  skills?: UpdateSkillItemInput[];
};
export type UpdateCertificationInput = Partial<Omit<CertificationItem, 'id'>> & { id?: string };
export type UpdateAchievementInput = Partial<Omit<AchievementItem, 'id'>> & { id?: string };
export type UpdatePublicationInput = Partial<Omit<PublicationItem, 'id'>> & { id?: string };
export type UpdateCustomEntryInput = Omit<Partial<Omit<CustomEntryItem, 'id' | 'links'>>, 'id'> & {
  id?: string;
  links?: UpdateLinkInput[];
};
export type UpdateCustomSectionInput = {
  id?: string;
  title?: string;
  entries?: UpdateCustomEntryInput[];
};

export interface UpdateResumeDataInput {
  personalInfo?: Partial<PersonalInfo>;
  summary?: string;
  links?: UpdateLinkInput[];
  experience?: UpdateExperienceInput[];
  education?: UpdateEducationInput[];
  projects?: UpdateProjectInput[];
  skillCategories?: UpdateSkillCategoryInput[];
  certifications?: UpdateCertificationInput[];
  achievements?: UpdateAchievementInput[];
  publications?: UpdatePublicationInput[];
  customSections?: UpdateCustomSectionInput[];
  sectionOrder?: string[];
  visibleSections?: Record<string, boolean>;
}

export type CommitCategory = 'initial' | 'feat' | 'fix' | 'refactor' | 'ai-opt' | 'merge' | 'restore';

export interface ResumeSummary {
  id: string;
  userId: string;
  title: string;
  defaultBranchId: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BranchEntity {
  id: string;
  resumeId: string;
  name: string;
  displayName: string;
  color: string;
  description: string;
  headCommitId: string | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CommitEntity {
  id: string;
  resumeId: string;
  branchId: string | null;
  parentCommitIds: string[];
  message: string;
  category: CommitCategory;
  schemaVersion: number;
  snapshot: ResumeData;
  createdAt: Date;
}

export interface ResumeWithGraph {
  resume: ResumeSummary;
  branches: BranchEntity[];
  activeBranch: BranchEntity;
  headCommit: CommitEntity;
}

export interface CommitEntityCounts {
  experience: number;
  projects: number;
  skills: number;
  education: number;
}

export interface CommitSummary {
  id: string;
  resumeId: string;
  branchId: string | null;
  parentCommitIds: string[];
  message: string;
  category: CommitCategory;
  schemaVersion: number;
  entityCounts: CommitEntityCounts;
  createdAt: Date;
}

export interface ResumeHistoryGraph {
  resume: ResumeSummary;
  branches: BranchEntity[];
  commits: CommitSummary[];
  rootCommitId: string | null;
}

export interface CreateBranchInput {
  name: string;
  displayName: string;
  sourceCommitId: string;
  color?: string;
  description?: string;
}

export interface CreateCommitInput {
  expectedHeadCommitId: string;
  message: string;
  category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
  data: UpdateResumeDataInput;
}

export interface RestoreCommitInput {
  expectedHeadCommitId: string;
  message?: string;
}

export interface CreateCommitResult {
  branch: BranchEntity;
  commit: CommitEntity;
}

export interface StructuralDiffSection {
  sectionKey: string;
  sectionName: string;
  status: 'added' | 'removed' | 'modified' | 'unchanged';
  changeCount: number;
  summary: string;
}

export interface StructuralDiffEntity {
  sectionKey: string;
  entityId: string;
  title: string;
  status: 'added' | 'removed' | 'modified' | 'unchanged';
  description: string;
}

export interface StructuralDiffAttribute {
  sectionKey: string;
  entityTitle: string;
  attributeName: string;
  oldValue: string;
  newValue: string;
  type: 'text' | 'list_item_add' | 'list_item_remove' | 'tech_stack';
}

export interface StructuralDiffSemanticInsight {
  sectionKey: string;
  interpretation: string;
  confidence: 'High' | 'Medium' | 'Low';
  impact: string;
  reasoning: string;
}

export interface StructuralDiffResult {
  fromCommitId: string;
  toCommitId: string;
  fromBranchName: string;
  toBranchName: string;
  level1Sections: StructuralDiffSection[];
  level2Entities: StructuralDiffEntity[];
  level3Attributes: StructuralDiffAttribute[];
  level4SemanticMeaning: StructuralDiffSemanticInsight[];
  stats: {
    totalAdditions: number;
    totalDeletions: number;
    totalModifications: number;
    semanticShiftScore: number;
  };
}

export type MergeConflictType =
  | 'summary_divergence'
  | 'contradictory_field'
  | 'ordered_list_conflict'
  | 'modify_delete_conflict'
  | 'ordering_conflict'
  | 'visibility_conflict';

export type MergeConflictValueKind =
  | 'required_string'
  | 'optional_string'
  | 'boolean'
  | 'string_array'
  | 'ordered_id_array'
  | 'entity_object';

export interface MergeAutoAction {
  sectionKey: string;
  entityId: string;
  title: string;
  action: 'added_from_source' | 'kept_from_target' | 'removed_from_source' | 'non_conflicting_update';
  detail: string;
}

export interface MergeConflictDescriptor {
  id: string;
  sectionKey: string;
  entityId: string;
  fieldPath: string;
  title: string;
  type: MergeConflictType;
  valueKind: MergeConflictValueKind;
  entitySchemaKey?:
    | 'links'
    | 'experience'
    | 'education'
    | 'projects'
    | 'skillCategories'
    | 'skills'
    | 'certifications'
    | 'achievements'
    | 'publications'
    | 'customSections'
    | 'customEntries';
  allowedIds?: string[];
  description: string;
  baseValue: unknown;
  sourceValue: unknown;
  targetValue: unknown;
  candidateOptions?: {
    label: string;
    value: unknown;
  }[];
}

export interface MergeResolution {
  conflictId: string;
  choice: 'source' | 'target' | 'custom';
  customValue?: unknown;
}

export interface MergePreviewResult {
  status: 'already_up_to_date' | 'clean' | 'conflicts';
  isFastForwardEligible: boolean;
  lcaCommit: CommitSummary;
  sourceBranch: BranchEntity;
  targetBranch: BranchEntity;
  sourceHeadCommitId: string;
  targetHeadCommitId: string;
  autoMergedEntities: MergeAutoAction[];
  conflicts: MergeConflictDescriptor[];
}

export interface MergeExecuteInput {
  sourceBranchId: string;
  targetBranchId: string;
  expectedSourceHeadCommitId: string;
  expectedTargetHeadCommitId: string;
  message?: string;
  resolutions: MergeResolution[];
}

export interface DraftRecoveryPreviewResult {
  status: 'clean' | 'conflicts';
  baseCommit: CommitSummary;
  targetBranch: BranchEntity;
  targetHeadCommitId: string;
  autoMergedEntities: MergeAutoAction[];
  conflicts: MergeConflictDescriptor[];
}

export interface DraftRecoveryPreviewInput {
  baseCommitId: string;
  expectedTargetHeadCommitId: string;
  draftData: UpdateResumeDataInput;
  partialResolutions?: MergeResolution[];
}

export interface DraftRecoveryCommitInput {
  baseCommitId: string;
  expectedTargetHeadCommitId: string;
  draftData: UpdateResumeDataInput;
  message: string;
  category: 'feat' | 'fix' | 'refactor' | 'ai-opt';
  resolutions: MergeResolution[];
}

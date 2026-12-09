import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  date,
  timestamp,
  index,
  uniqueIndex,
  primaryKey,
  check,
  foreignKey,
  AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { branches, commits, resumes } from './resumes';
import { jdAnalyses } from './jdAnalyses';

export const APPLICATION_STATUSES = [
  'saved',
  'applied',
  'screening',
  'online_assessment',
  'interview',
  'offer',
  'accepted',
  'rejected',
  'withdrawn',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_EVENT_TYPES = [
  'created',
  'stage_transition',
  'stage_correction',
] as const;

export type ApplicationEventType = (typeof APPLICATION_EVENT_TYPES)[number];

export const JD_LINKED_CONTEXTS = [
  'pre_submission',
  'submission',
  'retrospective',
] as const;

export type JdLinkedContext = (typeof JD_LINKED_CONTEXTS)[number];

export const jobApplications = pgTable(
  'job_applications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resumeId: uuid('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    company: varchar('company', { length: 255 }).notNull(),
    jobTitle: varchar('job_title', { length: 255 }).notNull(),
    location: varchar('location', { length: 255 }),
    salaryRange: varchar('salary_range', { length: 128 }),
    jobUrl: varchar('job_url', { length: 2048 }),
    notes: text('notes').notNull().default(''),
    status: varchar('status', { length: 32 }).notNull(),
    branchId: uuid('branch_id'),
    submittedBranchName: varchar('submitted_branch_name', { length: 100 }),
    commitId: uuid('commit_id'),
    jdAnalysisId: uuid('jd_analysis_id'),
    jdAlignmentScoreSnapshot: integer('jd_alignment_score_snapshot'),
    jdEvaluatedSnapshotHash: varchar('jd_evaluated_snapshot_hash', { length: 64 }),
    jdAnalysisAlgorithmVersion: varchar('jd_analysis_algorithm_version', { length: 64 }),
    jdAnalyzedAt: timestamp('jd_analyzed_at', { withTimezone: true }),
    jdLinkedAt: timestamp('jd_linked_at', { withTimezone: true }),
    jdLinkedContext: varchar('jd_linked_context', { length: 32 }),
    appliedDate: date('applied_date', { mode: 'string' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('job_applications_resume_id_id_uidx').on(table.resumeId, table.id),
    index('job_applications_resume_status_updated_idx').on(
      table.resumeId,
      table.status,
      table.updatedAt
    ),
    index('job_applications_resume_commit_idx').on(table.resumeId, table.commitId),
    index('job_applications_resume_submitted_idx').on(table.resumeId, table.submittedAt),
    check(
      'job_applications_status_chk',
      sql`${table.status} IN ('saved','applied','screening','online_assessment','interview','offer','accepted','rejected','withdrawn')`
    ),
    check('job_applications_version_chk', sql`${table.version} >= 1`),
    check(
      'job_applications_jd_score_chk',
      sql`${table.jdAlignmentScoreSnapshot} IS NULL OR (${table.jdAlignmentScoreSnapshot} >= 0 AND ${table.jdAlignmentScoreSnapshot} <= 100)`
    ),
    check(
      'job_applications_jd_context_chk',
      sql`${table.jdLinkedContext} IS NULL OR ${table.jdLinkedContext} IN ('pre_submission','submission','retrospective')`
    ),
    check(
      'job_applications_submission_provenance_chk',
      sql`(${table.submittedAt} IS NULL AND ${table.status} IN ('saved','withdrawn') AND ${table.appliedDate} IS NULL AND ${table.submittedBranchName} IS NULL) OR (${table.submittedAt} IS NOT NULL AND ${table.status} <> 'saved' AND ${table.commitId} IS NOT NULL AND ${table.appliedDate} IS NOT NULL)`
    ),
    check(
      'job_applications_jd_meta_consistency_chk',
      sql`((${table.jdEvaluatedSnapshotHash} IS NULL AND ${table.jdAlignmentScoreSnapshot} IS NULL AND ${table.jdAnalysisAlgorithmVersion} IS NULL AND ${table.jdAnalyzedAt} IS NULL AND ${table.jdLinkedAt} IS NULL AND ${table.jdLinkedContext} IS NULL) OR (${table.jdEvaluatedSnapshotHash} IS NOT NULL AND ${table.jdAnalysisAlgorithmVersion} IS NOT NULL AND ${table.jdAnalyzedAt} IS NOT NULL AND ${table.jdLinkedAt} IS NOT NULL AND ${table.jdLinkedContext} IS NOT NULL)) AND (${table.jdAnalysisId} IS NULL OR ${table.jdEvaluatedSnapshotHash} IS NOT NULL)`
    ),
    foreignKey({
      name: 'job_applications_same_resume_branch_fk',
      columns: [table.resumeId, table.branchId],
      foreignColumns: [branches.resumeId, branches.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'job_applications_same_resume_commit_fk',
      columns: [table.resumeId, table.commitId],
      foreignColumns: [commits.resumeId, commits.id],
    }).onDelete('no action'),
    foreignKey({
      name: 'job_applications_same_resume_jd_analysis_fk',
      columns: [table.resumeId, table.jdAnalysisId],
      foreignColumns: [jdAnalyses.resumeId, jdAnalyses.id],
    }).onDelete('set null'),
  ]
);

export const applicationEvents = pgTable(
  'application_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resumeId: uuid('resume_id').notNull(),
    applicationId: uuid('application_id').notNull(),
    sequenceNumber: integer('sequence_number').notNull(),
    applicationVersion: integer('application_version').notNull(),
    eventType: varchar('event_type', { length: 32 }).notNull(),
    fromStatus: varchar('from_status', { length: 32 }),
    toStatus: varchar('to_status', { length: 32 }).notNull(),
    eventDate: date('event_date', { mode: 'string' }).notNull(),
    note: text('note').notNull().default(''),
    isCorrection: boolean('is_correction').notNull().default(false),
    correctsEventId: uuid('corrects_event_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('application_events_app_id_id_uidx').on(table.applicationId, table.id),
    uniqueIndex('application_events_app_seq_uidx').on(table.applicationId, table.sequenceNumber),
    uniqueIndex('application_events_unique_correction_target_uidx')
      .on(table.applicationId, table.correctsEventId)
      .where(sql`${table.correctsEventId} IS NOT NULL`),
    index('application_events_resume_id_idx').on(table.resumeId),
    check(
      'application_events_seq_chk',
      sql`${table.sequenceNumber} >= 1 AND ${table.applicationVersion} >= 1`
    ),
    check(
      'application_events_type_chk',
      sql`${table.eventType} IN ('created','stage_transition','stage_correction')`
    ),
    check(
      'application_events_status_chk',
      sql`(${table.fromStatus} IS NULL OR ${table.fromStatus} IN ('saved','applied','screening','online_assessment','interview','offer','accepted','rejected','withdrawn')) AND ${table.toStatus} IN ('saved','applied','screening','online_assessment','interview','offer','accepted','rejected','withdrawn')`
    ),
    check(
      'application_events_correction_consistency_chk',
      sql`((${table.eventType} = 'created' AND ${table.fromStatus} IS NULL AND ${table.isCorrection} = false AND ${table.correctsEventId} IS NULL) OR (${table.eventType} = 'stage_transition' AND ${table.fromStatus} IS NOT NULL AND ${table.isCorrection} = false AND ${table.correctsEventId} IS NULL) OR (${table.eventType} = 'stage_correction' AND ${table.fromStatus} IS NOT NULL AND ${table.isCorrection} = true AND ${table.correctsEventId} IS NOT NULL)) AND (${table.correctsEventId} IS NULL OR ${table.correctsEventId} <> ${table.id})`
    ),
    foreignKey({
      name: 'application_events_same_resume_app_fk',
      columns: [table.resumeId, table.applicationId],
      foreignColumns: [jobApplications.resumeId, jobApplications.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'application_events_same_app_corrects_fk',
      columns: [table.applicationId, table.correctsEventId],
      foreignColumns: [table.applicationId, table.id as AnyPgColumn],
    }).onDelete('no action'),
  ]
);

export const applicationCreationIdempotency = pgTable(
  'application_creation_idempotency',
  {
    resumeId: uuid('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    applicationId: uuid('application_id'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.resumeId, table.idempotencyKey] }),
    index('application_creation_idempotency_app_idx').on(table.resumeId, table.applicationId),
    foreignKey({
      name: 'app_idempotency_same_resume_app_fk',
      columns: [table.resumeId, table.applicationId],
      foreignColumns: [jobApplications.resumeId, jobApplications.id],
    }).onDelete('set null'),
  ]
);

export type JobApplicationSelect = typeof jobApplications.$inferSelect;
export type JobApplicationInsert = typeof jobApplications.$inferInsert;
export type ApplicationEventSelect = typeof applicationEvents.$inferSelect;
export type ApplicationEventInsert = typeof applicationEvents.$inferInsert;
export type ApplicationCreationIdempotencySelect =
  typeof applicationCreationIdempotency.$inferSelect;

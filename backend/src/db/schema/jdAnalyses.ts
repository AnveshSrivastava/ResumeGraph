import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core';
import { branches, commits, resumes } from './resumes';
import type { ResumeData } from '../../types/resume';

export const jdAnalyses = pgTable(
  'jd_analyses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resumeId: uuid('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    targetType: varchar('target_type', { length: 16 }).notNull(),
    branchId: uuid('branch_id'),
    commitId: uuid('commit_id'),
    draftBaseCommitId: uuid('draft_base_commit_id'),
    evaluatedSnapshot: jsonb('evaluated_snapshot').$type<ResumeData | null>(),
    evaluatedSnapshotHash: varchar('evaluated_snapshot_hash', { length: 64 }).notNull(),
    evaluatedAt: timestamp('evaluated_at', { withTimezone: true }).notNull(),
    algorithmVersion: varchar('algorithm_version', { length: 64 }).notNull(),
    providerName: varchar('provider_name', { length: 64 }).notNull(),
    modelId: varchar('model_id', { length: 128 }).notNull(),
    fallbackReason: varchar('fallback_reason', { length: 64 }),
    company: varchar('company', { length: 255 }).notNull(),
    jobTitle: varchar('job_title', { length: 255 }).notNull(),
    rawText: text('raw_text').notNull(),
    requirements: jsonb('requirements').notNull(),
    alignmentScore: integer('alignment_score'),
    scoreBreakdown: jsonb('score_breakdown').notNull(),
    matchingBreakdown: jsonb('matching_breakdown').notNull(),
    suggestions: jsonb('suggestions').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('jd_analyses_resume_id_id_uidx').on(table.resumeId, table.id),
    index('jd_analyses_resume_created_idx').on(table.resumeId, table.createdAt),
    index('jd_analyses_commit_id_idx').on(table.commitId),
    check('jd_analyses_target_type_chk', sql`${table.targetType} IN ('commit', 'draft')`),
    check(
      'jd_analyses_score_range_chk',
      sql`${table.alignmentScore} IS NULL OR (${table.alignmentScore} >= 0 AND ${table.alignmentScore} <= 100)`
    ),
    check(
      'jd_analyses_provenance_chk',
      sql`(${table.targetType} = 'commit' AND ${table.commitId} IS NOT NULL AND ${table.draftBaseCommitId} IS NULL AND ${table.evaluatedSnapshot} IS NULL) OR (${table.targetType} = 'draft' AND ${table.commitId} IS NULL AND ${table.evaluatedSnapshot} IS NOT NULL)`
    ),
    foreignKey({
      name: 'jd_analyses_same_resume_branch_fk',
      columns: [table.resumeId, table.branchId],
      foreignColumns: [branches.resumeId, branches.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'jd_analyses_same_resume_commit_fk',
      columns: [table.resumeId, table.commitId],
      foreignColumns: [commits.resumeId, commits.id],
    }).onDelete('no action'),
    foreignKey({
      name: 'jd_analyses_same_resume_draft_base_fk',
      columns: [table.resumeId, table.draftBaseCommitId],
      foreignColumns: [commits.resumeId, commits.id],
    }).onDelete('no action'),
  ]
);

export type JdAnalysisSelect = typeof jdAnalyses.$inferSelect;
export type JdAnalysisInsert = typeof jdAnalyses.$inferInsert;

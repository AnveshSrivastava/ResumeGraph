import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  integer,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
  primaryKey,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core';
import { users } from './users';
import type { ResumeData } from '../../types/resume';

export const resumes = pgTable(
  'resumes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    defaultBranchId: uuid('default_branch_id'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('resumes_user_id_deleted_at_idx').on(table.userId, table.deletedAt)]
);

export const branches = pgTable(
  'branches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resumeId: uuid('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    displayName: varchar('display_name', { length: 255 }).notNull(),
    color: varchar('color', { length: 32 }).notNull().default('#121212'),
    description: text('description').notNull().default(''),
    headCommitId: uuid('head_commit_id'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('branches_resume_id_id_uidx').on(table.resumeId, table.id),
    uniqueIndex('branches_resume_id_name_uidx').on(table.resumeId, table.name),
    uniqueIndex('branches_one_default_per_resume_uidx')
      .on(table.resumeId)
      .where(sql`${table.isDefault} = true`),
    index('branches_resume_id_idx').on(table.resumeId),
  ]
);

export const commits = pgTable(
  'commits',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    resumeId: uuid('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id'),
    message: text('message').notNull(),
    category: varchar('category', { length: 32 }).notNull().default('initial'),
    schemaVersion: integer('schema_version').notNull().default(2),
    snapshot: jsonb('snapshot').$type<ResumeData>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('commits_resume_id_id_uidx').on(table.resumeId, table.id),
    index('commits_resume_id_created_at_idx').on(table.resumeId, table.createdAt),
    index('commits_branch_id_idx').on(table.branchId),
  ]
);

export const commitParents = pgTable(
  'commit_parents',
  {
    resumeId: uuid('resume_id').notNull(),
    commitId: uuid('commit_id').notNull(),
    parentCommitId: uuid('parent_commit_id').notNull(),
    position: integer('position').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.commitId, table.parentCommitId] }),
    uniqueIndex('commit_parents_commit_position_uidx').on(table.commitId, table.position),
    index('commit_parents_parent_commit_id_idx').on(table.parentCommitId),
    index('commit_parents_resume_id_idx').on(table.resumeId),
    check('commit_parents_no_self_parent', sql`${table.commitId} <> ${table.parentCommitId}`),
    check('commit_parents_valid_position', sql`${table.position} >= 0 AND ${table.position} <= 1`),
    foreignKey({
      name: 'commit_parents_same_resume_commit_fk',
      columns: [table.resumeId, table.commitId],
      foreignColumns: [commits.resumeId, commits.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'commit_parents_same_resume_parent_fk',
      columns: [table.resumeId, table.parentCommitId],
      foreignColumns: [commits.resumeId, commits.id],
    }).onDelete('cascade'),
  ]
);

export const resumeCreationIdempotency = pgTable(
  'resume_creation_idempotency',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    resumeId: uuid('resume_id')
      .notNull()
      .references(() => resumes.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.idempotencyKey] }),
    index('resume_creation_idempotency_resume_id_idx').on(table.resumeId),
  ]
);

export type ResumeSelect = typeof resumes.$inferSelect;
export type ResumeInsert = typeof resumes.$inferInsert;
export type BranchSelect = typeof branches.$inferSelect;
export type BranchInsert = typeof branches.$inferInsert;
export type CommitSelect = typeof commits.$inferSelect;
export type CommitInsert = typeof commits.$inferInsert;
export type CommitParentSelect = typeof commitParents.$inferSelect;
export type CommitParentInsert = typeof commitParents.$inferInsert;
export type ResumeCreationIdempotencySelect = typeof resumeCreationIdempotency.$inferSelect;
export type ResumeCreationIdempotencyInsert = typeof resumeCreationIdempotency.$inferInsert;

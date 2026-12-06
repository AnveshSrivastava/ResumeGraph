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
  AnyPgColumn,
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
    headCommitId: uuid('head_commit_id').references((): AnyPgColumn => commits.id, {
      onDelete: 'set null',
    }),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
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
    branchId: uuid('branch_id').references((): AnyPgColumn => branches.id, {
      onDelete: 'set null',
    }),
    message: text('message').notNull(),
    category: varchar('category', { length: 32 }).notNull().default('initial'),
    schemaVersion: integer('schema_version').notNull().default(2),
    snapshot: jsonb('snapshot').$type<ResumeData>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('commits_resume_id_created_at_idx').on(table.resumeId, table.createdAt),
    index('commits_branch_id_idx').on(table.branchId),
  ]
);

export const commitParents = pgTable(
  'commit_parents',
  {
    commitId: uuid('commit_id')
      .notNull()
      .references(() => commits.id, { onDelete: 'cascade' }),
    parentCommitId: uuid('parent_commit_id')
      .notNull()
      .references(() => commits.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.commitId, table.parentCommitId] }),
    uniqueIndex('commit_parents_commit_position_uidx').on(table.commitId, table.position),
    index('commit_parents_parent_commit_id_idx').on(table.parentCommitId),
    check('commit_parents_no_self_parent', sql`${table.commitId} <> ${table.parentCommitId}`),
    check('commit_parents_valid_position', sql`${table.position} >= 0 AND ${table.position} <= 1`),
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

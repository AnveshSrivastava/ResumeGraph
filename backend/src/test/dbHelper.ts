import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema';

const testDbUrl =
  process.env.TEST_DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5433/resumegraph_test';

export function createTestDb() {
  const pool = new pg.Pool({ connectionString: testDbUrl });
  const db = drizzle(pool, { schema });
  return { pool, db };
}

export async function cleanTestDatabase(pool: pg.Pool): Promise<void> {
  await pool.query(
    'TRUNCATE TABLE application_creation_idempotency, application_events, job_applications, resume_creation_idempotency, jd_analyses, commit_parents, commits, branches, resumes, sessions, users RESTART IDENTITY CASCADE;'
  );
}

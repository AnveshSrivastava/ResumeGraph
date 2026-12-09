import http from 'node:http';
import { AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import { createApp } from '../src/app';
import { parseEnv } from '../src/config/env';
import { cleanTestDatabase, createTestDb } from '../src/test/dbHelper';
import { AuthService } from '../src/services/auth/auth.service';
import { PasswordService } from '../src/services/auth/password.service';
import { SessionService } from '../src/services/auth/session.service';
import { ResumeService } from '../src/services/resume.service';
import { JdAnalysisService } from '../src/services/jdAnalysis.service';
import { ApplicationService } from '../src/services/application.service';
import { AnalyticsService } from '../src/services/analytics.service';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function runConcurrentBatch(
  totalRequests: number,
  concurrency: number,
  fn: (idx: number) => Promise<number>
) {
  const latencies: number[] = [];
  let errors = 0;
  let nextIdx = 0;
  const tStart = performance.now();

  const worker = async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) return;
      const t0 = performance.now();
      try {
        const status = await fn(idx);
        if (status >= 400) errors++;
      } catch {
        errors++;
      }
      latencies.push(performance.now() - t0);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const durationMs = Number((performance.now() - tStart).toFixed(2));
  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    totalRequests,
    concurrency,
    errors,
    errorRate: Number((errors / totalRequests).toFixed(4)),
    durationMs,
    medianMs: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    maxMs: percentile(sorted, 100),
  };
}

async function main() {
  const { pool, db } = createTestDb();
  const testEnv = parseEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgresql://postgres:postgres@localhost:5432/resumegraph_test',
    CORS_ORIGIN: 'http://localhost:5173',
    AI_RATE_LIMIT_MAX: '200',
  });

  const passwordService = new PasswordService();
  const sessionService = new SessionService(db);
  const authService = new AuthService(db, passwordService, sessionService);
  const resumeService = new ResumeService(db);
  const jdAnalysisService = new JdAnalysisService(db);
  const applicationService = new ApplicationService(db);
  const analyticsService = new AnalyticsService(db);

  const app = createApp(testEnv, {
    authService,
    sessionService,
    resumeService,
    jdAnalysisService,
    applicationService,
    analyticsService,
  });

  let server: http.Server | null = null;
  try {
    await cleanTestDatabase(pool);
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // Register benchmark user
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({
        email: 'bench-load@example.com',
        fullName: 'Load Benchmark User',
        password: 'Benchmark-Strong-Password!',
      }),
    });
    const regJson = (await regRes.json()) as { data: { csrfToken: string } };
    const cookieLine = regRes.headers.getSetCookie().find((c) => c.startsWith(`${testEnv.COOKIE_NAME}=`));
    if (!cookieLine) throw new Error('Missing cookie in benchmark setup');
    const cookie = cookieLine.split(';')[0];
    const headers = {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:5173',
      Cookie: cookie,
      [testEnv.CSRF_HEADER_NAME]: regJson.data.csrfToken,
    };

    // Seed representative dataset: 120 commits across main + role branch, 25 applications with events, 10 JD runs
    const createRes = await fetch(`${baseUrl}/api/resumes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: 'Benchmark Systems Resume',
        data: {
          personalInfo: { fullName: 'Load Benchmark User', headline: 'Principal Engineer' },
          summary: 'Distributed systems architecture & PostgreSQL internals',
          experience: [
            {
              company: 'CoreCloud',
              position: 'Staff Engineer',
              technologies: ['TypeScript', 'PostgreSQL', 'Go'],
              highlights: ['Built multi-region control plane serving 10k req/s'],
            },
          ],
          skillCategories: [
            { category: 'Systems', skills: [{ name: 'TypeScript' }, { name: 'PostgreSQL' }] },
          ],
        },
      }),
    });
    const created = (await createRes.json()).data;
    const resumeId = created.resume.id as string;
    const mainBranchId = created.activeBranch.id as string;
    let mainHead = created.headCommit.id as string;
    const rootSnap = created.headCommit.snapshot;
    const { schemaVersion: _sv, ...editableBase } = rootSnap;

    for (let i = 1; i <= 80; i++) {
      const r = await fetch(`${baseUrl}/api/resumes/${resumeId}/branches/${mainBranchId}/commits`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          expectedHeadCommitId: mainHead,
          message: `Main evolution commit #${i}`,
          category: i % 4 === 0 ? 'ai-opt' : 'feat',
          data: {
            ...editableBase,
            summary: `Distributed systems architecture v${i} & PostgreSQL tuning`,
          },
        }),
      });
      mainHead = (await r.json()).data.commit.id;
    }

    const brRes = await fetch(`${baseUrl}/api/resumes/${resumeId}/branches`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'role-ai-infra',
        displayName: 'AI Infrastructure',
        sourceCommitId: created.headCommit.id,
      }),
    });
    const featureBranchId = (await brRes.json()).data.id as string;
    let featureHead = created.headCommit.id as string;
    for (let i = 1; i <= 39; i++) {
      const r = await fetch(`${baseUrl}/api/resumes/${resumeId}/branches/${featureBranchId}/commits`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          expectedHeadCommitId: featureHead,
          message: `Feature commit #${i}`,
          category: 'refactor',
          data: {
            ...editableBase,
            summary: `AI Inference cluster orchestration v${i}`,
          },
        }),
      });
      featureHead = (await r.json()).data.commit.id;
    }

    for (let j = 0; j < 10; j++) {
      await fetch(`${baseUrl}/api/resumes/${resumeId}/jd-analyses`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          company: `Company ${j}`,
          jobTitle: 'Staff Infrastructure Engineer',
          jdText: 'Required: TypeScript, PostgreSQL, Kubernetes, Rust. Preferred: Go, gRPC.',
          targetType: 'commit',
          branchId: mainBranchId,
          commitId: mainHead,
        }),
      });
    }

    for (let a = 0; a < 25; a++) {
      const appRes = await fetch(`${baseUrl}/api/resumes/${resumeId}/applications`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          company: `Target Org ${a}`,
          jobTitle: 'Distributed Systems Lead',
          status: a < 20 ? 'applied' : 'saved',
          ...(a < 20 ? { appliedDate: '2026-12-01', branchId: mainBranchId, commitId: mainHead } : {}),
        }),
      });
      if (a < 15) {
        const appJson = (await appRes.json()).data as { id: string; version: number };
        await fetch(`${baseUrl}/api/resumes/${resumeId}/applications/${appJson.id}/transitions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            expectedVersion: appJson.version,
            toStatus: 'interview',
            eventDate: '2026-12-05',
            note: 'Technical screen',
          }),
        });
      }
    }

    const memBeforeMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));
    const concurrency = 10;
    const iterations = 50;

    const resumeGet = await runConcurrentBatch(iterations, concurrency, async () =>
      (await fetch(`${baseUrl}/api/resumes/${resumeId}`, { headers: { Cookie: cookie } })).status
    );
    const diffGet = await runConcurrentBatch(iterations, concurrency, async () =>
      (
        await fetch(
          `${baseUrl}/api/resumes/${resumeId}/diff?from=${created.headCommit.id}&to=${mainHead}`,
          { headers: { Cookie: cookie } }
        )
      ).status
    );
    const mergePreview = await runConcurrentBatch(iterations, concurrency, async () =>
      (
        await fetch(`${baseUrl}/api/resumes/${resumeId}/merge/preview`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sourceBranchId: featureBranchId,
            targetBranchId: mainBranchId,
          }),
        })
      ).status
    );
    const appsList = await runConcurrentBatch(iterations, concurrency, async () =>
      (await fetch(`${baseUrl}/api/resumes/${resumeId}/applications`, { headers: { Cookie: cookie } })).status
    );
    const analyticsGet = await runConcurrentBatch(iterations, concurrency, async () =>
      (await fetch(`${baseUrl}/api/resumes/${resumeId}/analytics`, { headers: { Cookie: cookie } })).status
    );

    const memAfterMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2));

    console.log(
      JSON.stringify(
        {
          environment: {
            nodeVersion: process.version,
            platform: process.platform,
            arch: process.arch,
          },
          dataset: {
            totalCommits: 120,
            branches: 2,
            applications: 25,
            jdAnalyses: 10,
          },
          poolStats: {
            totalCount: pool.totalCount,
            idleCount: pool.idleCount,
            waitingCount: pool.waitingCount,
          },
          memoryRssMb: {
            before: memBeforeMb,
            after: memAfterMb,
            deltaMb: Number((memAfterMb - memBeforeMb).toFixed(2)),
          },
          benchmarks: {
            resumeGet,
            diffGet,
            mergePreview,
            appsList,
            analyticsGet,
          },
        },
        null,
        2
      )
    );

    const totalErrors =
      resumeGet.errors +
      diffGet.errors +
      mergePreview.errors +
      appsList.errors +
      analyticsGet.errors;
    if (totalErrors > 0) {
      throw new Error(`Load benchmark encountered ${totalErrors} HTTP error response(s).`);
    }
  } finally {
    if (server) {
      await new Promise((resolve) => server!.close(resolve));
    }
    await cleanTestDatabase(pool);
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});

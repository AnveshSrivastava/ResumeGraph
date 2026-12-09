import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // PostgreSQL integration suites share resumegraph_test and clean tables per test.
    fileParallelism: false,
  },
});

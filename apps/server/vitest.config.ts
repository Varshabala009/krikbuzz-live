import { defineConfig } from 'vitest/config';

// At most 2 test files at once: the database and real-time tests share one local PostgreSQL
// and the machine's CPU, and more parallel workers made them miss their timeouts.
export default defineConfig({
  test: {
    maxWorkers: 2,
  },
});

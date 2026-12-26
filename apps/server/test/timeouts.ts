/**
 * Per-test timeout for tests that wait on the real clock (fixed sleeps, heartbeats, the
 * simulator's interval) and often migrate a fresh schema too. Migrations take one advisory
 * lock for the whole database, so in a full run these tests queue behind each other and can
 * pass vitest's 5 s default even though each takes 2 to 3 s alone.
 */
export const REAL_TIME_TEST_TIMEOUT_MS = 15_000;

/**
 * For heavy tests: generating and replaying hundreds of scripts (1 to 2 s each alone), or
 * ingesting 300 balls one transaction at a time.
 * In a full run every test file shares the CPU, and these were seen taking 10 to 19 s.
 */
export const CPU_HEAVY_TEST_TIMEOUT_MS = 30_000;

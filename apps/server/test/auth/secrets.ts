/** A fixed test-only JWT secret (40 characters, above the 32 minimum). Never used outside tests. */
export const TEST_JWT_SECRET = 'test-only-jwt-secret-0123456789abcdefghi';

/**
 * Per-test timeout for the database-backed auth tests. argon2 is deliberately CPU-heavy, and
 * while the 100-signup test runs in parallel with other files, a test that hashes twice can
 * pass vitest's 5 s default on a loaded laptop. Alone, each of these tests takes under 3 s.
 */
export const AUTH_TEST_TIMEOUT_MS = 20_000;

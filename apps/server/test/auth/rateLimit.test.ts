import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS } from '../../src/api/rateLimits.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { authApp, post, signupBody } from './helpers.js';
import { sharedAuthDatabase } from './helpers.js';
import type { AuthTestApp } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('rate limits on auth', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();
  let t: AuthTestApp | undefined;
  afterEach(async () => {
    await t?.close();
    t = undefined;
  });

  it('allows 100 signups a minute from one IP, and gives 429 past the limit', async () => {
    t = await authApp(db());
    const app = t.app;
    const results = await Promise.all(Array.from({ length: 100 }, (_, i) => post(app, '/api/auth/signup', signupBody(i))));
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(100);
    expect((await t.db.pool.query('SELECT 1 FROM users')).rowCount).toBe(100);

    // fill the rest of the window cheaply: invalid bodies count but hash nothing
    const rest = DEFAULT_LIMITS.signupPerIpPerMinute - 100;
    for (let i = 0; i < rest; i++) expect((await post(app, '/api/auth/signup', {})).statusCode).toBe(400);
    const over = await post(app, '/api/auth/signup', signupBody('over'));
    expect(over.statusCode).toBe(429);
    expect(over.json()).toEqual({ error: { code: 'RATE_LIMITED', message: expect.any(String) } });
    expect(Number(over.headers['retry-after'])).toBeGreaterThan(0);
  }, 60_000);

  it('limits login per IP separately from signup', async () => {
    t = await authApp(db(), { limits: { loginPerIpPerMinute: 2 } });
    const login = () => post(t!.app, '/api/auth/login', {});
    expect([(await login()).statusCode, (await login()).statusCode, (await login()).statusCode]).toEqual([400, 400, 429]);
    expect((await post(t.app, '/api/auth/signup', {})).statusCode).toBe(400);
  });

  it('never limits health or the match feed', async () => {
    t = await authApp(db(), { limits: { signupPerIpPerMinute: 1 } });
    for (let i = 0; i < 50; i++) expect((await t.app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/matches' })).headers['x-ratelimit-limit']).toBeUndefined();
  });
});

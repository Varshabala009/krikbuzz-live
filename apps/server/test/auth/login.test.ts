import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedAdmin } from '../../src/services/auth.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { ADMIN, authApp, FAN_PASSWORD, post, signupFan } from './helpers.js';
import { sharedAuthDatabase } from './helpers.js';
import type { AuthTestApp } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('POST /api/auth/login', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();
  let t: AuthTestApp;
  beforeEach(async () => { t = await authApp(db()); });
  afterEach(async () => { await t?.close(); });

  const login = (body: unknown, headers: Record<string, string> = {}) => post(t.app, '/api/auth/login', body, headers);

  it('returns 200 with {token, user} and no secret in the body', async () => {
    const { user } = await signupFan(t.app, 1);
    const res = await login({ email: 'fan1@example.com', password: FAN_PASSWORD });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['token', 'user']);
    expect(body.user).toEqual(user);
    expect(res.body).not.toContain(FAN_PASSWORD);
    expect(res.body.toLowerCase()).not.toContain('hash');
  });

  it('matches the email ignoring case and surrounding spaces in the stored value', async () => {
    await signupFan(t.app, 2);
    expect((await login({ email: 'FAN2@EXAMPLE.com', password: FAN_PASSWORD })).statusCode).toBe(200);
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    await signupFan(t.app, 3);
    const wrongPassword = await login({ email: 'fan3@example.com', password: 'wrong password' });
    const unknownEmail = await login({ email: 'nobody@example.com', password: FAN_PASSWORD });
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.body).toBe(unknownEmail.body);
    expect(wrongPassword.json()).toEqual({ error: { code: 'INVALID_CREDENTIALS', message: 'email or password is incorrect' } });
  });

  it('gives 400 for a missing field, not 401', async () => {
    expect((await login({ email: 'fan@example.com' })).statusCode).toBe(400);
    expect((await login(undefined)).statusCode).toBe(400);
  });

  it('logs in the seeded admin with role admin', async () => {
    await seedAdmin(t.db.pool, ADMIN);
    const res = await login({ email: ADMIN.email, password: ADMIN.password });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ email: ADMIN.email, role: 'admin' });
  });

  describe('failed-login limit (20 a minute per email, failures only)', () => {
    it('allows 50 correct logins to one account in a minute', async () => {
      await signupFan(t.app, 4);
      const results = await Promise.all(Array.from({ length: 50 }, () => login({ email: 'fan4@example.com', password: FAN_PASSWORD })));
      expect(results.map((r) => r.statusCode)).toEqual(Array(50).fill(200));
    }, 30_000);

    it('blocks the email after 20 failures, even with the right password, and says when to retry', async () => {
      await signupFan(t.app, 5);
      for (let i = 0; i < 20; i++) expect((await login({ email: 'fan5@example.com', password: `wrong ${i}` })).statusCode).toBe(401);
      const blocked = await login({ email: 'FAN5@example.com', password: FAN_PASSWORD });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json()).toEqual({ error: { code: 'RATE_LIMITED', message: expect.any(String) } });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    }, 30_000);

    it('does not block other emails', async () => {
      await signupFan(t.app, 6);
      await signupFan(t.app, 7);
      for (let i = 0; i < 20; i++) await login({ email: 'fan6@example.com', password: `wrong ${i}` });
      expect((await login({ email: 'fan7@example.com', password: FAN_PASSWORD })).statusCode).toBe(200);
    }, 30_000);
  });
});

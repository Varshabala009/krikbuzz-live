import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SIGNUP_STATUS } from '../../src/api/auth.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { authApp, bearer, FAN_PASSWORD, post, signupBody } from './helpers.js';
import { sharedAuthDatabase } from './helpers.js';
import type { AuthTestApp } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('POST /api/auth/signup', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();
  let t: AuthTestApp;
  beforeEach(async () => { t = await authApp(db()); });
  afterEach(async () => { await t?.close(); });

  const signup = (body: unknown) => post(t.app, '/api/auth/signup', body);
  const roleInDb = async (email: string) =>
    (await t.db.pool.query<{ role: string }>('SELECT role FROM users WHERE lower(email) = lower($1)', [email])).rows[0]?.role;

  it('returns 201 with {token, user}; the user is a fan and nothing secret is in the body', async () => {
    const res = await signup(signupBody(1));
    expect(SIGNUP_STATUS).toBe(201);
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['token', 'user']);
    expect(body.token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(body.user).toEqual({ id: expect.any(Number), email: 'fan1@example.com', name: 'Fan 1', role: 'fan' });
    expect(res.body).not.toContain(FAN_PASSWORD);
    expect(res.body.toLowerCase()).not.toContain('hash');
    expect(res.body).not.toContain('$argon2');
  });

  it('always creates a fan, even when the body asks for admin', async () => {
    const res = await signup({ ...signupBody(2), role: 'admin' });
    expect(res.statusCode).toBe(201);
    expect(res.json().user.role).toBe('fan');
    expect(await roleInDb('fan2@example.com')).toBe('fan');
  });

  it('stores an argon2id hash, never the password', async () => {
    await signup(signupBody(3));
    const { rows } = await t.db.pool.query<{ password_hash: string }>('SELECT password_hash FROM users');
    expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0]?.password_hash).not.toContain(FAN_PASSWORD);
  });

  it('gives 409 for an email that is taken, ignoring case', async () => {
    expect((await signup(signupBody(4))).statusCode).toBe(201);
    const same = await signup(signupBody(4));
    expect(same.statusCode).toBe(409);
    expect(same.json()).toEqual({ error: { code: 'EMAIL_TAKEN', message: expect.any(String) } });
    const upper = await signup({ ...signupBody(4), email: 'FAN4@Example.COM' });
    expect(upper.statusCode).toBe(409);
    expect((await t.db.pool.query('SELECT 1 FROM users')).rowCount).toBe(1);
  });

  it('gives 409 to exactly one of two signups racing for the same email', async () => {
    const [a, b] = await Promise.all([signup(signupBody(5)), signup({ ...signupBody(5), email: 'Fan5@example.com' })]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
  });

  it.each([
    ['no body', undefined],
    ['missing email', { password: FAN_PASSWORD, name: 'A' }],
    ['missing password', { email: 'a@example.com', name: 'A' }],
    ['missing name', { email: 'a@example.com', password: FAN_PASSWORD }],
    ['bad email', { email: 'not-an-email', password: FAN_PASSWORD, name: 'A' }],
    ['password under 8', { email: 'a@example.com', password: 'short', name: 'A' }],
    ['password over 128', { email: 'a@example.com', password: 'x'.repeat(129), name: 'A' }],
    ['blank name', { email: 'a@example.com', password: FAN_PASSWORD, name: '   ' }],
    ['name over 80', { email: 'a@example.com', password: FAN_PASSWORD, name: 'n'.repeat(81) }],
    ['email over 254', { email: `${'a'.repeat(250)}@example.com`, password: FAN_PASSWORD, name: 'A' }],
    ['numbers instead of strings', { email: 1, password: 2, name: 3 }],
  ])('gives 400 VALIDATION for %s', async (_label, body) => {
    const res = await signup(body);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: { code: 'VALIDATION', message: expect.any(String) } });
  });

  it('refuses a body over 2 KB', async () => {
    const res = await signup({ ...signupBody(6), name: 'n'.repeat(3000) });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ error: { code: expect.any(String) } });
  });

  it('trims the email and name before storing them', async () => {
    const res = await signup({ email: '  spaced@example.com ', password: FAN_PASSWORD, name: '  Spaced  ' });
    expect(res.json().user).toMatchObject({ email: 'spaced@example.com', name: 'Spaced' });
  });

  it('issues a token that GET /api/auth/me accepts', async () => {
    const { token, user } = (await signup(signupBody(7))).json();
    const me = await t.app.inject({ method: 'GET', url: '/api/auth/me', headers: bearer(token) });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ user });
  });
});

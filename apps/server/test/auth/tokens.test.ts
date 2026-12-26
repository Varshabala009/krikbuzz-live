import { SignJWT } from 'jose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signToken, TOKEN_TTL_SECONDS, verifyToken } from '../../src/auth/tokens.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { authApp, bearer, signupFan, TEST_JWT_SECRET } from './helpers.js';
import { sharedAuthDatabase } from './helpers.js';
import type { AuthTestApp } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const key = new TextEncoder().encode(TEST_JWT_SECRET);
const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const T0 = new Date('2026-12-25T12:00:00Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

describe('tokens', () => {
  it('expire after exactly 7 days', async () => {
    expect(TOKEN_TTL_SECONDS).toBe(604_800);
    const token = await signToken(42, TEST_JWT_SECRET, T0);
    expect(await verifyToken(token, TEST_JWT_SECRET, at(TOKEN_TTL_SECONDS - 1))).toEqual({ userId: 42 });
    expect(await verifyToken(token, TEST_JWT_SECRET, at(TOKEN_TTL_SECONDS + 1))).toBeNull();
  });

  it('carry only the user id, not the role', async () => {
    const [, payload] = (await signToken(7, TEST_JWT_SECRET, T0)).split('.');
    expect(Object.keys(JSON.parse(Buffer.from(payload ?? '', 'base64url').toString())).sort()).toEqual(['exp', 'iat', 'sub']);
  });

  it('reject a wrong secret, a tampered payload or signature, alg none and other algorithms', async () => {
    const token = await signToken(1, TEST_JWT_SECRET, T0);
    const [header, payload, signature] = token.split('.');
    expect(await verifyToken(token, 'another-secret-that-is-long-enough-123', T0)).toBeNull();
    expect(await verifyToken(`${header}.${b64url({ sub: '2', iat: 0, exp: 4e9 })}.${signature}`, TEST_JWT_SECRET, T0)).toBeNull();
    expect(await verifyToken(`${header}.${payload}.${signature?.slice(0, -2)}AA`, TEST_JWT_SECRET, T0)).toBeNull();
    expect(await verifyToken(`${b64url({ alg: 'none', typ: 'JWT' })}.${payload}.`, TEST_JWT_SECRET, T0)).toBeNull();
    const hs512 = await new SignJWT({}).setProtectedHeader({ alg: 'HS512' }).setSubject('1').setIssuedAt().setExpirationTime('1h').sign(key);
    expect(await verifyToken(hs512, TEST_JWT_SECRET)).toBeNull();
  });

  it('reject a token without exp, and a sub that is not a user id', async () => {
    const noExp = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject('1').sign(key);
    expect(await verifyToken(noExp, TEST_JWT_SECRET)).toBeNull();
    const badSub = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject('admin').setExpirationTime('1h').sign(key);
    expect(await verifyToken(badSub, TEST_JWT_SECRET)).toBeNull();
  });
});

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('GET /api/auth/me', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();
  let t: AuthTestApp;
  let clock = T0;
  beforeEach(async () => {
    clock = T0;
    t = await authApp(db(), { now: () => clock });
  });
  afterEach(async () => { await t?.close(); });

  const me = (headers: Record<string, string>) => t.app.inject({ method: 'GET', url: '/api/auth/me', headers });

  it('returns the user for a valid token, and 401 once 7 days have passed', async () => {
    const { token, user } = await signupFan(t.app);
    clock = at(TOKEN_TTL_SECONDS - 3600);
    expect((await me(bearer(token))).json()).toEqual({ user });
    clock = at(TOKEN_TTL_SECONDS + 1);
    expect((await me(bearer(token))).statusCode).toBe(401);
  });

  it.each([
    ['no header', {}],
    ['not Bearer', { authorization: 'Basic abc' }],
    ['Bearer with no token', { authorization: 'Bearer ' }],
    ['garbage', { authorization: 'Bearer not.a.token' }],
  ])('gives 401 for %s', async (_label, headers) => {
    const res = await me(headers);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: { code: 'UNAUTHORIZED', message: expect.any(String) } });
  });

  it('accepts a lower-case "bearer" scheme', async () => {
    const { token } = await signupFan(t.app);
    expect((await me({ authorization: `bearer ${token}` })).statusCode).toBe(200);
  });

  it('gives 401 for a valid token whose user was deleted', async () => {
    const { token, user } = await signupFan(t.app);
    await t.db.pool.query('DELETE FROM users WHERE id = $1', [user.id]);
    expect((await me(bearer(token))).statusCode).toBe(401);
  });

  it('reads the role from the database, not the token', async () => {
    const { token, user } = await signupFan(t.app);
    await t.db.pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [user.id]);
    expect((await me(bearer(token))).json().user.role).toBe('admin');
  });
});

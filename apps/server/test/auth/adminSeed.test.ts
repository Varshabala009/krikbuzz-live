import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startServer } from '../../src/start.js';
import type { Started } from '../../src/start.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { ADMIN, post, sharedAuthDatabase, signupBody, TEST_JWT_SECRET } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('admin seed at startup', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const shared = sharedAuthDatabase();
  let db: TestDatabase;
  let started: Started | undefined;
  beforeEach(() => { db = shared(); });
  afterEach(async () => {
    await started?.stop();
    started = undefined;
  });

  const env = (extra: Record<string, string> = {}) => ({
    DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, SIM_ENABLED: 'false', MIGRATE_ON_START: 'false',
    ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, ...extra,
  });
  async function restart(extra: Record<string, string> = {}): Promise<Started> {
    await started?.stop();
    started = await startServer(env(extra));
    return started;
  }
  const adminRows = async () =>
    (await db.pool.query<{ id: number; name: string; role: string; password_hash: string }>("SELECT id, name, role, password_hash FROM users WHERE role = 'admin'")).rows;
  const login = (password: string) => post(started!.app, '/api/auth/login', { email: ADMIN.email, password });

  it('creates the admin before startServer returns (so before listening), and it can log in', async () => {
    expect((await restart()).adminSeed).toBe('created');
    const rows = await adminRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$/);
    const res = await login(ADMIN.password);
    expect(res.statusCode).toBe(200);
    expect(res.json().user.role).toBe('admin');
  });

  it('is safe on every restart: one row, and the hash is not recomputed when nothing changed', async () => {
    await restart();
    const [before] = await adminRows();
    expect((await restart()).adminSeed).toBe('unchanged');
    expect((await restart()).adminSeed).toBe('unchanged');
    const after = await adminRows();
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(before);
  });

  it('updates the name without re-hashing when only ADMIN_NAME changed', async () => {
    await restart();
    const [before] = await adminRows();
    expect((await restart({ ADMIN_NAME: 'Head Admin' })).adminSeed).toBe('updated');
    const [after] = await adminRows();
    expect(after?.name).toBe('Head Admin');
    expect(after?.password_hash).toBe(before?.password_hash);
  });

  it('re-hashes when ADMIN_PASSWORD changed: the new password works and the old one gets 401', async () => {
    await restart();
    const [before] = await adminRows();
    const newPassword = 'a brand new admin password';
    expect((await restart({ ADMIN_PASSWORD: newPassword })).adminSeed).toBe('updated');
    const [after] = await adminRows();
    expect(after?.id).toBe(before?.id);
    expect(after?.password_hash).not.toBe(before?.password_hash);
    expect((await login(newPassword)).statusCode).toBe(200);
    expect((await login(ADMIN.password)).statusCode).toBe(401);
  });

  it('refuses to start, and promotes nobody, when a fan already owns ADMIN_EMAIL', async () => {
    started = await startServer(env({ ADMIN_EMAIL: '', ADMIN_PASSWORD: '' }));
    const fan = await post(started.app, '/api/auth/signup', { ...signupBody('x'), email: 'ADMIN@example.com' });
    expect(fan.statusCode).toBe(201);
    await started.stop();
    started = undefined;

    await expect(startServer(env())).rejects.toThrow('ADMIN_EMAIL belongs to an existing fan account; refusing to promote it');
    const { rows } = await db.pool.query<{ role: string }>('SELECT role FROM users');
    expect(rows).toEqual([{ role: 'fan' }]);
  });

  it('gives 409 to a signup with the admin email, in any case', async () => {
    await restart();
    const res = await post(started!.app, '/api/auth/signup', { ...signupBody('y'), email: 'Admin@Example.com' });
    expect(res.statusCode).toBe(409);
  });

  it('skips the seed when the admin pair is not set outside production', async () => {
    expect((await restart({ ADMIN_EMAIL: '', ADMIN_PASSWORD: '' })).adminSeed).toBe('skipped');
    expect(await adminRows()).toEqual([]);
  });

  it('refuses to start in production without the admin pair, and without JWT_SECRET', async () => {
    await expect(startServer(env({ NODE_ENV: 'production', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' }))).rejects.toThrow(/NODE_ENV=production/);
    await expect(startServer({ ...env(), JWT_SECRET: '' })).rejects.toThrow(/JWT_SECRET/);
    await expect(startServer({ ...env(), JWT_SECRET: 'x'.repeat(31) })).rejects.toThrow(/JWT_SECRET must be at least 32/);
  });
});

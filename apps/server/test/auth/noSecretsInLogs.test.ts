import { afterEach, describe, expect, it } from 'vitest';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { ADMIN, adminToken, authApp, bearer, FAN_PASSWORD, post, signupBody } from './helpers.js';
import { sharedAuthDatabase } from './helpers.js';
import type { AuthTestApp } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('logging', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();
  let t: AuthTestApp | undefined;
  afterEach(async () => {
    await t?.close();
    t = undefined;
  });

  it('never writes a password, a token or the Authorization header to the log', async () => {
    const lines: string[] = [];
    t = await authApp(db(), { logger: { level: 'trace', stream: { write: (line: string) => { lines.push(line); } } } });

    const signup = await post(t.app, '/api/auth/signup', signupBody(1));
    const fanToken = (signup.json() as { token: string }).token;
    const login = await post(t.app, '/api/auth/login', { email: 'fan1@example.com', password: FAN_PASSWORD });
    const loginToken = (login.json() as { token: string }).token;
    await post(t.app, '/api/auth/login', { email: 'fan1@example.com', password: 'a wrong password' });
    await t.app.inject({ method: 'GET', url: '/api/auth/me', headers: bearer(fanToken) });
    const admin = await adminToken(t);
    await post(t.app, '/api/matches/demo/simulate', undefined, bearer(admin));
    await post(t.app, '/api/matches/demo/simulate', undefined, bearer(fanToken));

    const log = lines.join('\n');
    expect(lines.length).toBeGreaterThan(10); // the capture works: every request was logged
    for (const secret of [FAN_PASSWORD, 'a wrong password', ADMIN.password, fanToken, loginToken, admin]) {
      expect(log).not.toContain(secret);
    }
    expect(log.toLowerCase()).not.toContain('authorization');
    expect(log).not.toContain('$argon2');
  });
});

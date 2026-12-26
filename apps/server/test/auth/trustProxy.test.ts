import { afterEach, describe, expect, it } from 'vitest';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { authApp } from './helpers.js';
import { sharedAuthDatabase } from './helpers.js';
import type { AuthTestApp } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

// The signup limit is set to 2 so each bucket is visible: two 400s, then a 429. The bodies
// are empty, so nothing is hashed. The proxy's own address is 10.0.0.1.
const PROXY = '10.0.0.1';

describeDb('client IP behind a proxy (TRUST_PROXY)', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();
  let t: AuthTestApp | undefined;
  afterEach(async () => {
    await t?.close();
    t = undefined;
  });

  const signupFrom = (forwardedFor: string | undefined) =>
    t!.app.inject({
      method: 'POST', url: '/api/auth/signup', remoteAddress: PROXY, payload: {},
      headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
    });
  const three = async (ip: string | undefined) => [(await signupFrom(ip)).statusCode, (await signupFrom(ip)).statusCode, (await signupFrom(ip)).statusCode];

  it('with TRUST_PROXY=1, gives each forwarded client its own bucket', async () => {
    t = await authApp(db(), { trustProxy: 1, limits: { signupPerIpPerMinute: 2 } });
    expect(await three('203.0.113.5')).toEqual([400, 400, 429]);
    expect((await signupFrom('203.0.113.6')).statusCode).toBe(400);
  });

  it('with TRUST_PROXY=1, uses the address the proxy saw, not one the client wrote in front of it', async () => {
    t = await authApp(db(), { trustProxy: 1, limits: { signupPerIpPerMinute: 2 } });
    expect(await three('203.0.113.5')).toEqual([400, 400, 429]);
    // a client faking X-Forwarded-For: the proxy appends the real address, which is the one used
    expect((await signupFrom('198.51.100.99, 203.0.113.5')).statusCode).toBe(429);
  });

  it('with TRUST_PROXY=false, ignores X-Forwarded-For, so faking it gives no new bucket', async () => {
    t = await authApp(db(), { trustProxy: false, limits: { signupPerIpPerMinute: 2 } });
    expect((await signupFrom('203.0.113.5')).statusCode).toBe(400);
    expect((await signupFrom('203.0.113.6')).statusCode).toBe(400);
    expect((await signupFrom('203.0.113.7')).statusCode).toBe(429);
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { DbSink } from '../../src/services/dbSink.js';
import { Simulator } from '../../src/sim/index.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { adminToken, authApp, bearer, post, signupFan } from './helpers.js';
import { sharedAuthDatabase } from './helpers.js';
import type { AuthTestApp } from './helpers.js';
import { AUTH_TEST_TIMEOUT_MS } from './secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('POST /api/matches/:id/simulate', { timeout: AUTH_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();
  let t: AuthTestApp | undefined;
  afterEach(async () => {
    await t?.close();
    t = undefined;
  });

  /** An app whose demo match has a simulator that is never started, so only the route plays balls. */
  async function setup(opts: { devControls?: boolean; simulator?: boolean; simulatePerUserPerMinute?: number } = {}) {
    let simulator: Simulator | null = null;
    t = await authApp(db(), {
      simulatorFor: (id) => (id === 'demo' ? simulator : null),
      ...(opts.simulatePerUserPerMinute ? { limits: { simulatePerUserPerMinute: opts.simulatePerUserPerMinute } } : {}),
    });
    if (opts.simulator ?? true) {
      simulator = new Simulator({ sink: new DbSink(t.db.pool), intervalMs: 2500, devControls: opts.devControls ?? false, randomSeed: () => 4242 });
    }
    return t;
  }
  const balls = async () => (await t!.db.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM balls')).rows[0]?.n;
  const simulate = (headers: Record<string, string>, body?: unknown, id = 'demo') => post(t!.app, `/api/matches/${id}/simulate`, body, headers);

  it('gives 401 without a token, and with a bad one', async () => {
    await setup();
    const cases: Record<string, string>[] = [{}, { authorization: 'Bearer nope.nope.nope' }];
    for (const headers of cases) {
      const res = await simulate(headers);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
    }
    expect(await balls()).toBe(0);
  });

  it('gives 403 to a fan, also for an unknown match, and plays nothing', async () => {
    const { app } = await setup();
    const { token } = await signupFan(app);
    expect((await simulate(bearer(token))).statusCode).toBe(403);
    const unknown = await simulate(bearer(token), undefined, 'no-such-match');
    expect(unknown.statusCode).toBe(403);
    expect(unknown.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(await balls()).toBe(0);
  });

  it('gives 404 to the admin for an unknown match', async () => {
    const admin = await adminToken(await setup());
    const res = await simulate(bearer(admin), { action: 'tick' }, 'no-such-match');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'MATCH_NOT_FOUND' } });
  });

  it('ticks by default: no body, an empty JSON body and {} each play exactly one ball', async () => {
    const admin = await adminToken(await setup());
    const noBody = await simulate(bearer(admin));
    expect(noBody.statusCode).toBe(200);
    expect(noBody.json()).toEqual({ action: 'tick', ok: true });
    expect(await balls()).toBe(1);

    const emptyJson = await t!.app.inject({ method: 'POST', url: '/api/matches/demo/simulate', headers: { ...bearer(admin), 'content-type': 'application/json' }, payload: '' });
    expect(emptyJson.statusCode).toBe(200);
    expect((await simulate(bearer(admin), {})).statusCode).toBe(200);
    expect((await simulate(bearer(admin), { action: 'tick' })).json()).toEqual({ action: 'tick', ok: true });
    expect(await balls()).toBe(4);
  });

  it('gives 409 for pause, resume and reset when SIM_DEV_CONTROLS is off', async () => {
    const admin = await adminToken(await setup({ devControls: false }));
    for (const action of ['pause', 'resume', 'reset']) {
      const res = await simulate(bearer(admin), { action });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: { code: 'DEV_CONTROLS_DISABLED', message: `${action} is disabled in this deployment` } });
    }
    expect(await balls()).toBe(0);
  });

  it('allows pause, resume and reset when SIM_DEV_CONTROLS is on', async () => {
    const admin = await adminToken(await setup({ devControls: true }));
    await simulate(bearer(admin));
    for (const action of ['pause', 'resume', 'reset']) {
      const res = await simulate(bearer(admin), { action });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ action, ok: true });
    }
    // reset plays the first ball of the next cycle
    const { rows } = await t!.db.pool.query<{ cycle: number }>('SELECT cycle FROM balls ORDER BY seq');
    expect(rows.map((r) => r.cycle)).toEqual([1, 2]);
  });

  it('gives 400 for an unknown action or a body that is not an object', async () => {
    const admin = await adminToken(await setup());
    for (const body of [{ action: 'explode' }, { action: 1 }, [1, 2]]) {
      const res = await simulate(bearer(admin), body);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: { code: 'INVALID_ACTION' } });
    }
    expect(await balls()).toBe(0);
  });

  it('gives 409 when the match has no running simulator (SIM_ENABLED=false)', async () => {
    const admin = await adminToken(await setup({ simulator: false }));
    const res = await simulate(bearer(admin));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'SIMULATOR_OFF' } });
  });

  it('limits each admin to simulatePerUserPerMinute', async () => {
    const admin = await adminToken(await setup({ simulatePerUserPerMinute: 3 }));
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await simulate(bearer(admin))).statusCode);
    expect(codes).toEqual([200, 200, 200, 429]);
    expect(await balls()).toBe(3);
  });
});

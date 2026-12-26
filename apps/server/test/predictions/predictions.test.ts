import { pointsFor } from '@krikbuzz/shared';
import { describe, expect, it } from 'vitest';
import { lockOver, markLocked } from '../../src/db/queries/overs.js';
import { DbSink } from '../../src/services/dbSink.js';
import { scoreOverPredictions } from '../../src/services/predictions.js';
import { firstOverWindowStart, generateScript, Simulator } from '../../src/sim/index.js';
import type { Script } from '../../src/sim/index.js';
import { CPU_HEAVY_TEST_TIMEOUT_MS } from '../timeouts.js';
import { authApp, bearer, post, sharedAuthDatabase, signupFan } from '../auth/helpers.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);
const URL = '/api/matches/demo/predictions';

/** A seed whose innings 1 ends mid-over, so its last over is void. */
function seedWithInnings1CutShort(): number {
  for (let seed = 1; seed < 5000; seed++) {
    const s = generateScript(seed);
    const last = s.entries.filter((e) => e.innings === 1).at(-1);
    if (last && last.state.current.ballInOver !== 0 && last.over >= 2) return seed;
  }
  throw new Error('no seed found');
}

describeDb('predictions', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();

  /** An app plus a simulator that plays one scripted ball per call, scoring overs as it goes. */
  async function setup(seed = 4242) {
    const t = await authApp(db());
    const sink = new DbSink(db().pool, { hooks: { scoreOverPredictions }, onListenerError: () => undefined });
    const seeds = [seed, seed + 1, seed + 2];
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => seeds.shift() ?? 1 });
    const script: Script = generateScript(seed);
    let played = 0;
    /** plays until the script entry `index` is stored */
    const playTo = async (index: number) => {
      while (played <= index) {
        await sim.tick();
        played++;
      }
    };
    const firstOf = (innings: 1 | 2, over: number) => script.entries.find((e) => e.innings === innings && e.over === over)!;
    const lastOf = (innings: 1 | 2, over: number) => script.entries.filter((e) => e.innings === innings && e.over === over).at(-1)!;
    const pick = (token: string, body: unknown) => post(t.app, URL, body, bearer(token));
    return { ...t, sim, script, playTo, firstOf, lastOf, pick };
  }

  it('accepts a pick for the next over: 201 with the stored prediction', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    await s.playTo(s.firstOf(1, 2).index); // over 2 in progress
    const res = await s.pick(fan.token, { innings: 1, over: 3, bucket: '6-10' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ prediction: { id: expect.any(Number), cycle: 1, innings: 1, over: 3, bucket: '6-10', status: 'pending' } });
    const open = await s.app.inject({ method: 'GET', url: `${URL}/open` });
    expect(open.json()).toEqual({ open: [{ cycle: 1, innings: 1, over: 3 }] });
    await s.close();
  });

  it('refuses the over in progress, an over further ahead, and any pick before the first ball: 409', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    const none = await s.pick(fan.token, { innings: 1, over: 0, bucket: '0-5' });
    expect(none.statusCode).toBe(409);
    expect(none.json().error).toEqual({ code: 'PREDICTION_CLOSED', message: 'no over is open for predictions right now' });
    await s.playTo(s.firstOf(1, 2).index);
    for (const over of [2, 4, 1]) {
      const res = await s.pick(fan.token, { innings: 1, over, bucket: '0-5' });
      expect(res.statusCode, `over ${over}`).toBe(409);
      expect(res.json().error.message).toContain('innings 1 over 3');
    }
    await s.close();
  });

  it('one pick per fan per over: a second one is 409 and the first is kept', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    await s.playTo(s.firstOf(1, 2).index);
    expect((await s.pick(fan.token, { innings: 1, over: 3, bucket: '6-10' })).statusCode).toBe(201);
    const again = await s.pick(fan.token, { innings: 1, over: 3, bucket: '11+' });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('ALREADY_PREDICTED');
    const { rows } = await db().pool.query('SELECT bucket FROM predictions');
    expect(rows).toEqual([{ bucket: '6-10' }]);
    await s.close();
  });

  it('validates before anything else: 401 without a token, 400 for a bad bucket or body, 404 for an unknown match', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    expect((await post(s.app, URL, { innings: 1, over: 3, bucket: '0-5' })).statusCode).toBe(401);
    const bad = await s.pick(fan.token, { innings: 1, over: 3, bucket: '5-10' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('INVALID_BUCKET');
    for (const body of [{ innings: 3, over: 3, bucket: '0-5' }, { innings: 1, over: -1, bucket: '0-5' }, { innings: 1, bucket: '0-5' }, { innings: 1, over: 2.5, bucket: '0-5' }]) {
      expect((await s.pick(fan.token, body)).json().error.code).toBe('INVALID_PREDICTION');
    }
    expect((await post(s.app, '/api/matches/nope/predictions', { innings: 1, over: 3, bucket: '0-5' }, bearer(fan.token))).statusCode).toBe(404);
    await s.close();
  });

  it('locks when the over starts: a pick after its first ball is 409', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    await s.playTo(s.firstOf(1, 3).index); // the first ball of over 3 is stored
    const res = await s.pick(fan.token, { innings: 1, over: 3, bucket: '0-5' });
    expect(res.statusCode).toBe(409);
    await s.close();
  });

  it('a pick racing the first ball waits for its lock and is refused once that ball commits', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    await s.playTo(s.firstOf(1, 2).index);
    // play the part of the ball transaction for over 3's first ball: lock the row, mark it locked, do not commit yet
    const client = await db().pool.connect();
    await client.query('BEGIN');
    await lockOver(client, { matchId: 'demo', cycle: 1, innings: 1, over: 3 });
    await markLocked(client, { matchId: 'demo', cycle: 1, innings: 1, over: 3 });
    let settled = false;
    const pending = s.pick(fan.token, { innings: 1, over: 3, bucket: '0-5' }).then((r) => { settled = true; return r; });
    await new Promise((r) => setTimeout(r, 300));
    expect(settled).toBe(false); // queued on the overs row lock
    await client.query('COMMIT');
    client.release();
    const res = await pending;
    expect(res.statusCode).toBe(409);
    expect((await db().pool.query('SELECT count(*)::int AS n FROM predictions')).rows[0].n).toBe(0);
    await s.close();
  });

  it('simultaneous picks from one fan save only one: 10 at once give one 201, nine 409s and one row', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    await s.playTo(s.firstOf(1, 2).index);
    const buckets = ['0-5', '6-10', '11+'] as const;
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => s.pick(fan.token, { innings: 1, over: 3, bucket: buckets[i % 3] })));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, ...Array<number>(9).fill(409)]);
    const won = results.find((r) => r.statusCode === 201)!.json().prediction.bucket;
    const { rows } = await db().pool.query('SELECT user_id, bucket FROM predictions');
    expect(rows).toEqual([{ user_id: fan.user.id, bucket: won }]);
    await s.close();
  });

  it('many fans\' picks are all scored correctly: 30 fans, each checked against pointsFor', async () => {
    const s = await setup();
    const fans = await Promise.all(Array.from({ length: 30 }, (_, i) => signupFan(s.app, `m${i}`)));
    await s.playTo(s.firstOf(1, 2).index);
    const buckets = ['0-5', '6-10', '11+'] as const;
    const chosen = fans.map((_, i) => buckets[(i * 7) % 3]!);
    const res = await Promise.all(fans.map((f, i) => s.pick(f.token, { innings: 1, over: 3, bucket: chosen[i] })));
    expect(res.every((r) => r.statusCode === 201)).toBe(true);
    await s.playTo(s.lastOf(1, 3).index);
    // the over's runs, worked out from the script, not from the app's scoring
    const over = s.script.entries.filter((e) => e.innings === 1 && e.over === 3);
    const runs = over.at(-1)!.state.current.runs - s.script.entries[over[0]!.index - 1]!.state.current.runs;
    for (const [i, f] of fans.entries()) {
      const mine = (await s.app.inject({ method: 'GET', url: URL, headers: bearer(f.token) })).json();
      expect(mine.predictions[0], `fan ${i}`).toMatchObject({ status: 'scored', overRuns: runs, points: pointsFor(chosen[i]!, runs) });
      expect(mine.totalPoints).toBe(pointsFor(chosen[i]!, runs));
    }
    const { rows } = await db().pool.query<{ n: number; total: number }>('SELECT count(*)::int AS n, sum(points)::int AS total FROM prediction_scores');
    expect(rows[0]).toEqual({ n: 30, total: chosen.reduce((sum, b) => sum + pointsFor(b, runs), 0) });
    await s.close();
  });

  it('many concurrent picks while the over starts: every 201 is stored, every 409 is not, no 500', async () => {
    const s = await setup();
    const fans = await Promise.all(Array.from({ length: 12 }, (_, i) => signupFan(s.app, i + 1)));
    await s.playTo(s.lastOf(1, 2).index); // over 3 is next
    const picks = fans.map((f) => s.pick(f.token, { innings: 1, over: 3, bucket: '0-5' }));
    const ball = s.playTo(s.firstOf(1, 3).index);
    const results = await Promise.all(picks);
    await ball;
    const codes = results.map((r) => r.statusCode);
    expect(codes.every((c) => c === 201 || c === 409)).toBe(true);
    const stored = (await db().pool.query('SELECT count(*)::int AS n FROM predictions')).rows[0].n;
    expect(stored).toBe(codes.filter((c) => c === 201).length);
    // and nothing can be added now
    expect((await s.pick(fans[0]!.token, { innings: 1, over: 3, bucket: '6-10' })).statusCode).toBe(409);
    await s.close();
  });

  it('scores the over once it completes: 10 exact, 3 for a neighbour, 0 otherwise, with a ranked leaderboard', async () => {
    const s = await setup();
    const [a, b, c] = [await signupFan(s.app, 'a'), await signupFan(s.app, 'b'), await signupFan(s.app, 'c')];
    await s.playTo(s.firstOf(1, 2).index);
    const runs = s.script.entries.filter((e) => e.innings === 1 && e.over === 3).reduce((sum, e) => sum + e.state.current.runs - (s.script.entries[e.index - 1]?.state.current.runs ?? 0), 0);
    const buckets = ['0-5', '6-10', '11+'] as const;
    const exact = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
    const picks = [buckets[exact], buckets[exact === 1 ? 0 : 1], buckets[exact === 0 ? 2 : 0]];
    for (const [fan, bucket] of [[a, picks[0]], [b, picks[1]], [c, picks[2]]] as const) {
      expect((await s.pick(fan.token, { innings: 1, over: 3, bucket })).statusCode).toBe(201);
    }
    await s.playTo(s.lastOf(1, 3).index);
    const expected = [10, 3, exact === 1 ? 3 : 0];
    const board = (await s.app.inject({ method: 'GET', url: '/api/matches/demo/leaderboard' })).json().leaderboard;
    expect(board.map((r: { name: string; points: number }) => [r.name, r.points])).toEqual(
      [['Fan a', expected[0]], ['Fan b', expected[1]], ['Fan c', expected[2]]].sort((x, y) => (y[1] as number) - (x[1] as number)),
    );
    expect(board[0].rank).toBe(1);
    const mine = (await s.app.inject({ method: 'GET', url: URL, headers: bearer(a.token) })).json();
    expect(mine).toMatchObject({ totalPoints: 10, predictions: [{ innings: 1, over: 3, status: 'scored', overRuns: runs, points: 10 }] });
    await s.close();
  });

  it('never awards points twice: scoring the same over again adds nothing', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    await s.playTo(s.firstOf(1, 2).index);
    await s.pick(fan.token, { innings: 1, over: 3, bucket: '0-5' });
    await s.playTo(s.lastOf(1, 3).index);
    const before = (await db().pool.query('SELECT points FROM user_points')).rows;
    const client = await db().pool.connect();
    await scoreOverPredictions(client, { matchId: 'demo', cycle: 1, innings: 1, over: 3 });
    client.release();
    expect((await db().pool.query('SELECT points FROM user_points')).rows).toEqual(before);
    expect((await db().pool.query('SELECT count(*)::int AS n FROM prediction_scores')).rows[0].n).toBe(1);
    await s.close();
  });

  it('ties share a rank', async () => {
    const s = await setup();
    const fans = [await signupFan(s.app, 'x'), await signupFan(s.app, 'y'), await signupFan(s.app, 'z')];
    await db().pool.query(`INSERT INTO user_points (match_id, user_id, points) VALUES ('demo', $1, 13), ('demo', $2, 13), ('demo', $3, 3)`, fans.map((f) => f.user.id));
    const board = (await s.app.inject({ method: 'GET', url: '/api/matches/demo/leaderboard' })).json().leaderboard;
    expect(board.map((r: { rank: number; points: number }) => [r.rank, r.points])).toEqual([[1, 13], [1, 13], [3, 3]]);
    await s.close();
  });

  it('an over cut short by the innings ending is void: the pick gets no points', async () => {
    const seed = seedWithInnings1CutShort();
    const s = await setup(seed);
    const fan = await signupFan(s.app, 1);
    const lastOver = s.script.entries.filter((e) => e.innings === 1).at(-1)!.over;
    await s.playTo(s.firstOf(1, lastOver - 1).index);
    expect((await s.pick(fan.token, { innings: 1, over: lastOver, bucket: '0-5' })).statusCode).toBe(201);
    await s.playTo(s.script.entries.filter((e) => e.innings === 1).at(-1)!.index);
    const mine = (await s.app.inject({ method: 'GET', url: URL, headers: bearer(fan.token) })).json();
    expect(mine).toMatchObject({ totalPoints: 0, predictions: [{ over: lastOver, status: 'void', points: null }] });
    await s.close();
  });

  it('the first over of innings 2 can be picked from the second-to-last over of innings 1, and is scored', async () => {
    const s = await setup();
    const fan = await signupFan(s.app, 1);
    await s.playTo(firstOverWindowStart(s.script, 1));
    expect((await s.pick(fan.token, { innings: 2, over: 0, bucket: '0-5' })).statusCode).toBe(201);
    await s.playTo(s.lastOf(2, 0).index);
    const mine = (await s.app.inject({ method: 'GET', url: URL, headers: bearer(fan.token) })).json();
    expect(mine.predictions[0]).toMatchObject({ innings: 2, over: 0, status: 'scored' });
    expect([0, 3, 10]).toContain(mine.predictions[0].points);
    await s.close();
  });
});

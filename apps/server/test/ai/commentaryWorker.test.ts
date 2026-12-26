import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommentaryWorker } from '../../src/ai/commentaryWorker.js';
import type { CommentaryLine } from '../../src/ai/commentaryWorker.js';
import { getBallsSince } from '../../src/services/matches.js';
import { DbSink } from '../../src/services/dbSink.js';
import { Simulator } from '../../src/sim/index.js';
import { freshDatabase, TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from '../timeouts.js';
import { fakeProvider, stalledProvider, testAi } from './fakes.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('commentary worker', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let db: TestDatabase;
  beforeEach(async () => { db = await freshDatabase(); });
  afterEach(async () => db?.drop());

  /** A sink + simulator whose balls go to the worker exactly as in startServer. */
  function setup(providers: Parameters<typeof testAi>[0], timeoutMs = 2000) {
    const { ai } = testAi(providers);
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const lines: CommentaryLine[] = [];
    const worker = new CommentaryWorker({ pool: db.pool, ai, matchId: 'demo', onLine: (l) => lines.push(l), timeoutMs });
    const sent: number[] = [];
    sink.onBall((ball) => { sent.push(ball.seq); }); // stands in for the hub
    sink.onBall((ball) => worker.onBall(ball));
    const seeds = [11, 12, 13];
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => seeds.shift() ?? 1 });
    return { worker, sim, lines, sent };
  }

  const stored = async () => (await db.pool.query<{ seq: number; source: string; text: string }>('SELECT seq, source, text FROM commentary ORDER BY seq')).rows;

  it('stores a checked AI line as ai and sends it to the page', async () => {
    const s = setup([fakeProvider((user) => JSON.stringify({ line: `${JSON.parse(user).bowler.split(' ').at(-1)} runs in.` }))]);
    await s.sim.tick();
    await s.worker.idle();
    const rows = await stored();
    expect(rows).toEqual([{ seq: 1, source: 'ai', text: expect.stringMatching(/runs in\.$/) }]);
    expect(s.lines).toEqual([{ seq: 1, source: 'ai', text: rows[0]!.text }]);
  });

  it('with no one connected, no model call is made and the template line is still stored', async () => {
    const model = fakeProvider(() => JSON.stringify({ line: 'x x x' }));
    const { ai } = testAi([model]);
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const worker = new CommentaryWorker({ pool: db.pool, ai, matchId: 'demo', onLine: () => undefined, hasAudience: () => false });
    sink.onBall((ball) => worker.onBall(ball));
    const seeds = [41, 42];
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => seeds.shift() ?? 1 });
    await sim.tick();
    await sim.tick();
    await worker.idle();
    expect(model.calls).toBe(0);
    expect((await stored()).map((r) => r.source)).toEqual(['template', 'template']);
  });

  it('uses the template when the AI line fails the checks (an invented player)', async () => {
    const s = setup([fakeProvider(() => JSON.stringify({ line: 'Zubin Kapoor and Pranav Dutta celebrate.' }))]);
    await s.sim.tick();
    await s.worker.idle();
    expect((await stored())[0]?.source).toBe('template');
  });

  it('30 s LLM stall: balls are stored and sent on time, and every line falls back to a labelled template', async () => {
    const stalled = stalledProvider();
    const s = setup([stalled], 2000);
    const tickTimes: number[] = [];
    for (let i = 0; i < 4; i++) {
      const t0 = Date.now();
      await s.sim.tick();
      tickTimes.push(Date.now() - t0);
    }
    // the ball path never waited for the model: each ball was stored and handed to the hub at once
    expect(s.sent).toEqual([1, 2, 3, 4]);
    expect(Math.max(...tickTimes)).toBeLessThan(1000);
    await s.worker.idle();
    const rows = await stored();
    expect(rows.map((r) => r.seq)).toEqual([1, 2, 3, 4]);
    expect(rows.every((r) => r.source === 'template')).toBe(true);
  });

  it('when lines fall behind, waiting balls get the template at once instead of queueing behind a stall', async () => {
    const stalled = stalledProvider();
    const { ai } = testAi([stalled]);
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const worker = new CommentaryWorker({ pool: db.pool, ai, matchId: 'demo', onLine: () => undefined, timeoutMs: 300, maxBacklog: 1 });
    sink.onBall((ball) => worker.onBall(ball));
    const seeds = [31, 32];
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => seeds.shift() ?? 1 });
    for (let i = 0; i < 4; i++) await sim.tick();
    await worker.idle();
    expect((await stored()).every((r) => r.source === 'template')).toBe(true);
    expect(stalled.calls).toBeLessThan(4);
  });

  it('keeps one final line per ball: a second line for the same seq is discarded', async () => {
    const s = setup([]);
    await s.sim.tick();
    await s.worker.idle();
    const before = await stored();
    const { rows } = await db.pool.query('SELECT * FROM balls WHERE seq = 1');
    const { serializeBall } = await import('../../src/api/serializeBall.js');
    s.worker.onBall(serializeBall(rows[0]));
    await s.worker.idle();
    expect(await stored()).toEqual(before);
    expect(s.lines).toHaveLength(1);
  });

  it('GET /balls carries each stored line with its ball', async () => {
    const s = setup([]);
    await s.sim.tick();
    await s.sim.tick();
    await s.worker.idle();
    const page = await getBallsSince(db.pool, 'demo', 0);
    expect(page?.balls.map((b) => b.commentary?.source)).toEqual(['template', 'template']);
  });

  it('backfills balls stored without a line (after a restart) with template lines', async () => {
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const seeds = [21, 22];
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => seeds.shift() ?? 1 });
    for (let i = 0; i < 3; i++) await sim.tick(); // no worker listening: no lines
    const { ai } = testAi([fakeProvider(() => JSON.stringify({ line: 'x x x' }))]);
    const worker = new CommentaryWorker({ pool: db.pool, ai, matchId: 'demo', onLine: () => undefined });
    expect(await worker.backfill()).toBe(3);
    expect((await stored()).map((r) => [r.seq, r.source])).toEqual([[1, 'template'], [2, 'template'], [3, 'template']]);
  });
});

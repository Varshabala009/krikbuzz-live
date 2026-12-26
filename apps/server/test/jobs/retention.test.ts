import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteBatch } from '../../src/db/queries/retention.js';
import type { CycleInfo } from '../../src/db/queries/retention.js';
import { cyclesToDelete, RetentionJob, runRetention } from '../../src/jobs/retention.js';
import { DbSink } from '../../src/services/dbSink.js';
import { Simulator } from '../../src/sim/index.js';
import { freshDatabase, TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { CPU_HEAVY_TEST_TIMEOUT_MS } from '../timeouts.js';

const NOW = new Date('2026-12-26T12:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
const cyc = (cycle: number, minutesAgo: number | null, hasLiveOver = false): CycleInfo => ({ cycle, lastActivity: minutesAgo === null ? null : ago(minutesAgo), hasLiveOver });

describe('which cycles retention deletes', () => {
  it('keeps cycles that ended in the last 60 minutes, deletes older ones beyond the last 3', () => {
    const cycles = [cyc(1, 200), cyc(2, 150), cyc(3, 90), cyc(4, 50), cyc(5, 30), cyc(6, 10), cyc(7, 0)];
    expect(cyclesToDelete(cycles, 7, NOW)).toEqual([1, 2, 3]);
  });

  it('always keeps the last 3, however old', () => {
    expect(cyclesToDelete([cyc(1, 900), cyc(2, 800), cyc(3, 700), cyc(4, 600)], 4, NOW)).toEqual([1]);
    expect(cyclesToDelete([cyc(1, 900), cyc(2, 800), cyc(3, 700)], 3, NOW)).toEqual([]);
  });

  it('never the current cycle or one ahead of it, even with no rules left to keep anything', () => {
    const rules = { keepMinutes: 0, keepCycles: 0, batchSize: 10 };
    expect(cyclesToDelete([cyc(1, 900), cyc(2, 800), cyc(3, null)], 2, NOW, rules)).toEqual([1]);
  });

  it("the next cycle's first over, opened early, does not count as one of the 3", () => {
    expect(cyclesToDelete([cyc(1, 900), cyc(2, 800), cyc(3, 700), cyc(4, 600), cyc(5, null)], 4, NOW)).toEqual([1]);
  });

  it('never a cycle with an over still open or locked', () => {
    expect(cyclesToDelete([cyc(1, 900, true), cyc(2, 800), cyc(3, 700), cyc(4, 600), cyc(5, 500)], 5, NOW)).toEqual([2]);
  });

  it('nothing before anything has run', () => {
    expect(cyclesToDelete([], null, NOW)).toEqual([]);
  });
});

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('retention on the database', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  let db: TestDatabase;
  let sim: Simulator;
  beforeEach(async () => {
    db = await freshDatabase();
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    let seed = 100;
    sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => seed++ });
  });
  afterEach(async () => db?.drop());

  const q = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.pool.query<T>(sql, params)).rows;
  const count = async (table: string, cycle: number) => {
    const sql = table === 'commentary'
      ? 'SELECT count(*)::int AS n FROM commentary c JOIN balls b USING (match_id, seq) WHERE b.cycle = $1'
      : table === 'prediction_scores'
        ? 'SELECT count(*)::int AS n FROM prediction_scores s JOIN predictions p ON p.id = s.prediction_id WHERE p.cycle = $1'
        : `SELECT count(*)::int AS n FROM ${table} WHERE cycle = $1`;
    return (await q<{ n: number }>(sql, [cycle]))[0]!.n;
  };

  /** cycles 1..n, 3 balls each, with a commentary line, a chat message and a scored pick in every cycle */
  async function build(n: number) {
    const [user] = await q<{ id: number }>("INSERT INTO users (email, name, password_hash) VALUES ('r@example.com', 'Ravi', 'x') RETURNING id");
    for (let c = 1; c <= n; c++) {
      if (c === 1) await sim.tick(); else await sim.reset();
      await sim.tick();
      await sim.tick();
      await q("INSERT INTO commentary (match_id, seq, text, source) SELECT match_id, seq, 'line', 'template' FROM balls WHERE cycle = $1", [c]);
      await q("INSERT INTO chat (match_id, user_id, cycle, text) VALUES ('demo', $1, $2, 'hi')", [user!.id, c]);
      // a pick on an over of this cycle that is already closed, with its score
      await q("UPDATE overs SET status = 'void' WHERE cycle = $1 AND status IN ('open', 'locked') AND $1 < $2", [c, n]);
      const [p] = await q<{ id: number }>("INSERT INTO predictions (user_id, match_id, cycle, innings, over, bucket) VALUES ($1, 'demo', $2, 1, 0, '0-5') RETURNING id", [user!.id, c]);
      await q('INSERT INTO prediction_scores (prediction_id, points) VALUES ($1, 3)', [p!.id]);
    }
    await q("INSERT INTO user_points (match_id, user_id, points) VALUES ('demo', $1, 42)", [user!.id]);
    return user!.id;
  }
  const backdate = (cycles: number[], minutes: number) => Promise.all([
    q(`UPDATE balls SET created_at = now() - make_interval(mins => $2) WHERE cycle = ANY($1)`, [cycles, minutes]),
    q(`UPDATE chat SET created_at = now() - make_interval(mins => $2) WHERE cycle = ANY($1)`, [cycles, minutes]),
  ]);

  it('deletes old cycles from every table, keeps the rest, and never touches users or user_points', async () => {
    const userId = await build(6);
    await backdate([1, 2, 3, 4], 120);
    const keptBefore = await Promise.all([4, 5, 6].map((c) => count('balls', c)));

    const [report] = await runRetention(db.pool);
    expect(report?.cycles).toEqual([1, 2, 3]); // 4 is old but one of the last 3
    for (const c of [1, 2, 3]) for (const t of ['balls', 'overs', 'predictions', 'prediction_scores', 'chat', 'commentary']) expect(await count(t, c), `${t} cycle ${c}`).toBe(0);
    expect(await Promise.all([4, 5, 6].map((c) => count('balls', c)))).toEqual(keptBefore);
    for (const t of ['predictions', 'chat', 'commentary']) expect(await count(t, 4)).toBe(t === 'commentary' ? keptBefore[0] : 1);
    expect(await q('SELECT id, name FROM users')).toEqual([{ id: userId, name: 'Ravi' }]);
    expect(await q('SELECT points FROM user_points')).toEqual([{ points: 42 }]);
  });

  it('seq is never reused: the next ball continues after the highest seq ever stored', async () => {
    await build(5);
    const [{ max }] = await q<{ max: number }>('SELECT max(seq) AS max FROM balls') as [{ max: number }];
    await backdate([1, 2, 3, 4], 120);
    // the harshest rules: keep nothing that is allowed to go
    await runRetention(db.pool, new Date(), { keepMinutes: 0, keepCycles: 0, batchSize: 1000 });
    expect((await q<{ cycle: number }>('SELECT DISTINCT cycle FROM balls')).map((r) => r.cycle)).toEqual([5]);
    const played = await sim.tick();
    const [{ seq }] = await q<{ seq: number }>('SELECT max(seq) AS seq FROM balls') as [{ seq: number }];
    expect(seq).toBe(max + 1);
    expect(played.cycle).toBe(5);
  });

  it('cycles that ended in the last 60 minutes are kept, however many there are', async () => {
    await build(6);
    expect((await runRetention(db.pool))[0]?.cycles).toEqual([]);
    expect(await count('balls', 1)).toBe(3);
  });

  it('works in small batches: a batch size of 1 gives the same result', async () => {
    await build(5);
    await backdate([1, 2], 120);
    const [report] = await runRetention(db.pool, new Date(), { keepMinutes: 60, keepCycles: 3, batchSize: 1 });
    expect(report?.cycles).toEqual([1, 2]);
    expect(report?.deleted.balls).toBe(6);
    expect(await count('balls', 1) + await count('balls', 2)).toBe(0);
  });

  it('a cycle with an over still open or locked is kept', async () => {
    await build(5);
    await backdate([1, 2], 120);
    await q("UPDATE overs SET status = 'open', runs = 0, legal_balls = 0 WHERE cycle = 1 AND innings = 1 AND over = 5");
    await q("INSERT INTO overs (match_id, cycle, innings, over) VALUES ('demo', 1, 2, 19) ON CONFLICT DO NOTHING");
    expect((await runRetention(db.pool))[0]?.cycles).toEqual([2]);
    expect(await count('balls', 1)).toBe(3);
  });

  it('the delete statements refuse the current cycle themselves', async () => {
    await build(3);
    for (const t of ['commentary', 'chat', 'balls', 'overs', 'predictions'] as const) expect(await deleteBatch(db.pool, t, 'demo', 3, 1000)).toBe(0);
    expect(await count('balls', 3)).toBe(3);
  });

  it('the job runs a pass at start, and stop() waits for it', async () => {
    await build(5);
    await backdate([1], 120);
    const job = new RetentionJob({ pool: db.pool, intervalMs: 60_000 });
    job.start();
    await job.stop();
    expect(await count('balls', 1)).toBe(0);
  });
});

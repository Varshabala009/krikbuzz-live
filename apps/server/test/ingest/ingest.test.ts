import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type pg from 'pg';
import type { BallDto } from '../../src/api/serializeBall.js';
import { DbSink } from '../../src/services/dbSink.js';
import { IngestError } from '../../src/services/ingest.js';
import { generateScript, Simulator } from '../../src/sim/index.js';
import type { Script } from '../../src/sim/index.js';
import { freshDatabase, TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { CPU_HEAVY_TEST_TIMEOUT_MS } from '../timeouts.js';

// Needs PostgreSQL: skipped (and reported as skipped) without TEST_DATABASE_URL.
const describeDb = describe.skipIf(!TEST_DATABASE_URL);

/** Hands out the given seeds in order, so every cycle's script is known in advance. */
function seeds(...list: number[]): () => number {
  let i = 0;
  return () => {
    const s = list[i];
    i += 1;
    if (s === undefined) throw new Error('test ran out of seeds');
    return s;
  };
}

function simulator(sink: DbSink, randomSeed: () => number): Simulator {
  return new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed });
}

async function tickTimes(sim: Simulator, n: number): Promise<void> {
  for (let i = 0; i < n; i++) await sim.tick();
}

interface OverRow { cycle: number; innings: number; over: number; status: string; runs: number; legal_balls: number }

async function overRow(pool: pg.Pool, cycle: number, innings: number, over: number): Promise<OverRow | undefined> {
  const { rows } = await pool.query<OverRow>(
    'SELECT cycle, innings, over, status, runs, legal_balls FROM overs WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4',
    ['demo', cycle, innings, over],
  );
  return rows[0];
}

async function openRow(pool: pg.Pool, cycle: number, innings: number, over: number, status = 'open'): Promise<void> {
  await pool.query('INSERT INTO overs (match_id, cycle, innings, over, status) VALUES ($1, $2, $3, $4, $5)', ['demo', cycle, innings, over, status]);
}

const lastIndexOf = (s: Script, innings: 1 | 2) => s.entries.filter((e) => e.innings === innings).at(-1)?.index ?? -1;

/** A seed whose innings 1 ends mid-over (all out), so that over must become void. */
function seedWithInnings1CutShort(): number {
  for (let seed = 1; seed < 5000; seed++) {
    const s = generateScript(seed);
    const last = s.entries[lastIndexOf(s, 1)];
    if (last && last.state.current.ballInOver !== 0) return seed;
  }
  throw new Error('no seed found');
}

/** A seed whose innings 1 uses all 20 overs, so its last over is scored. */
function seedWithInnings1Full(): number {
  for (let seed = 1; seed < 5000; seed++) {
    const s = generateScript(seed);
    if (s.entries[lastIndexOf(s, 1)]?.state.endReason === 'overs_used') return seed;
  }
  throw new Error('no seed found');
}

describeDb('ball ingest', () => {
  let db: TestDatabase;
  let sink: DbSink;
  beforeEach(async () => {
    db = await freshDatabase();
    sink = new DbSink(db.pool, { onListenerError: () => undefined });
  });
  afterEach(async () => db?.drop());

  it('keeps seq continuous across 300 balls and a cycle change, and every over row agrees with its balls', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, async () => {
    const sim = simulator(sink, seeds(11, 22, 33));
    await tickTimes(sim, 300);
    const cycle1 = generateScript(11).entries;
    const cycle2 = generateScript(22).entries;

    const balls = await db.pool.query<{ seq: number; cycle: number; script_index: number; delivery: unknown }>(
      'SELECT seq, cycle, script_index, delivery FROM balls ORDER BY seq',
    );
    expect(balls.rows.map((b) => b.seq)).toEqual(Array.from({ length: 300 }, (_, i) => i + 1));
    balls.rows.forEach((b, i) => {
      const expected = i < cycle1.length ? { cycle: 1, index: i, entry: cycle1[i] } : { cycle: 2, index: i - cycle1.length, entry: cycle2[i - cycle1.length] };
      expect([b.cycle, b.script_index]).toEqual([expected.cycle, expected.index]);
      expect(b.delivery).toEqual(expected.entry?.delivery);
    });

    const sim_state = await db.pool.query('SELECT cycle, seed, next_seed FROM sim_state');
    expect(sim_state.rows).toEqual([{ cycle: 2, seed: 22, next_seed: 33 }]);

    const overs = await db.pool.query<OverRow & { ball_runs: number; balls: number; legal: number; extras: number }>(`
      SELECT o.cycle, o.innings, o.over, o.status, o.runs, o.legal_balls,
             COALESCE(SUM(b.total_runs), 0)::int AS ball_runs,
             COUNT(b.seq)::int AS balls,
             (COUNT(b.seq) FILTER (WHERE b.legal))::int AS legal,
             (COUNT(b.seq) FILTER (WHERE NOT b.legal))::int AS extras
      FROM overs o
      LEFT JOIN balls b ON (b.match_id, b.cycle, b.innings, b.over) = (o.match_id, o.cycle, o.innings, o.over)
      GROUP BY o.match_id, o.cycle, o.innings, o.over
      ORDER BY o.cycle, o.innings, o.over`);
    const last = balls.rows.at(-1);
    for (const o of overs.rows) {
      const name = `cycle ${o.cycle} innings ${o.innings} over ${o.over}`;
      expect(o.runs, name).toBe(o.ball_runs); // extras included
      expect(o.legal_balls, name).toBe(o.legal);
      if (o.status === 'scored') {
        expect(o.legal_balls, name).toBe(6);
        expect(o.balls, name).toBe(6 + o.extras); // a wide or no-ball never counts toward the six
      }
      if (o.status === 'void') expect(o.legal_balls, name).toBeLessThan(6);
      expect(o.status, name).not.toBe('open');
      if (o.cycle === 1) expect(['scored', 'void'], name).toContain(o.status);
    }
    expect(overs.rows.filter((o) => o.status === 'locked').length).toBeLessThanOrEqual(1);
    expect(last?.cycle).toBe(2);
  });

  it('the first delivery locks the over; the 6th legal ball scores it; the next ball locks the next over', async () => {
    const script = generateScript(11);
    const sim = simulator(sink, seeds(11, 22));
    await sim.tick();
    expect(await overRow(db.pool, 1, 1, 0)).toMatchObject({ status: 'locked', runs: script.entries[0]?.state.current.runs });

    const firstOfOver1 = script.entries.findIndex((e) => e.innings === 1 && e.over === 1);
    await tickTimes(sim, firstOfOver1 - 1);
    expect(await overRow(db.pool, 1, 1, 0)).toMatchObject({ status: 'scored', legal_balls: 6 });
    expect(await overRow(db.pool, 1, 1, 1)).toBeUndefined();

    await sim.tick();
    expect(await overRow(db.pool, 1, 1, 1)).toMatchObject({ status: 'locked' });
  });

  it('a wide does not count toward the six', async () => {
    const script = generateScript(11);
    const withExtra = script.entries.find((e) => e.innings === 1 && (e.delivery.kind === 'wide' || e.delivery.kind === 'noball'));
    if (!withExtra) throw new Error('seed 11 has no wide or no-ball in innings 1');
    const firstOfNext = script.entries.findIndex((e) => e.innings === 1 && e.over === withExtra.over + 1);
    await tickTimes(simulator(sink, seeds(11, 22)), firstOfNext);

    const row = await overRow(db.pool, 1, 1, withExtra.over);
    const { rows } = await db.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM balls WHERE innings = 1 AND over = $1', [withExtra.over]);
    expect(row).toMatchObject({ status: 'scored', legal_balls: 6 });
    expect(rows[0]?.n).toBeGreaterThan(6);
  });

  it.each([
    ['cut short (all out mid-over): the current over is void', seedWithInnings1CutShort, 'void'],
    ['after 20 overs: the current over is scored', seedWithInnings1Full, 'scored'],
  ])('innings end %s; other open or locked rows of the innings are void; innings 2 over 0 stays open', async (_name, pickSeed, currentStatus) => {
    const seed = pickSeed();
    const script = generateScript(seed);
    const lastIdx = lastIndexOf(script, 1);
    const lastOver = script.entries[lastIdx]?.over ?? -1;
    const sim = simulator(sink, seeds(seed, 22));
    await tickTimes(sim, lastIdx); // everything before innings 1's last ball

    await openRow(db.pool, 1, 1, lastOver + 1); // a next-over row fans had picked on
    await openRow(db.pool, 1, 1, lastOver + 2, 'locked');
    await openRow(db.pool, 1, 2, 0); // innings 2's first over, opened in advance
    await sim.tick(); // innings 1's last ball

    expect((await overRow(db.pool, 1, 1, lastOver))?.status).toBe(currentStatus);
    expect((await overRow(db.pool, 1, 1, lastOver + 1))?.status).toBe('void');
    expect((await overRow(db.pool, 1, 1, lastOver + 2))?.status).toBe('void');
    expect((await overRow(db.pool, 1, 2, 0))?.status).toBe('open');

    await sim.tick(); // innings 2's first ball
    expect((await overRow(db.pool, 1, 2, 0))?.status).toBe('locked');
  });

  it("match end voids the finished cycle's open rows; the next cycle's rows are untouched until it starts", { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, async () => {
    const script = generateScript(11);
    const lastIdx = script.entries.length - 1;
    const last = script.entries[lastIdx];
    if (!last) throw new Error('empty script');
    const sim = simulator(sink, seeds(11, 22, 33));
    await tickTimes(sim, lastIdx);

    await openRow(db.pool, 1, 2, last.over + 1);
    await openRow(db.pool, 2, 1, 0); // next cycle's first over, opened in advance for predictions
    await openRow(db.pool, 2, 1, 1);
    await sim.tick(); // the match's last ball

    const cutShort = last.state.current.legalBalls % 6 !== 0;
    expect((await overRow(db.pool, 1, 2, last.over))?.status).toBe(cutShort ? 'void' : 'scored');
    expect((await overRow(db.pool, 1, 2, last.over + 1))?.status).toBe('void');
    expect((await overRow(db.pool, 2, 1, 0))?.status).toBe('open');

    await sim.tick(); // cycle 2's first ball
    expect((await overRow(db.pool, 2, 1, 0))?.status).toBe('locked');
    expect((await overRow(db.pool, 2, 1, 1))?.status).toBe('open');
  });

  it('a new cycle voids open or locked rows of earlier cycles, but not rows of the new cycle', async () => {
    const sim = simulator(sink, seeds(11, 22, 33));
    await tickTimes(sim, 3);
    expect((await overRow(db.pool, 1, 1, 0))?.status).toBe('locked');
    await openRow(db.pool, 1, 1, 1); // a pick row of the cycle about to be abandoned
    await openRow(db.pool, 2, 1, 0); // the new cycle's first over, opened in advance
    await openRow(db.pool, 2, 1, 1);

    const reset = await sim.reset(); // abandons cycle 1 mid-over and stores cycle 2's first ball
    expect(reset).toMatchObject({ cycle: 2 });

    expect((await overRow(db.pool, 1, 1, 0))?.status).toBe('void');
    expect((await overRow(db.pool, 1, 1, 1))?.status).toBe('void');
    expect((await overRow(db.pool, 2, 1, 0))?.status).toBe('locked'); // it is the current over now
    expect((await overRow(db.pool, 2, 1, 1))?.status).toBe('open');
    const { rows } = await db.pool.query('SELECT seq FROM balls ORDER BY seq');
    expect(rows.map((r: { seq: number }) => r.seq)).toEqual([1, 2, 3, 4]);
  });

  it('a new process (new pool, sink and simulator) continues with the next entry: no repeat, no skip', async () => {
    await tickTimes(simulator(sink, seeds(11, 22)), 40);
    await db.pool.end();

    const pool2 = db.newPool();
    const sink2 = new DbSink(pool2);
    const sim2 = simulator(sink2, () => { throw new Error('a restart must not draw a new seed'); });
    await tickTimes(sim2, 3);

    const { rows } = await pool2.query<{ seq: number; script_index: number; delivery: unknown }>('SELECT seq, script_index, delivery FROM balls ORDER BY seq');
    const script = generateScript(11).entries;
    expect(rows.map((r) => r.seq)).toEqual(Array.from({ length: 43 }, (_, i) => i + 1));
    expect(rows.map((r) => r.script_index)).toEqual(Array.from({ length: 43 }, (_, i) => i));
    expect(rows.slice(40).map((r) => r.delivery)).toEqual(script.slice(40, 43).map((e) => e.delivery));
  });

  it('refuses an entry that is not the next one, and changes nothing', async () => {
    await tickTimes(simulator(sink, seeds(11, 22)), 2);
    const snapshot = async () => ({
      balls: (await db.pool.query('SELECT count(*)::int AS n FROM balls')).rows,
      overs: (await db.pool.query('SELECT * FROM overs ORDER BY over')).rows,
      sim: (await db.pool.query('SELECT cycle, seed, next_seed FROM sim_state')).rows,
    });
    const before = await snapshot();
    const entry = generateScript(11).entries[5];
    if (!entry) throw new Error('script too short');

    await expect(sink.append({ cycle: 1, seed: 11, nextSeed: 22, entry })).rejects.toMatchObject({ code: 'OUT_OF_ORDER' });
    expect(await snapshot()).toEqual(before);
  });

  it('refuses a ball for an over that is already closed', async () => {
    const sim = simulator(sink, seeds(11, 22));
    await sim.tick();
    await db.pool.query("UPDATE overs SET status = 'void' WHERE over = 0");
    await expect(sim.tick()).rejects.toBeInstanceOf(IngestError);
    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM balls');
    expect(rows[0]).toEqual({ n: 1 });
  });

  it('calls listeners only after commit; a failing listener never stops ingest or other listeners', async () => {
    const errors = vi.fn();
    sink = new DbSink(db.pool, { onListenerError: errors });
    const reader = db.newPool();
    const seen: number[] = [];
    const visibleToOthers: Promise<number>[] = [];

    sink.onBall(() => { throw new Error('listener bug'); });
    sink.onBall(async () => { throw new Error('async listener bug'); });
    sink.onBall((ball: BallDto) => {
      seen.push(ball.seq);
      // another connection must already see this ball: the transaction has committed
      visibleToOthers.push(reader.query<{ n: number }>('SELECT count(*)::int AS n FROM balls WHERE seq = $1', [ball.seq]).then((r) => r.rows[0]?.n ?? 0));
    });

    await tickTimes(simulator(sink, seeds(11, 22)), 5);
    await new Promise((resolve) => setTimeout(resolve, 0)); // let the rejected promises settle

    expect(seen).toEqual([1, 2, 3, 4, 5]);
    expect(await Promise.all(visibleToOthers)).toEqual([1, 1, 1, 1, 1]);
    expect(errors).toHaveBeenCalledTimes(10);
    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM balls');
    expect(rows[0]).toEqual({ n: 5 });
  });
});

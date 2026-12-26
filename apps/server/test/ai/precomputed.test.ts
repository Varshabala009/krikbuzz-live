import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { templateLine } from '../../src/ai/commentary.js';
import { CommentaryWorker } from '../../src/ai/commentaryWorker.js';
import { ballHash, batchRequest, parseBatch, SavedLines, scriptBallDto, SeedDeck } from '../../src/ai/precomputed.js';
import type { LinesFileData } from '../../src/ai/precomputed.js';
import { LiveCommentary } from '../../src/ai/liveCommentary.js';
import { DbSink } from '../../src/services/dbSink.js';
import { generateScript, Simulator } from '../../src/sim/index.js';
import { freshDatabase, TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { CPU_HEAVY_TEST_TIMEOUT_MS } from '../timeouts.js';
import { fakeProvider } from './fakes.js';

const SEED = 4242;

/** Saved lines for every ball of SEED: "SAVED " + the template line (true to the ball, so it passes the checks). */
function savedFor(seed: number, tweak: (lines: LinesFileData['seeds'][string]['lines']) => void = () => undefined): LinesFileData {
  const entries = generateScript(seed).entries;
  const lines: LinesFileData['seeds'][string]['lines'] = {};
  for (const e of entries) {
    const ball = scriptBallDto(seed, e);
    lines[String(e.index)] = { hash: ballHash(ball), line: `Saved: ${templateLine(ball)}`, model: 'test-model' };
  }
  tweak(lines);
  return { version: 1, seeds: { [seed]: { model: 'test-model', balls: entries.length, lines } } };
}

describe('saved lines file', () => {
  it('a seed is covered only with a line for every ball', () => {
    expect(new SavedLines(savedFor(SEED)).coveredSeeds()).toEqual([SEED]);
    expect(new SavedLines(savedFor(SEED, (l) => { delete l['5']; })).coveredSeeds()).toEqual([]);
  });

  it('a missing or malformed file is empty: seed selection and commentary behave as before', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lines-'));
    expect(SavedLines.load(join(dir, 'none.json')).coveredSeeds()).toEqual([]);
    writeFileSync(join(dir, 'bad.json'), '{"version": 2}');
    expect(SavedLines.load(join(dir, 'bad.json')).coveredSeeds()).toEqual([]);
    writeFileSync(join(dir, 'broken.json'), '{not json');
    expect(SavedLines.load(join(dir, 'broken.json')).coveredSeeds()).toEqual([]);
  });

  it('a line is used only for the exact ball it was written for', () => {
    const saved = new SavedLines(savedFor(SEED));
    const entries = generateScript(SEED).entries;
    const b3 = scriptBallDto(SEED, entries[3]!);
    expect(saved.lineFor(SEED, 3, b3)).toMatch(/^Saved: /);
    expect(saved.lineFor(SEED, 3, { ...b3, batterRuns: b3.batterRuns + 1 })).toBeNull(); // different ball data
    expect(saved.lineFor(SEED, 4, b3)).toBeNull(); // another ball's line
    expect(saved.lineFor(SEED + 1, 3, b3)).toBeNull(); // another match
  });

  it('a saved line that no longer passes the checks is not used', () => {
    const data = savedFor(SEED, (l) => { l['0']!.line = 'Zubin Kapoor takes a hat-trick'; });
    const b0 = scriptBallDto(SEED, generateScript(SEED).entries[0]!);
    expect(new SavedLines(data).lineFor(SEED, 0, b0)).toBeNull();
  });
});

describe('seed deck', () => {
  it('shuffles, never repeats until all are used, then starts a new round', () => {
    const deck = new SeedDeck([1, 2, 3, 4, 5]);
    const round1 = Array.from({ length: 5 }, () => deck.next());
    const round2 = Array.from({ length: 5 }, () => deck.next());
    expect([...round1].sort()).toEqual([1, 2, 3, 4, 5]);
    expect([...round2].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('after a restart, the matches just played come last in the first round', () => {
    for (let k = 0; k < 20; k++) {
      const deck = new SeedDeck([1, 2, 3, 4], Math.random, [2, 3]);
      expect(Array.from({ length: 4 }, () => deck.next()).slice(2).sort()).toEqual([2, 3]);
    }
  });
});

describe('batch requests', () => {
  const items = generateScript(SEED).entries.slice(0, 3).map((e) => ({ i: e.index, ball: scriptBallDto(SEED, e) }));

  it('send only these balls, in order, and forbid mentioning later ones', () => {
    const req = batchRequest(items);
    const sent = JSON.parse(req.user).deliveries;
    expect(sent.map((d: { i: number }) => d.i)).toEqual([0, 1, 2]);
    expect(Object.keys(sent[0]).sort()).toEqual(['batter', 'bowler', 'extras', 'i', 'innings', 'nonStriker', 'over', 'runsOffBat', 'scoreAfter', 'target', 'wicket']);
    expect(req.system).toMatch(/Never mention, hint at or foreshadow any later delivery/);
  });

  it('check every line on its own ball; a missing or failing line is null', () => {
    const good = templateLine(items[0]!.ball);
    const reply = JSON.stringify({ lines: [{ i: 0, line: good }, { i: 1, line: 'Zubin Kapoor celebrates a 99th wicket' }] });
    expect([...parseBatch(reply, items)]).toEqual([[0, good], [1, null], [2, null]]);
    expect([...parseBatch('not json', items).values()]).toEqual([null, null, null]);
  });
});

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('saved lines on the live path', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  let db: TestDatabase;
  beforeEach(async () => { db = await freshDatabase(); });
  afterEach(async () => db?.drop());

  /** A server-like setup: sink, worker with saved lines, a simulator drawing seeds from the deck. */
  function setup(saved: SavedLines, model = fakeProvider(() => JSON.stringify({ line: 'Live line.' })), viewers = false) {
    const live = new LiveCommentary({ pool: db.pool, provider: model });
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const worker = new CommentaryWorker({ pool: db.pool, live, matchId: 'demo', onLine: () => undefined, saved, hasAudience: () => viewers });
    sink.onBall((ball, played) => worker.onBall(ball, { seed: played.seed, index: played.entry.index }));
    const deck = new SeedDeck(saved.coveredSeeds().length ? saved.coveredSeeds() : [SEED]);
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => deck.next() });
    return { sink, worker, sim, model };
  }
  const rows = async () => (await db.pool.query<{ seq: number; source: string; text: string }>('SELECT seq, source, text FROM commentary ORDER BY seq')).rows;

  it('a covered match gets its saved AI line on every ball; with no viewers, no live model call', async () => {
    const s = setup(new SavedLines(savedFor(SEED)));
    const n = generateScript(SEED).entries.length;
    for (let i = 0; i < n; i++) await s.sim.tick();
    await s.worker.idle();
    const stored = await rows();
    expect(stored).toHaveLength(n);
    expect(stored.every((r) => r.source === 'ai' && r.text.startsWith('Saved: '))).toBe(true);
    expect(s.model.calls).toBe(0);
    // and each line is that ball's own: ball k got saved line k
    const lines = savedFor(SEED).seeds[SEED]!.lines;
    expect(stored.map((r) => r.text)).toEqual(Array.from({ length: n }, (_, k) => lines[String(k)]!.line));
  });

  it('a hash mismatch on an ordinary ball gives the template, with no live call even with viewers', async () => {
    const data = savedFor(SEED, (l) => { l['1']!.hash = 'not-this-ball'; });
    const entries = generateScript(SEED).entries.slice(0, 3).map((e) => scriptBallDto(SEED, e));
    const withAi = setup(new SavedLines(data), fakeProvider(() => JSON.stringify({ line: `${'x'.repeat(3)} runs in.` })), true);
    for (let i = 0; i < 3; i++) await withAi.sim.tick();
    await withAi.worker.idle();
    const stored = await rows();
    expect(stored[1]).toMatchObject({ source: 'template' });
    // live calls only for wickets, fours and sixes among these balls
    const events = entries.filter((b) => b.wicket !== null || b.batterRuns === 4 || b.batterRuns === 6).length;
    expect(withAi.model.calls).toBe(events);
  });

  it('with the live AI off too, a mismatched ball gets the template', async () => {
    const data = savedFor(SEED, (l) => { l['0']!.hash = 'not-this-ball'; });
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const worker = new CommentaryWorker({ pool: db.pool, matchId: 'demo', onLine: () => undefined, saved: new SavedLines(data) });
    sink.onBall((ball, played) => worker.onBall(ball, { seed: played.seed, index: played.entry.index }));
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => SEED });
    await sim.tick();
    await sim.tick();
    await worker.idle();
    expect((await rows()).map((r) => r.source)).toEqual(['template', 'ai']);
  });

  it('a cycle with an uncovered seed (stored before the lines existed) is replaced at the next play by a covered one', async () => {
    const UNCOVERED = 356812495;
    // an earlier server, with no lines file: random seeds, both uncovered
    const old = new Simulator({ sink: new DbSink(db.pool, { onListenerError: () => undefined }), intervalMs: 2500, devControls: true, randomSeed: () => UNCOVERED });
    for (let i = 0; i < 3; i++) await old.tick();

    // this server has saved lines for SEED only
    const saved = new SavedLines(savedFor(SEED));
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const worker = new CommentaryWorker({ pool: db.pool, matchId: 'demo', onLine: () => undefined, saved });
    sink.onBall((ball, played) => worker.onBall(ball, { seed: played.seed, index: played.entry.index }));
    const covered = new Set(saved.coveredSeeds());
    const deck = new SeedDeck([...covered]);
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => deck.next(), isPlayable: (seed) => covered.has(seed) });
    const played = await sim.tick();
    await sim.tick();
    await worker.idle();

    expect(played).toMatchObject({ cycle: 2, seed: SEED, entry: { index: 0 } }); // a new cycle, from its first ball
    const balls = (await db.pool.query<{ seq: number; cycle: number }>('SELECT seq, cycle FROM balls ORDER BY seq')).rows;
    expect(balls.map((r) => [r.seq, r.cycle])).toEqual([[1, 1], [2, 1], [3, 1], [4, 2], [5, 2]]); // seq never rewound
    const lines = (await rows()).filter((r) => r.seq >= 4);
    expect(lines.map((r) => r.source)).toEqual(['ai', 'ai']);
    expect((await db.pool.query('SELECT seed, next_seed FROM sim_state')).rows[0]).toEqual({ seed: SEED, next_seed: SEED });
  });

  it('a covered cycle in progress still resumes after a restart, and its line is not cut short', async () => {
    const saved = new SavedLines(savedFor(SEED));
    const covered = new Set(saved.coveredSeeds());
    const mk = () => new Simulator({ sink: new DbSink(db.pool, { onListenerError: () => undefined }), intervalMs: 2500, devControls: true, randomSeed: () => SEED, isPlayable: (s) => covered.has(s) });
    await mk().tick();
    await mk().tick();
    const third = await mk().tick();
    expect(third).toMatchObject({ cycle: 1, seed: SEED, entry: { index: 2 } });
  });

  it('a restart continues correctly: balls stored while down get their saved lines, and play goes on', async () => {
    const saved = new SavedLines(savedFor(SEED));
    const first = setup(saved);
    for (let i = 0; i < 4; i++) await first.sim.tick();
    await first.worker.idle();
    // two balls stored with no worker listening (the process died after the commit)
    const bare = new DbSink(db.pool, { onListenerError: () => undefined });
    const bareSim = new Simulator({ sink: bare, intervalMs: 2500, devControls: true, randomSeed: () => SEED });
    await bareSim.tick();
    await bareSim.tick();

    // a new process: new sink, worker and simulator on the same database
    const second = setup(saved);
    expect(await second.worker.backfill()).toBe(2);
    for (let i = 0; i < 3; i++) await second.sim.tick();
    await second.worker.idle();
    const stored = await rows();
    expect(stored.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]); // seq continuous, one line each
    const lines = saved ? savedFor(SEED).seeds[SEED]!.lines : {};
    expect(stored.map((r) => r.text)).toEqual(Array.from({ length: 9 }, (_, k) => lines[String(k)]!.line));
    expect(second.model.calls + first.model.calls).toBe(0);
  });
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import type { BallDto } from '../../src/api/serializeBall.js';
import { DbSink } from '../../src/services/dbSink.js';
import { Simulator } from '../../src/sim/index.js';
import { freshDatabase, TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';

// Needs PostgreSQL: skipped (and reported as skipped) without TEST_DATABASE_URL.
const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('match endpoints', () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let sink: DbSink;
  let pushed: BallDto[];

  beforeEach(async () => {
    db = await freshDatabase();
    app = await buildApp({ pool: db.pool });
    sink = new DbSink(db.pool);
    pushed = [];
    sink.onBall((b) => { pushed.push(b); });
  });
  afterEach(async () => {
    await app?.close();
    await db?.drop();
  });

  async function play(n: number): Promise<void> {
    let seed = 11;
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: false, randomSeed: () => (seed += 11) });
    for (let i = 0; i < n; i++) await sim.tick();
  }

  const get = (url: string) => app.inject({ method: 'GET', url });

  describe('GET /api/matches', () => {
    it('lists the demo match, before and after balls', async () => {
      const before = await get('/api/matches');
      expect(before.statusCode).toBe(200);
      expect(before.headers['content-type']).toMatch(/application\/json/);
      expect(before.json()).toEqual({
        matches: [{ id: 'demo', title: 'Coastal Comets vs Highland Hawks', simulated: true, maxOvers: 20, latestSeq: 0, cycle: null }],
      });

      await play(12);
      expect((await get('/api/matches')).json()).toMatchObject({ matches: [{ id: 'demo', latestSeq: 12, cycle: 1 }] });
    });
  });

  describe('GET /api/matches/:id live totals (optional field)', () => {
    it('gives the over and partnership totals after the latest ball, from the stored balls', async () => {
      await play(40);
      const snap = (await get('/api/matches/demo')).json();
      const balls: BallDto[] = (await get('/api/matches/demo/balls?since=0')).json().balls;
      const last = balls.at(-1)!;
      const innings = balls.filter((b) => b.cycle === last.cycle && b.innings === last.innings);
      const over = innings.filter((b) => b.over === last.over);
      const lastWicket = innings.map((b) => b.wicket !== null).lastIndexOf(true);
      const since = innings.slice(lastWicket + 1);
      const sum = (bs: BallDto[]) => bs.reduce((n, b) => n + b.totalRuns, 0);
      expect(snap.live).toEqual({
        seq: last.seq, innings: last.innings,
        over: { over: last.over, runs: sum(over), legalBalls: over.filter((b) => b.legal).length },
        partnership: { runs: sum(since), balls: since.filter((b) => b.legal).length },
      });
    });
  });

  describe('GET /api/matches/:id', () => {
    it('gives an empty snapshot before the first ball', async () => {
      const res = await get('/api/matches/demo');
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        id: 'demo', title: 'Coastal Comets vs Highland Hawks', simulated: true, maxOvers: 20,
        latestSeq: 0, oldestSeq: null, cycle: null, score: null, live: null,
      });
    });

    it('gives the latest score, matching the newest ball', async () => {
      await play(12);
      const snap = (await get('/api/matches/demo')).json();
      const balls = (await get('/api/matches/demo/balls')).json().balls as BallDto[];
      expect(snap).toMatchObject({ latestSeq: 12, oldestSeq: 1, cycle: 1 });
      expect(snap.score).toEqual(balls.at(-1)?.score);
    });

    it.each(['/api/matches/nope', `/api/matches/${'x'.repeat(41)}`])('404 for an unknown match: %s', async (url) => {
      const res = await get(url);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: { code: 'MATCH_NOT_FOUND', message: expect.any(String) } });
    });
  });

  describe('GET /api/matches/:id/balls', () => {
    beforeEach(async () => play(12));

    it('returns every ball after since, in order, in the same shape the listeners receive', async () => {
      const res = await get('/api/matches/demo/balls?since=0');
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(Object.keys(body)).toEqual(['balls']);
      expect(body.balls.map((b: BallDto) => b.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      // what U5's hub will send (plus "type": "ball") is exactly what replay returns
      expect(body.balls).toEqual(pushed);
    });

    it('treats a missing since as 0', async () => {
      expect((await get('/api/matches/demo/balls')).json()).toEqual((await get('/api/matches/demo/balls?since=0')).json());
    });

    it('returns only the balls after since', async () => {
      const body = (await get('/api/matches/demo/balls?since=9')).json();
      expect(body.balls.map((b: BallDto) => b.seq)).toEqual([10, 11, 12]);
    });

    it.each(['12', '500'])('returns {"balls": []} for since=%s (at or above the latest)', async (since) => {
      const res = await get(`/api/matches/demo/balls?since=${since}`);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ balls: [] });
    });

    it.each(['-1', '1.5', 'abc', '', '99999999999', '1e3', ' 3'])('400 for since=%j', async (since) => {
      const res = await get(`/api/matches/demo/balls?since=${encodeURIComponent(since)}`);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: { code: 'INVALID_SINCE', message: expect.any(String) } });
    });

    it('404 for an unknown match', async () => {
      const res = await get('/api/matches/nope/balls?since=0');
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ error: { code: 'MATCH_NOT_FOUND' } });
    });

    it('adds oldestSeq only when balls after since were really deleted', async () => {
      await db.pool.query('DELETE FROM balls WHERE seq <= 5'); // as retention would
      const from0 = (await get('/api/matches/demo/balls?since=0')).json();
      expect(from0.oldestSeq).toBe(6);
      expect(from0.balls.map((b: BallDto) => b.seq)).toEqual([6, 7, 8, 9, 10, 11, 12]);

      expect((await get('/api/matches/demo/balls?since=4')).json().oldestSeq).toBe(6); // seq 5 is gone
      expect((await get('/api/matches/demo/balls?since=5')).json()).not.toHaveProperty('oldestSeq'); // nothing missing
      expect((await get('/api/matches/demo/balls?since=8')).json()).not.toHaveProperty('oldestSeq');
    });
  });
});

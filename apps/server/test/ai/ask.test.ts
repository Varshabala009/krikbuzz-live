import { describe, expect, it } from 'vitest';
import { DbSink } from '../../src/services/dbSink.js';
import { Simulator } from '../../src/sim/index.js';
import { authApp, bearer, post, sharedAuthDatabase, signupFan } from '../auth/helpers.js';
import { TEST_DATABASE_URL } from '../db/testDb.js';
import { CPU_HEAVY_TEST_TIMEOUT_MS } from '../timeouts.js';
import { fakeProvider, stalledProvider, testAi } from './fakes.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);
const URL = '/api/matches/demo/ask';

describeDb('Ask the match', { timeout: CPU_HEAVY_TEST_TIMEOUT_MS }, () => {
  const db = sharedAuthDatabase();

  async function setup(balls: number, ai?: ReturnType<typeof testAi>['ai']) {
    const t = await authApp(db(), ai ? { ai } : {});
    const sink = new DbSink(db().pool, { onListenerError: () => undefined });
    const seeds = [777, 778, 779];
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => seeds.shift() ?? 1 });
    for (let i = 0; i < balls; i++) await sim.tick();
    const ask = (question: unknown, headers: Record<string, string> = {}) => post(t.app, URL, { question }, headers);
    return { ...t, ask };
  }

  it('the top scorer matches a separate SQL sum over the stored balls, with the balls as evidence', async () => {
    const s = await setup(60);
    const res = await s.ask('Who is the top scorer?');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // computed independently of the app's code: runs off the bat per striker, current cycle
    const { rows } = await s.db.pool.query<{ striker: string; runs: number }>(
      `SELECT striker, sum(batter_runs)::int AS runs FROM balls WHERE match_id = 'demo'
       AND cycle = (SELECT max(cycle) FROM balls WHERE match_id = 'demo') GROUP BY striker ORDER BY runs DESC`,
    );
    const best = rows[0]!;
    expect(body.kind).toBe('answer');
    expect(body.intent).toBe('top_scorer');
    expect(body.answer).toContain(best.striker);
    expect(body.answer).toContain(`(${best.runs} from`);
    expect(body.classifiedBy).toBe('code');
    expect(body.scope).toMatch(/cycle 1\), 60 stored balls/);
    expect(body.evidence.length).toBeGreaterThan(0);
    const stored = new Set((await s.db.pool.query<{ seq: number }>('SELECT seq FROM balls')).rows.map((r) => r.seq));
    for (const e of body.evidence) expect(stored.has(e.seq)).toBe(true);
    await s.close();
  });

  it('momentum, last wicket and pressure answers come from the stored balls, with stored balls as evidence', async () => {
    const s = await setup(60);
    const stored = new Set((await s.db.pool.query<{ seq: number }>('SELECT seq FROM balls')).rows.map((r) => r.seq));
    for (const [q, intent] of [['Why did the momentum change?', 'momentum'], ['What changed after the last wicket?', 'since_wicket'], ['Which batter is under pressure?', 'pressure']] as const) {
      const body = (await s.ask(q)).json();
      expect(body, q).toMatchObject({ kind: 'answer', intent, classifiedBy: 'code' });
      expect(body.evidence.length, q).toBeGreaterThan(0);
      for (const e of body.evidence) expect(stored.has(e.seq)).toBe(true);
      expect(body.answer).not.toMatch(/\bbecause\b|\bdue to\b/i);
    }
    // the momentum figures match a separate SQL count over the same innings
    const { rows } = await s.db.pool.query<{ innings: number; seq: number; legal: boolean; total_runs: number }>(
      "SELECT innings, seq, legal, total_runs FROM balls WHERE match_id = 'demo' AND cycle = (SELECT max(cycle) FROM balls WHERE match_id = 'demo') ORDER BY seq",
    );
    const inn = rows.filter((r) => r.innings === rows.at(-1)!.innings);
    let legal = 0; let recent = 0; let before = 0;
    for (const r of [...inn].reverse()) { if (r.legal) legal++; if (legal <= 12) recent += r.total_runs; else if (legal <= 24) before += r.total_runs; }
    const m = (await s.ask('Why did the momentum change?')).json();
    if (legal >= 24) expect(m.answer).toContain(`the last 12 legal balls went for ${recent} run`);
    if (legal >= 24) expect(m.answer).toContain(`The 12 before went for ${before} run`);
    else expect(m.answer).toMatch(/^Too few balls/);
    await s.close();
  });

  it('the score answer is the stored score of the latest ball', async () => {
    const s = await setup(20);
    const { rows: [last] } = await s.db.pool.query("SELECT state FROM balls WHERE match_id = 'demo' ORDER BY seq DESC LIMIT 1");
    const body = (await s.ask('score?')).json();
    expect(body.answer).toContain(`${last.state.current.runs}/${last.state.current.wickets}`);
    await s.close();
  });

  it('"Who will win?" is refused, and no model is called for it', async () => {
    const model = fakeProvider(() => '{"intent":"score"}');
    const s = await setup(5, testAi([model]).ai);
    const body = (await s.ask('Who will win?')).json();
    expect(body).toMatchObject({ kind: 'refused', intent: null, evidence: [] });
    expect(body.answer).toMatch(/can't predict/);
    expect(model.calls).toBe(0);
    await s.close();
  });

  it('without AI, a question code cannot match is refused with examples', async () => {
    const s = await setup(5);
    const body = (await s.ask('tell me something interesting')).json();
    expect(body.kind).toBe('refused');
    expect(body.answer).toMatch(/Try:/);
    await s.close();
  });

  it('with AI, the model only classifies; the numbers still come from the stored balls', async () => {
    const model = fakeProvider(() => '{"intent":"run_rate","player":null,"over":null}');
    const s = await setup(12, testAi([model]).ai);
    const body = (await s.ask('how quickly are they going')).json();
    expect(model.calls).toBe(1);
    expect(body).toMatchObject({ kind: 'answer', intent: 'run_rate', classifiedBy: 'ai' });
    await s.close();
  });

  it('a model that adds its own number never gets it into the answer: the numbers are from the database', async () => {
    const plain = await setup(30);
    const truth = (await plain.ask('who is the top scorer')).json();
    await plain.close();
    // the classifier tries to answer, with an invented figure; only its intent is used
    const model = fakeProvider(() => '{"intent":"top_scorer","player":null,"over":null,"answer":"The top scorer made 999 runs"}');
    const s = await setup(0, testAi([model]).ai);
    const body = (await s.ask('tell me the leading run getter')).json();
    expect(body.answer).not.toMatch(/999/);
    expect(body).toMatchObject({ kind: 'answer', intent: 'top_scorer', answer: truth.answer });
    await s.close();
  });

  it('a stalled model ends in a refusal within the budget, not a hang', async () => {
    const s = await setup(3, testAi([stalledProvider()]).ai);
    const started = Date.now();
    const body = (await s.ask('tell me something interesting')).json();
    expect(body.kind).toBe('refused');
    expect(Date.now() - started).toBeLessThan(6000);
    await s.close();
  });

  it('says plainly when nothing has been bowled', async () => {
    const s = await setup(0);
    expect((await s.ask('score')).json().answer).toMatch(/No balls/);
    await s.close();
  });

  it('checks the body: 400 for a missing or too long question, 413 above 2 KB, 404 for an unknown match', async () => {
    const s = await setup(0);
    expect((await s.ask('')).statusCode).toBe(400);
    expect((await s.ask('x'.repeat(301))).statusCode).toBe(400);
    expect((await post(s.app, URL, { question: 'score', pad: 'x'.repeat(3000) })).statusCode).toBe(413);
    expect((await post(s.app, '/api/matches/nope/ask', { question: 'score' })).statusCode).toBe(404);
    await s.close();
  });

  it('anonymous callers get 10 a minute per IP; a signed-in fan has their own, higher limit', async () => {
    const s = await setup(0);
    const fan = await signupFan(s.app, 'ask');
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await s.ask('score')).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
    expect((await s.ask('score', bearer(fan.token))).statusCode).toBe(200);
    await s.close();
  });
});

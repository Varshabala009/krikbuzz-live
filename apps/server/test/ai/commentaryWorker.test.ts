import type { BallDto } from '@krikbuzz/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProviderHttpError } from '../../src/ai/adapter.js';
import type { LlmProvider } from '../../src/ai/adapter.js';
import { CommentaryWorker } from '../../src/ai/commentaryWorker.js';
import type { CommentaryLine } from '../../src/ai/commentaryWorker.js';
import { acceptLiveLine, isEventBall, LiveCommentary, liveRequest } from '../../src/ai/liveCommentary.js';
import type { LiveCommentaryOptions } from '../../src/ai/liveCommentary.js';
import { ballHash, SavedLines, scriptBallDto } from '../../src/ai/precomputed.js';
import { templateLine } from '../../src/ai/commentary.js';
import { getBallsSince } from '../../src/services/matches.js';
import { DbSink } from '../../src/services/dbSink.js';
import { generateScript, Simulator } from '../../src/sim/index.js';
import { freshDatabase, TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from '../timeouts.js';
import { fakeProvider, stalledProvider } from './fakes.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);

const SEED = 4242;
const script = generateScript(SEED);
const dtos = script.entries.map((e) => scriptBallDto(SEED, e));
/** the first wicket, four or six of the script, and how many balls it takes to get there */
const FIRST_EVENT = dtos.findIndex(isEventBall);
const EVENTS = dtos.filter(isEventBall);
const savedLines = () => {
  const lines: Record<string, { hash: string; line: string; model: string }> = {};
  for (const [i, b] of dtos.entries()) lines[String(i)] = { hash: ballHash(b), line: `Saved: ${templateLine(b)}`, model: 'test' };
  return new SavedLines({ version: 1, seeds: { [SEED]: { model: 'test', balls: dtos.length, lines } } });
};
/** a reply that passes every check: the batter's name, nothing else */
const goodReply = (user: string) => JSON.stringify({ line: `What a moment for ${JSON.parse(user).batter}!` });
const slowProvider = (ms: number, reply = goodReply): LlmProvider & { calls: number } => {
  const p = { name: 'gemini', model: 'test-model', calls: 0, complete: (r: { user: string }) => { p.calls++; return new Promise<string>((res) => setTimeout(() => res(reply(r.user)), ms)); } };
  return p;
};
const http = (status: number): LlmProvider & { calls: number } => {
  const p = { name: 'gemini', calls: 0, async complete(): Promise<string> { p.calls++; throw new ProviderHttpError(status); } };
  return p;
};

describe('live line checks (no database)', () => {
  const four = EVENTS.find((b) => b.batterRuns === 4) ?? (EVENTS[0] as BallDto);
  it('accepts a line from the data, rejects shots, directions, crowd, pitch and weather', () => {
    expect(acceptLiveLine(JSON.stringify({ line: `${four.striker} gets runs off ${four.bowler}.` }), four)).not.toBeNull();
    for (const bad of ['drives through the covers', 'the crowd erupts', 'the pitch is helping', 'rain is coming', 'a short ball, pulled away', 'over the keeper'])
      expect(acceptLiveLine(JSON.stringify({ line: `${four.striker} ${bad}.` }), four), bad).toBeNull();
    expect(acceptLiveLine('not json', four)).toBeNull();
    expect(acceptLiveLine(JSON.stringify({ text: 'wrong key' }), four)).toBeNull();
  });
});

describeDb('live commentary', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let db: TestDatabase;
  beforeEach(async () => { db = await freshDatabase(); });
  afterEach(async () => db?.drop());

  function setup(provider: LlmProvider | null, opts: { viewers?: boolean; saved?: boolean; live?: Partial<LiveCommentaryOptions> } = {}) {
    const log: Record<string, unknown>[] = [];
    const live = new LiveCommentary({ pool: db.pool, provider, timeoutMs: 300, log: (e) => log.push(e as Record<string, unknown>), ...opts.live });
    const sink = new DbSink(db.pool, { onListenerError: () => undefined });
    const lines: (CommentaryLine & { at: number })[] = [];
    const worker = new CommentaryWorker({
      pool: db.pool, live, matchId: 'demo', hasAudience: () => opts.viewers ?? true,
      onLine: (l) => lines.push({ ...l, at: Date.now() }), ...(opts.saved === false ? {} : { saved: savedLines() }),
    });
    const sent: { seq: number; at: number }[] = [];
    sink.onBall((ball) => { sent.push({ seq: ball.seq, at: Date.now() }); }); // stands in for the hub
    sink.onBall((ball, played) => worker.onBall(ball, { seed: played.seed, index: played.entry.index }));
    const sim = new Simulator({ sink, intervalMs: 2500, devControls: true, randomSeed: () => SEED });
    const play = async (n: number) => { for (let i = 0; i < n; i++) await sim.tick(); };
    return { live, worker, sim, play, lines, sent, log };
  }
  const rows = async () => (await db.pool.query<{ seq: number; source: string; text: string; written_live: boolean }>('SELECT seq, source, text, written_live FROM commentary ORDER BY seq')).rows;
  const eventSeq = FIRST_EVENT + 1; // seq 1 is script entry 0
  const calls = async () => (await db.pool.query<{ result: string; fallback: string | null }>('SELECT result, fallback FROM ai_calls ORDER BY id')).rows;

  it('a wicket, four or six gets a checked live line, tagged; other balls keep their saved lines', async () => {
    const model = fakeProvider(goodReply, 'gemini');
    const s = setup(model);
    await s.play(eventSeq + 1);
    await s.worker.idle();
    const stored = await rows();
    expect(stored[FIRST_EVENT]).toMatchObject({ source: 'ai', written_live: true, text: expect.stringMatching(/^What a moment/) });
    expect(stored.filter((r, i) => i !== FIRST_EVENT && !isEventBall(dtos[i] as BallDto)).every((r) => r.text.startsWith('Saved: ') && !r.written_live)).toBe(true);
    expect(s.lines[FIRST_EVENT]).toMatchObject({ writtenLive: true });
    expect(model.calls).toBe(dtos.slice(0, eventSeq + 1).filter(isEventBall).length);
    expect((await getBallsSince(db.pool, 'demo', 0))?.balls[FIRST_EVENT]?.commentary).toMatchObject({ writtenLive: true });
    expect((await calls())[0]).toEqual({ result: 'ok', fallback: null });
  });

  it('a 30 s AI stall never delays a ball; the event falls back after the real 4 s budget', async () => {
    const s = setup(stalledProvider(), { live: { timeoutMs: 4000 } });
    const started: number[] = [];
    for (let i = 0; i < eventSeq + 2; i++) {
      const t = Date.now();
      await s.sim.tick();
      started.push(Date.now() - t);
    }
    expect(Math.max(...started)).toBeLessThan(1000); // the ball path never waits for the AI
    await s.worker.idle();
    const ballAt = s.sent.find((b) => b.seq === eventSeq)!.at;
    const line = s.lines.find((l) => l.seq === eventSeq)!;
    expect(line).toMatchObject({ source: 'ai', text: expect.stringMatching(/^Saved: /) });
    expect(line.writtenLive).toBeUndefined();
    expect(line.at - ballAt).toBeLessThan(5000);
    expect(s.sent.map((b) => b.seq)).toEqual(Array.from({ length: eventSeq + 2 }, (_, i) => i + 1));
  });

  it.each([
    ['a timeout', () => slowProvider(1000), 'timeout'],
    ['a bad answer', () => fakeProvider(() => JSON.stringify({ line: 'A glorious cover drive as the crowd roars.' }), 'gemini'), 'rejected'],
    ['a 429', () => http(429), 'http_429'],
  ])('%s gives the saved line, logged with the reason', async (_name, provider, result) => {
    const s = setup(provider());
    await s.play(eventSeq);
    await s.worker.idle();
    expect((await rows())[FIRST_EVENT]).toMatchObject({ text: expect.stringMatching(/^Saved: /), written_live: false });
    expect(await calls()).toEqual([{ result, fallback: 'saved' }]);
    expect(s.log.at(-1)).toMatchObject({ feature: 'commentary', provider: 'gemini', result, fallback: 'saved', ms: expect.any(Number) });
  });

  it('with no saved line, a failed event gets the template', async () => {
    const s = setup(http(503), { saved: false });
    await s.play(eventSeq);
    await s.worker.idle();
    expect((await rows())[FIRST_EVENT]).toMatchObject({ source: 'template', text: templateLine(dtos[FIRST_EVENT] as BallDto) });
  });

  it('the caps come from the database, so a restart does not reset them; capped events get the saved line', async () => {
    const model = fakeProvider(goodReply, 'gemini');
    const limits = { perMinute: 1, perHour: 40, perDay: 200 };
    const a = new LiveCommentary({ pool: db.pool, provider: model, limits });
    expect((await a.write(EVENTS[0] as BallDto, 'saved')).line).not.toBeNull();
    const restarted = new LiveCommentary({ pool: db.pool, provider: model, limits }); // a new process
    expect(await restarted.write(EVENTS[1] as BallDto, 'saved')).toEqual({ line: null, reason: 'cap_minute' });
    expect(model.calls).toBe(1);
    const day = new LiveCommentary({ pool: db.pool, provider: model, limits: { perMinute: 99, perHour: 99, perDay: 1 } });
    expect(await day.write(EVENTS[1] as BallDto, 'saved')).toEqual({ line: null, reason: 'cap_day' });
  });

  it('failures count: after a 429 or 3 failures in a row it pauses, then one probe call decides', async () => {
    let fail = true;
    let calls = 0;
    const provider: LlmProvider = { name: 'gemini', async complete(r) { calls++; if (fail) throw new ProviderHttpError(500); return goodReply(r.user); } };
    let now = 0;
    const live = new LiveCommentary({ pool: db.pool, provider, pauseMs: 60_000, now: () => now, limits: { perMinute: 99, perHour: 99, perDay: 99 } });
    const ev = EVENTS[0] as BallDto;
    for (let i = 0; i < 3; i++) expect((await live.write(ev, 'saved')).line).toBeNull();
    expect(live.paused).toBe(true);
    expect(await live.write(ev, 'saved')).toEqual({ line: null, reason: 'paused' }); // no call while paused
    expect(calls).toBe(3);
    now += 60_001;
    expect((await live.write(ev, 'saved')).line).toBeNull(); // the probe fails: paused again at once
    expect(calls).toBe(4);
    expect(await live.write(ev, 'saved')).toEqual({ line: null, reason: 'paused' });
    now += 60_001;
    fail = false;
    expect((await live.write(ev, 'saved')).line).not.toBeNull(); // the probe works: resumed
    expect(live.paused).toBe(false);
    // a 429 pauses after one
    const one = new LiveCommentary({ pool: db.pool, provider: http(429), now: () => now, limits: { perMinute: 99, perHour: 99, perDay: 99 } });
    await one.write(ev, 'saved');
    expect(one.paused).toBe(true);
    // every attempt was counted, failures included
    expect((await db.pool.query('SELECT count(*)::int AS n FROM ai_calls')).rows[0].n).toBe(6);
  });

  it('no viewers means no calls: the saved lines are still stored', async () => {
    const model = fakeProvider(goodReply, 'gemini');
    const s = setup(model, { viewers: false });
    await s.play(eventSeq + 1);
    await s.worker.idle();
    expect(model.calls).toBe(0);
    expect((await rows()).every((r) => r.text.startsWith('Saved: '))).toBe(true);
    expect(await calls()).toEqual([]);
  });

  it('one final line per ball: a late answer is dropped, never sent or stored as a second line', async () => {
    const late = slowProvider(700);
    const s = setup(late);
    await s.play(eventSeq);
    await s.worker.idle();
    await new Promise((r) => setTimeout(r, 900)); // the answer has now arrived, too late
    expect(s.lines.filter((l) => l.seq === eventSeq)).toHaveLength(1);
    expect((await rows()).filter((r) => r.seq === eventSeq)).toEqual([expect.objectContaining({ text: expect.stringMatching(/^Saved: /), written_live: false })]);
  });

  it('a slow line attaches to its own ball after newer balls arrive, and none of them waits', async () => {
    const s = setup(slowProvider(1200), { live: { timeoutMs: 4000 } });
    const tickMs: number[] = [];
    // the event, then two more balls straight away, while its live line is still being written
    for (let i = 0; i < eventSeq + 2; i++) {
      const t = Date.now();
      await s.sim.tick();
      tickMs.push(Date.now() - t);
    }
    expect(Math.max(...tickMs)).toBeLessThan(1000);
    const sentBefore = s.lines.find((l) => l.seq === eventSeq);
    expect(sentBefore).toBeUndefined(); // newer balls are out; the event's line is not yet
    expect(s.sent.at(-1)?.seq).toBe(eventSeq + 2);
    await s.worker.idle();
    const event = dtos[FIRST_EVENT] as BallDto;
    const line = s.lines.find((l) => l.seq === eventSeq)!;
    expect(line).toMatchObject({ writtenLive: true, text: `What a moment for ${event.striker}!` });
    const stored = await rows();
    expect(stored.find((r) => r.seq === eventSeq)).toMatchObject({ written_live: true, text: line.text });
    // the newer balls kept their own lines, and every ball has exactly one
    expect(stored.map((r) => r.seq)).toEqual(Array.from({ length: eventSeq + 2 }, (_, i) => i + 1));
    expect(new Set(s.lines.map((l) => l.seq)).size).toBe(s.lines.length);
  });

  it('the database counting happens before the 4 s budget starts', async () => {
    let callAt = 0;
    const provider: LlmProvider = { name: 'gemini', complete: () => { callAt = Date.now(); return new Promise(() => undefined); } };
    const live = new LiveCommentary({ pool: db.pool, provider, timeoutMs: 400 });
    const t = Date.now();
    await live.write(EVENTS[0] as BallDto, 'saved');
    const end = Date.now();
    expect(end - callAt).toBeGreaterThanOrEqual(390); // the model got its whole budget
    expect(callAt - t).toBeGreaterThanOrEqual(0);
  });

  it('asks Gemini for the lowest thinking level and a short answer', () => {
    const request = liveRequest(EVENTS[0] as BallDto);
    expect(request.thinkingLevel).toBe('minimal');
    expect(request.maxTokens).toBeGreaterThanOrEqual(80);
    expect(request.maxTokens).toBeLessThanOrEqual(160);
  });

  it('backfills balls stored without a line (after a restart), with no model call', async () => {
    const model = fakeProvider(goodReply, 'gemini');
    const bare = new Simulator({ sink: new DbSink(db.pool, { onListenerError: () => undefined }), intervalMs: 2500, devControls: true, randomSeed: () => SEED });
    for (let i = 0; i < 3; i++) await bare.tick();
    const s = setup(model);
    expect(await s.worker.backfill()).toBe(3);
    expect((await rows()).map((r) => r.seq)).toEqual([1, 2, 3]);
    expect(model.calls).toBe(0);
  });
});

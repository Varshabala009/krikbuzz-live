import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { DbSink } from '../../src/services/dbSink.js';
import { Simulator } from '../../src/sim/index.js';
import { startServer } from '../../src/start.js';
import type { Started } from '../../src/start.js';
import { attachWebSocket } from '../../src/ws/attach.js';
import { CLOSE, Hub } from '../../src/ws/hub.js';
import type { ReplayStage } from '../../src/ws/hub.js';
import { pgReplayStore } from '../../src/ws/store.js';
import { freshDatabase, TEST_DATABASE_URL } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { range, sleep, TestClient } from './clients.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from '../timeouts.js';
import { TEST_JWT_SECRET } from '../auth/secrets.js';

// Needs PostgreSQL: skipped (and reported as skipped) without TEST_DATABASE_URL.
const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('WebSocket protocol', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let sink: DbSink;
  let hub: Hub;
  let sim: Simulator;
  let base: string;
  let stageHook: (stage: ReplayStage) => Promise<void>;
  let clients: TestClient[];

  beforeEach(async () => {
    db = await freshDatabase();
    app = await buildApp({ pool: db.pool });
    sink = new DbSink(db.pool, { onListenerError: () => undefined });
    stageHook = async () => undefined;
    hub = new Hub({ store: pgReplayStore(db.pool), hbIntervalMs: 50, log: () => undefined, onReplayStage: (s) => stageHook(s) });
    sink.onBall((ball) => hub.publish('demo', ball));
    attachWebSocket(app.server, hub);
    await app.listen({ port: 0, host: '127.0.0.1' });
    base = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;
    let seed = 11;
    sim = new Simulator({ sink, intervalMs: 2500, devControls: false, randomSeed: () => (seed += 11) });
    clients = [];
  });
  afterEach(async () => {
    for (const c of clients) c.close();
    await hub?.close();
    await app?.close();
    await db?.drop();
  });

  async function open(query: string): Promise<TestClient> {
    const c = await TestClient.open(`${base}?${query}`);
    clients.push(c);
    return c;
  }

  async function tick(n = 1): Promise<void> {
    for (let i = 0; i < n; i++) await sim.tick();
  }

  /** Waits until the hub holds `n` sockets for the demo room. */
  async function subscribed(n: number): Promise<void> {
    const deadline = Date.now() + 3000;
    while (hub.clientCount('demo') !== n) {
      if (Date.now() > deadline) throw new Error(`expected ${n} subscribed sockets, have ${hub.clientCount('demo')}`);
      await sleep(10);
    }
    await sleep(30); // let them finish replaying
  }

  it('a plain client sees only ball messages', async () => {
    await tick(3);
    const c = await open('matchId=demo&since=0');
    await c.waitForSeq(3);
    await tick(2);
    await c.waitForSeq(5);
    await sleep(300); // six hb periods for extras clients
    expect(c.messages.map((m) => m.type)).toEqual(['ball', 'ball', 'ball', 'ball', 'ball']);
    expect(c.seqs()).toEqual([1, 2, 3, 4, 5]);
    expect(c.balls()[0]).toMatchObject({ type: 'ball', seq: 1, committedAt: expect.any(Number) });
  });

  it('an extras client gets hello first, then its balls, then hb with the latest seq', async () => {
    await tick(3);
    const c = await open('matchId=demo&since=1&extras=1');
    await c.waitFor(() => c.messages.some((m) => m.type === 'hb'), 'an hb');
    expect(c.messages[0]).toEqual({ type: 'hello', latestSeq: 3, oldestSeq: 1, cycle: 1 });
    expect(c.messages.slice(1, 3).map((m) => [m.type, m.seq])).toEqual([['ball', 2], ['ball', 3]]);
    expect(c.messages.find((m) => m.type === 'hb')).toEqual({ type: 'hb', seq: 3 });

    await tick();
    await c.waitForSeq(4);
    await c.waitFor(() => c.messages.filter((m) => m.type === 'hb').at(-1)?.seq === 4, 'an hb with seq 4');
  });

  it('replay race, stage 1: a ball committed after subscribing but before the read arrives once', async () => {
    await tick(4);
    stageHook = async (stage) => { if (stage === 'subscribed') await tick(); }; // seq 5: in the buffer AND in the read
    const c = await open('matchId=demo&since=2');
    await c.waitForSeq(5);
    stageHook = async () => undefined;
    await tick(2);
    await c.waitForSeq(7);
    await sleep(100);
    expect(c.seqs()).toEqual([3, 4, 5, 6, 7]);
  });

  it('replay race, stage 2: a ball committed after the read but before the flush arrives once, in order', async () => {
    await tick(4);
    stageHook = async (stage) => { if (stage === 'read') await tick(); }; // seq 5: only in the buffer
    const c = await open('matchId=demo&since=0');
    await c.waitForSeq(5);
    stageHook = async () => undefined;
    await tick(2);
    await c.waitForSeq(7);
    await sleep(100);
    expect(c.seqs()).toEqual(range(1, 7));
  });

  it('since above the latest: no history, then live', async () => {
    await tick(3);
    const c = await open('matchId=demo&since=100');
    await subscribed(1);
    expect(c.messages).toEqual([]);
    await tick();
    await c.waitForSeq(4);
    expect(c.seqs()).toEqual([4]);
  });

  it('since missing: live only, no history', async () => {
    await tick(3);
    const c = await open('matchId=demo');
    await subscribed(1);
    await sleep(100);
    expect(c.messages).toEqual([]);
    await tick(2);
    await c.waitForSeq(5);
    expect(c.seqs()).toEqual([4, 5]);
  });

  it.each(['matchId=nope&since=0', 'since=0', 'matchId=&since=0'])('closes with 1008 for an unknown or missing match: %s', async (query) => {
    const c = await open(query);
    expect((await c.closed).code).toBe(CLOSE.POLICY);
    expect(c.messages).toEqual([]);
  });

  it.each(['-1', 'abc', '1.5', '99999999999', '', '1e3'])('closes with 1008 for since=%j', async (since) => {
    const c = await open(`matchId=demo&since=${encodeURIComponent(since)}`);
    expect((await c.closed).code).toBe(CLOSE.POLICY);
  });

  it('closes with 1008 for extras=2', async () => {
    const c = await open('matchId=demo&since=0&extras=2');
    expect((await c.closed).code).toBe(CLOSE.POLICY);
  });

  it('after older balls are deleted: extras clients get gap, plain clients just the stored balls', async () => {
    await tick(8);
    await db.pool.query('DELETE FROM balls WHERE seq <= 5'); // as retention would
    const extras = await open('matchId=demo&since=0&extras=1');
    const plain = await open('matchId=demo&since=0');
    const noGap = await open('matchId=demo&since=5&extras=1'); // nothing it lacks was deleted
    await Promise.all([extras.waitForSeq(8), plain.waitForSeq(8), noGap.waitForSeq(8)]);

    const notHb = (c: TestClient) => c.messages.filter((m) => m.type !== 'hb');
    expect(notHb(extras).map((m) => [m.type, m.seq ?? m.oldestSeq])).toEqual([
      ['hello', 6], ['gap', 6], ['ball', 6], ['ball', 7], ['ball', 8],
    ]);
    expect(plain.messages.map((m) => m.type)).toEqual(['ball', 'ball', 'ball']);
    expect(notHb(noGap).map((m) => m.type)).toEqual(['hello', 'ball', 'ball', 'ball']);
  });

  it('ignores inbound messages, closes a flood with 1008 and an oversized message with 1009', async () => {
    const chatty = await open('matchId=demo&since=0');
    const flood = await open('matchId=demo&since=0');
    const big = await open('matchId=demo&since=0');
    await subscribed(3);

    for (let i = 0; i < 5; i++) chatty.ws.send(JSON.stringify({ type: 'subscribe', matchId: 'demo' }));
    for (let i = 0; i < 25; i++) flood.ws.send('ping');
    big.ws.send('x'.repeat(2000));

    expect((await flood.closed).code).toBe(CLOSE.POLICY);
    expect((await big.closed).code).toBe(1009);
    await tick();
    await chatty.waitForSeq(1);
    expect(chatty.ws.readyState).toBe(1);
  });

  it('50 in-process clients all receive every ball once and in order; each ball is stringified once', async () => {
    const many = await Promise.all(Array.from({ length: 50 }, () => open('matchId=demo&since=0')));
    await subscribed(50);
    await tick(20);
    await Promise.all(many.map((c) => c.waitForSeq(20)));
    await sleep(100);
    for (const c of many) expect(c.seqs()).toEqual(range(1, 20));
    expect(hub.serializations).toBe(20);
  });

  it('a failing listener elsewhere on the sink does not stop the hub', async () => {
    sink.onBall(() => { throw new Error('another listener broke'); });
    const c = await open('matchId=demo&since=0');
    await subscribed(1);
    await tick(3);
    await c.waitForSeq(3);
    expect(c.seqs()).toEqual([1, 2, 3]);
  });
});

describeDb('WebSocket through startServer', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let db: TestDatabase | undefined;
  let started: Started | undefined;
  afterEach(async () => {
    await started?.stop();
    await db?.drop();
  });

  it('delivers live balls from the timer-driven simulator, and stop() closes the sockets with 1001', async () => {
    db = await freshDatabase();
    started = await startServer({ DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, MIGRATE_ON_START: 'false', SIM_INTERVAL_MS: '500' });
    await started.app.listen({ port: 0, host: '127.0.0.1' });
    const port = (started.app.server.address() as AddressInfo).port;
    const c = await TestClient.open(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
    await c.waitForSeq(3);
    expect(c.seqs().slice(0, 3)).toEqual([1, 2, 3]);

    const stopping = started.stop();
    started = undefined;
    expect((await c.closed).code).toBe(CLOSE.GOING_AWAY);
    await stopping;
  });
});

import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BallDto } from '../../src/api/serializeBall.js';
import { attachWebSocket } from '../../src/ws/attach.js';
import { CLOSE, Hub } from '../../src/ws/hub.js';
import type { HubOptions, ReplayStage } from '../../src/ws/hub.js';
import type { ReplayStore } from '../../src/ws/store.js';
import { range, rawSocket, sleep, TestClient } from './clients.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from '../timeouts.js';

// The hub's socket handling, with an in-memory store: no database needed.

const store: ReplayStore = {
  matchExists: async (id) => id === 'm',
  readReplay: async () => ({ latestSeq: 0, oldestSeq: null, cycle: null, balls: [] }),
};

/** A stand-in ball: the hub only reads seq, so the rest can be any size. */
const fakeBall = (seq: number, padBytes = 0) => ({ seq, pad: 'x'.repeat(padBytes) }) as unknown as BallDto;

describe('hub sockets', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let server: Server;
  let hub: Hub;
  let port: number;
  const sockets: (TestClient | net.Socket)[] = [];

  async function start(opts: Partial<HubOptions> = {}): Promise<void> {
    hub = new Hub({ store, log: () => undefined, ...opts });
    server = createServer();
    attachWebSocket(server, hub);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  }

  async function client(): Promise<TestClient> {
    const c = await TestClient.open(`ws://127.0.0.1:${port}/ws?matchId=m`);
    sockets.push(c);
    return c;
  }

  async function raw(stall: boolean): Promise<net.Socket> {
    const s = await rawSocket(port, '/ws?matchId=m', { stall });
    sockets.push(s);
    return s;
  }

  const waitUntil = async (done: () => boolean, what: string, timeoutMs = 3000) => {
    const deadline = Date.now() + timeoutMs;
    while (!done()) {
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await sleep(10);
    }
  };

  afterEach(async () => {
    for (const s of sockets.splice(0)) (s instanceof TestClient ? s.close() : s.destroy());
    await hub?.close();
    await new Promise((resolve) => server?.close(resolve));
  });

  it('drops a stalled client once it is more than 1 MB behind, without delaying a normal client', async () => {
    await start();
    await raw(true);
    const normal = await client();
    await waitUntil(() => hub.clientCount('m') === 2, 'both clients subscribed');
    await sleep(50); // let both finish their (empty) replay and go live

    // 10 MB in all. One event-loop turn between balls (real balls are seconds apart), so a
    // client that reads keeps up; one that does not read falls behind and is dropped.
    let lastPublishedAt = 0;
    for (let seq = 1; seq <= 200; seq++) {
      hub.publish('m', fakeBall(seq, 50_000));
      lastPublishedAt = Date.now();
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(hub.clientCount('m')).toBe(1); // the stalled one is gone during the broadcast itself

    await normal.waitForSeq(200);
    expect(Date.now() - lastPublishedAt).toBeLessThan(1000);
    expect(normal.seqs()).toEqual(range(1, 200));
  });

  it('reactions are dropped first for a slow extras client: it misses totals but still gets every ball', async () => {
    await start();
    const slow = await rawSocket(port, '/ws?matchId=m&extras=1', { stall: true });
    sockets.push(slow);
    await waitUntil(() => hub.clientCount('m') === 1, 'subscribed');
    await sleep(50);
    // fill its queue past the reaction limit, but far below the 1 MB that would drop it
    for (let seq = 1; seq <= 8; seq++) { hub.publish('m', fakeBall(seq, 50_000)); await new Promise((r) => setImmediate(r)); }
    hub.publishExtra('m', { type: 'reactions', counts: { '🔥': 1 }, total: 1 }, { dropAboveBytes: 16_384 });
    expect(hub.droppedReactions).toBe(1);
    expect(hub.clientCount('m')).toBe(1); // still connected: balls keep going
  });

  it('terminates a socket only after two missed pongs in a row', async () => {
    // Only the hub's ping interval is faked, so each ping round runs exactly when the test
    // says. setTimeout and the sockets stay real, so connecting and waiting still work.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      await start({ pingIntervalMs: 200 }); // the hub creates its ping interval here, on the fake clock
      await raw(false); // reads, never answers a ping
      await waitUntil(() => hub.clientCount('m') === 1, 'subscribed');

      vi.advanceTimersByTime(200); // ping 1 sent; nothing missed yet
      expect(hub.clientCount('m')).toBe(1);
      vi.advanceTimersByTime(200); // ping 1 unanswered: the first missed pong is tolerated
      expect(hub.clientCount('m')).toBe(1);
      vi.advanceTimersByTime(199); // still before the next round
      expect(hub.clientCount('m')).toBe(1);
      vi.advanceTimersByTime(1); // ping 2 unanswered: the second miss in a row terminates
      expect(hub.clientCount('m')).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never cuts off a client that answers each ping late but before the next one', async () => {
    await start({ pingIntervalMs: 200 });
    const slow = await TestClient.open(`ws://127.0.0.1:${port}/ws?matchId=m`, { autoPong: false });
    sockets.push(slow);
    slow.ws.on('ping', () => setTimeout(() => slow.ws.pong(), 150));
    await sleep(1500);
    expect(hub.clientCount('m')).toBe(1);
    hub.publish('m', fakeBall(1));
    await slow.waitForSeq(1);
  });

  it('keeps serving when a client disconnects in the middle of a broadcast', async () => {
    await start();
    const leaving = await client();
    const staying = await client();
    await waitUntil(() => hub.clientCount('m') === 2, 'both subscribed');
    await sleep(50);

    for (let seq = 1; seq <= 10; seq++) hub.publish('m', fakeBall(seq, 50_000));
    leaving.close();
    for (let seq = 11; seq <= 50; seq++) {
      expect(() => hub.publish('m', fakeBall(seq, 50_000))).not.toThrow();
      if (seq % 5 === 0) await sleep(5); // let the server see the disconnect between sends
    }
    await staying.waitForSeq(50);
    expect(staying.seqs()).toEqual(range(1, 50));
    await waitUntil(() => hub.clientCount('m') === 1, 'the leaver removed');
  });

  it('closes a socket with 1013 when its replay buffer passes 1,000 live balls', async () => {
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await start({ onReplayStage: async (stage: ReplayStage) => { if (stage === 'subscribed') await gate; } });
    const stuck = await client();
    await waitUntil(() => hub.clientCount('m') === 1, 'subscribed');

    for (let seq = 1; seq <= 1001; seq++) hub.publish('m', fakeBall(seq));
    expect((await stuck.closed).code).toBe(CLOSE.TRY_AGAIN);
    release();
    await sleep(20);
    expect(stuck.balls()).toEqual([]);
  });
});

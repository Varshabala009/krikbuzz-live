import type { BallsPage, SnapshotDto } from '@krikbuzz/shared';
import { describe, expect, it } from 'vitest';
import { FeedClient, INITIAL_BALLS, STALE_AFTER_MS } from '../src/lib/feedClient.js';
import type { FeedDeps, SocketLike } from '../src/lib/feedClient.js';
import { ball, score } from './helpers.js';

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly since: number) {}
  send(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  hello(latestSeq: number): void {
    this.send({ type: 'hello', latestSeq, oldestSeq: 1, cycle: 1 });
  }
  ball(seq: number): void {
    this.send({ type: 'ball', ...ball(seq) });
  }
  drop(): void {
    this.onclose?.();
  }
  close(): void {
    this.closed = true;
  }
}

/** A test harness: fake sockets, fake timers (run by hand) and scripted HTTP answers. */
function harness(snapshot: Partial<SnapshotDto> = {}) {
  const sockets: FakeSocket[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let nextTimer = 1;
  let clock = 1_000;
  const ballRequests: number[] = [];
  let ballsAnswer: (since: number) => Promise<BallsPage> = async (since) => ({ balls: [since + 1, since + 2].map((s) => ball(s)) });
  const snap: SnapshotDto = { id: 'demo', title: 't', simulated: true, maxOvers: 20, latestSeq: 0, cycle: 1, oldestSeq: null, score: null, ...snapshot };
  const deps: FeedDeps = {
    fetchSnapshot: async () => snap,
    fetchBalls: (since) => {
      ballRequests.push(since);
      return ballsAnswer(since);
    },
    openSocket: (since) => {
      const s = new FakeSocket(since);
      sockets.push(s);
      return s;
    },
    setTimer: (fn, ms) => {
      timers.set(nextTimer, { fn, ms });
      return nextTimer++;
    },
    clearTimer: (id) => void timers.delete(id as number),
    now: () => clock,
    random: () => 0.5,
  };
  const client = new FeedClient(deps);
  return {
    client, sockets, ballRequests, timers,
    socket: () => sockets.at(-1) as FakeSocket,
    seqs: () => client.current.feed.balls.map((b) => b.seq),
    answerBalls(fn: (since: number) => Promise<BallsPage>) {
      ballsAnswer = fn;
    },
    /** runs every pending timer once (in creation order) */
    runTimers() {
      const pending = [...timers.entries()];
      timers.clear();
      for (const [, t] of pending) t.fn();
    },
    advance(ms: number) {
      clock += ms;
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('FeedClient: first load', () => {
  it('shows the snapshot score and connects with since = the last few balls', async () => {
    const h = harness({ latestSeq: 100, oldestSeq: 1, score: score(100) });
    await h.client.start();
    expect(h.client.current.phase).toBe('ready');
    expect(h.client.current.feed.score?.runs).toBe(100);
    expect(h.socket().since).toBe(100 - INITIAL_BALLS);
    expect(h.client.current.connection).toBe('connecting');
  });

  it('never asks for balls older than the oldest one stored', async () => {
    const h = harness({ latestSeq: 40, oldestSeq: 35 });
    await h.client.start();
    expect(h.socket().since).toBe(34);
  });

  it('shows an error with the reason, and Retry starts again', async () => {
    const h = harness();
    let fail = true;
    const realFetch = h.client['deps'].fetchSnapshot;
    h.client['deps'].fetchSnapshot = async () => {
      if (fail) throw new Error('No connection. Check your network and try again.');
      return realFetch();
    };
    await h.client.start();
    expect(h.client.current).toMatchObject({ phase: 'error', error: 'No connection. Check your network and try again.' });
    fail = false;
    await h.client.start();
    expect(h.client.current.phase).toBe('ready');
  });
});

describe('FeedClient: live and replay', () => {
  it('is live after hello once the replay has reached latestSeq', async () => {
    const h = harness({ latestSeq: 3 });
    await h.client.start();
    h.socket().hello(3);
    expect(h.client.current.connection).toBe('catching_up');
    [1, 2, 3].forEach((s) => h.socket().ball(s));
    expect(h.client.current.connection).toBe('live');
    expect(h.seqs()).toEqual([1, 2, 3]);
  });

  it('drops duplicate balls', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    [1, 2, 2, 1, 3].forEach((s) => h.socket().ball(s));
    expect(h.seqs()).toEqual([1, 2, 3]);
  });

  it('on a gap: buffers live balls, fetches the missing ones, then applies all in order', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    h.socket().ball(1);
    let release: () => void = () => undefined;
    h.answerBalls((since) => new Promise((resolve) => {
      release = () => resolve({ balls: [ball(since + 1), ball(since + 2)] });
    }));
    h.socket().ball(4); // 2 and 3 were missed
    expect(h.ballRequests).toEqual([1]);
    expect(h.client.current.connection).toBe('catching_up');
    h.socket().ball(5); // arrives during the fetch: buffered, not lost
    release();
    await flush();
    expect(h.seqs()).toEqual([1, 2, 3, 4, 5]);
    expect(h.client.current.connection).toBe('live');
  });

  it('catches up when a heartbeat shows a newer ball than ours', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    h.socket().ball(1);
    h.socket().send({ type: 'hb', seq: 3 });
    await flush();
    expect(h.ballRequests).toEqual([1]);
    expect(h.seqs()).toEqual([1, 2, 3]);
  });

  it('keeps the last real score marked stale while the catch-up fails, and retries', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    h.socket().ball(1);
    h.answerBalls(async () => {
      throw new Error('offline');
    });
    h.socket().ball(3);
    await flush();
    expect(h.client.current.connection).toBe('stale');
    expect(h.client.current.feed.score?.runs).toBe(1);
    h.answerBalls(async (since) => ({ balls: [ball(since + 1), ball(since + 2)] }));
    h.runTimers();
    await flush();
    expect(h.seqs()).toEqual([1, 2, 3]);
  });

  it('passes other message types on and ignores malformed ones', async () => {
    const h = harness();
    const others: string[] = [];
    h.client['deps'].onOther = (m) => others.push(m.type);
    await h.client.start();
    h.socket().hello(0);
    h.socket().send({ type: 'commentary', seq: 1, text: 'x' });
    h.socket().onmessage?.({ data: 'not json' });
    h.socket().send({ type: 'ball', seq: 'one' });
    expect(others).toEqual(['commentary']);
    expect(h.seqs()).toEqual([]);
  });
});

describe('FeedClient: reconnect', () => {
  it('reconnects with since = the last applied seq, so the server replays only what was missed', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    [1, 2].forEach((s) => h.socket().ball(s));
    h.socket().drop();
    expect(h.client.current.connection).toBe('reconnecting');
    h.runTimers();
    expect(h.sockets).toHaveLength(2);
    expect(h.socket().since).toBe(2);
    h.socket().hello(4);
    [3, 4].forEach((s) => h.socket().ball(s));
    expect(h.seqs()).toEqual([1, 2, 3, 4]);
    expect(h.client.current.connection).toBe('live');
  });

  it('after a reconnect, reports the balls recovered, only once the replay is complete and in order', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    [1, 2].forEach((s) => h.socket().ball(s));
    expect(h.client.current.caughtUp).toBeNull(); // the first connect is not a recovery
    h.socket().drop();
    h.runTimers();
    h.socket().hello(5);
    [3, 4].forEach((s) => h.socket().ball(s));
    expect(h.client.current.caughtUp).toBeNull(); // still replaying: not yet checked
    h.socket().ball(5);
    expect(h.client.current.caughtUp).toMatchObject({ recovered: 3, missing: 0 });
  });

  it('counts balls deleted by retention while away as missing, not recovered', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    h.socket().ball(1);
    h.socket().drop();
    h.runTimers();
    h.socket().hello(6);
    h.socket().send({ type: 'gap', oldestSeq: 5 });
    [5, 6].forEach((s) => h.socket().ball(s));
    expect(h.client.current.caughtUp).toMatchObject({ recovered: 2, missing: 3 });
  });

  it('waits longer after each failed attempt (backoff), capped at 15 s', async () => {
    const h = harness();
    await h.client.start();
    const delays: number[] = [];
    for (let i = 0; i < 6; i++) {
      h.socket().drop();
      const [, timer] = [...h.timers.entries()].find(([, t]) => t.ms !== STALE_AFTER_MS) ?? [];
      delays.push(timer?.ms ?? -1);
      h.runTimers();
    }
    // random() is 0.5, so each delay is 75% of 1 s, 2 s, 4 s ... capped at 15 s
    expect(delays).toEqual([750, 1500, 3000, 6000, 11250, 11250]);
  });

  it('marks the score stale after 10 s without a connection, and live again on return', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    h.socket().ball(1);
    h.socket().drop();
    const stale = [...h.timers.values()].find((t) => t.ms === STALE_AFTER_MS);
    stale?.fn();
    expect(h.client.current.connection).toBe('stale');
    expect(h.client.current.feed.score?.runs).toBe(1);
    h.runTimers();
    h.socket().hello(1);
    expect(h.client.current.connection).toBe('live');
  });

  it('is stale while the browser is offline and reconnects at once when it is back', async () => {
    const h = harness();
    await h.client.start();
    h.socket().hello(0);
    h.client.setOffline(true);
    expect(h.client.current.connection).toBe('stale');
    h.socket().drop();
    const before = h.sockets.length;
    h.client.setOffline(false);
    expect(h.sockets.length).toBe(before + 1);
  });

  it('starts over when the server has fewer balls than we saw (database reset)', async () => {
    const h = harness({ latestSeq: 0 });
    await h.client.start();
    h.socket().hello(0);
    [1, 2, 3].forEach((s) => h.socket().ball(s));
    h.socket().drop();
    h.runTimers();
    h.socket().hello(1);
    await flush();
    expect(h.client.current.feed.balls).toEqual([]);
    expect(h.socket().since).toBe(0);
  });

  it('stop() closes the socket and never reconnects', async () => {
    const h = harness();
    await h.client.start();
    const s = h.socket();
    h.client.stop();
    expect(s.closed).toBe(true);
    s.drop();
    expect(h.timers.size).toBe(0);
  });
});

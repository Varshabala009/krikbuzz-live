import type { BallDto, BallsPage, SnapshotDto, WsMessage } from '@krikbuzz/shared';
import { applyBall, applyBatch, emptyFeed } from './feed.js';
import type { FeedState } from './feed.js';

/**
 * live: socket open and the feed is current. reconnecting: socket lost, trying again.
 * catching_up: fetching missed balls over HTTP. stale: no confirmed update for a while (or
 * the browser is offline): the last real score stays, marked with when it was true.
 */
export type Connection = 'connecting' | 'live' | 'reconnecting' | 'catching_up' | 'stale';

export interface FeedView {
  phase: 'loading' | 'error' | 'ready';
  error: string | null;
  feed: FeedState;
  connection: Connection;
  /** epoch ms when the score was last confirmed current (a ball, hello or heartbeat) */
  confirmedAt: number | null;
  offline: boolean;
  /**
   * After a reconnect, once live again: how many balls were recovered, and how many could not
   * be (deleted by retention). Set only after every ball up to the server's latest has been
   * applied in seq order, so "none missing" is checked, not assumed. null until then.
   */
  caughtUp: { recovered: number; missing: number; at: number } | null;
}

/** The parts of a WebSocket this client uses, so tests can drive a fake one. */
export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

export interface FeedDeps {
  fetchSnapshot(): Promise<SnapshotDto>;
  fetchBalls(since: number): Promise<BallsPage>;
  openSocket(since: number): SocketLike;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(id: unknown): void;
  now(): number;
  random(): number;
  /** balls applied, in order: for announcements and the "new ball" animation */
  onApplied?(balls: BallDto[]): void;
  /** messages other than ball, hello, gap and hb (commentary, chat ... from later units) */
  onOther?(message: OtherMessage): void;
}

/** Balls shown when the page opens; older ones can still be fetched, but are not needed. */
export const INITIAL_BALLS = 30;
/** Without a confirmed update for this long, the score is marked stale. */
export const STALE_AFTER_MS = 10_000;
const MAX_BACKOFF_MS = 15_000;

/**
 * The whole recovery protocol of the web app, without React or a browser:
 * - connect with since=<last applied seq>, so the server replays what was missed, then live;
 * - apply a ball only if its seq is exactly last + 1; drop duplicates;
 * - on a gap (or a heartbeat ahead of us), buffer live balls, fetch GET /balls?since=last,
 *   apply in order, then the buffer, then carry on;
 * - on a lost socket, reconnect with backoff and jitter; the score is never guessed.
 */
export class FeedClient {
  private view: FeedView = { phase: 'loading', error: null, feed: emptyFeed(0, null, null), connection: 'connecting', confirmedAt: null, offline: false, caughtUp: null };
  /** set when a live connection is lost: the last seq we had, and balls skipped since */
  private recovery: { from: number; skipped: number } | null = null;
  private readonly listeners = new Set<(view: FeedView) => void>();
  private socket: SocketLike | null = null;
  private attempts = 0;
  private reconnectTimer: unknown = null;
  private catchUpTimer: unknown = null;
  private staleTimer: unknown = null;
  /** a socket has said hello at least once since start() */
  private hasConnected = false;
  /** latestSeq from the last hello: until the feed reaches it, the replay is still arriving */
  private replayTarget = 0;
  private catchingUp = false;
  private buffer: BallDto[] = [];
  private stopped = false;
  /** bumped on every (re)start so answers to an old start are ignored */
  private generation = 0;

  constructor(private readonly deps: FeedDeps) {}

  get current(): FeedView {
    return this.view;
  }

  subscribe(listener: (view: FeedView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Loads the snapshot, then connects. Also used by the error state's Retry button. */
  async start(): Promise<void> {
    this.stopped = false;
    const generation = ++this.generation;
    this.dropSocket();
    this.set({ phase: 'loading', error: null });
    try {
      const snapshot = await this.deps.fetchSnapshot();
      if (generation !== this.generation) return;
      const oldestKept = snapshot.oldestSeq === null ? 0 : snapshot.oldestSeq - 1;
      const startSeq = Math.max(0, oldestKept, snapshot.latestSeq - INITIAL_BALLS);
      this.buffer = [];
      this.catchingUp = false;
      this.hasConnected = false;
      this.replayTarget = 0;
      this.recovery = null;
      this.set({ caughtUp: null });
      this.set({ phase: 'ready', feed: emptyFeed(startSeq, snapshot.score, snapshot.cycle), confirmedAt: this.deps.now() });
      this.connect();
    } catch (error) {
      if (generation !== this.generation) return;
      this.set({ phase: 'error', error: error instanceof Error ? error.message : 'Could not load the match.' });
    }
  }

  stop(): void {
    this.stopped = true;
    this.generation++;
    this.dropSocket();
  }

  /** The browser's online and offline events. */
  setOffline(offline: boolean): void {
    this.set({ offline });
    if (offline) {
      if (this.view.phase === 'ready') this.set({ connection: 'stale' });
      return;
    }
    // back online: try at once instead of waiting out the backoff
    if (this.view.phase === 'ready' && !this.socket) {
      this.attempts = 0;
      this.connect();
    }
  }

  private connect(): void {
    if (this.stopped) return;
    this.clearReconnect();
    // a stale score stays marked stale until a real update arrives
    if (this.view.connection !== 'stale') this.set({ connection: this.hasConnected ? 'reconnecting' : 'connecting' });
    // the new socket replays everything after lastSeq, so balls buffered before are not needed
    this.buffer = [];
    const socket = this.deps.openSocket(this.view.feed.lastSeq);
    this.socket = socket;
    // "live" waits for the server's hello, not just an open socket
    socket.onopen = null;
    socket.onmessage = (event) => {
      if (this.socket === socket) this.onMessage(event.data);
    };
    socket.onclose = () => {
      if (this.socket === socket) this.onLost();
    };
    socket.onerror = () => {
      // a close event always follows; reconnecting is handled there
    };
  }

  private onLost(): void {
    this.socket = null;
    if (this.stopped) return;
    if (this.hasConnected && this.recovery === null) this.recovery = { from: this.view.feed.lastSeq, skipped: 0 };
    this.set({ connection: this.view.offline ? 'stale' : 'reconnecting' });
    this.armStaleTimer();
    const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.attempts) * (0.5 + this.deps.random() / 2);
    this.attempts++;
    this.reconnectTimer = this.deps.setTimer(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private onMessage(data: unknown): void {
    const parsed = parseMessage(data);
    if (!parsed) return;
    if (parsed.kind === 'other') {
      this.deps.onOther?.(parsed.message);
      return;
    }
    const message = parsed.message;
    switch (message.type) {
      case 'hello':
        this.attempts = 0;
        this.hasConnected = true;
        if (message.latestSeq < this.view.feed.lastSeq) {
          // the server has fewer balls than we have seen (the database was reset): start over
          void this.start();
          return;
        }
        this.replayTarget = message.latestSeq;
        this.confirmed();
        return;
      case 'gap':
        // balls after our lastSeq were deleted by retention: continue from the oldest kept
        if (message.oldestSeq > this.view.feed.lastSeq + 1) {
          this.skip(message.oldestSeq - 1 - this.view.feed.lastSeq);
          this.set({ feed: { ...this.view.feed, lastSeq: message.oldestSeq - 1 } });
        }
        return;
      case 'hb':
        if (message.seq > this.view.feed.lastSeq) void this.catchUp();
        else this.confirmed();
        return;
      case 'ball':
        this.onBall(message);
        return;
    }
  }

  private onBall(ball: BallDto): void {
    if (this.catchingUp) {
      this.buffer.push(ball);
      return;
    }
    const result = applyBall(this.view.feed, ball);
    if (result.outcome === 'gap') {
      this.buffer.push(ball);
      void this.catchUp();
      return;
    }
    if (result.outcome === 'applied') {
      this.set({ feed: result.state });
      this.confirmed();
      this.deps.onApplied?.([ball]);
    }
  }

  /** Fetches every ball after lastSeq over HTTP, then applies the buffered live balls. */
  private async catchUp(): Promise<void> {
    if (this.catchingUp || this.stopped) return;
    this.catchingUp = true;
    const generation = this.generation;
    this.set({ connection: 'catching_up' });
    try {
      const page = await this.deps.fetchBalls(this.view.feed.lastSeq);
      if (generation !== this.generation) return;
      if (page.oldestSeq !== undefined && page.oldestSeq > this.view.feed.lastSeq + 1) this.skip(page.oldestSeq - 1 - this.view.feed.lastSeq);
      const fetched = applyBatch(this.view.feed, page.balls, page.oldestSeq);
      const buffered = applyBatch(fetched.state, this.buffer);
      this.buffer = [];
      this.catchingUp = false;
      this.set({ feed: buffered.state });
      this.confirmed();
      const applied = [...fetched.applied, ...buffered.applied];
      if (applied.length > 0) this.deps.onApplied?.(applied);
    } catch {
      if (generation !== this.generation) return;
      this.catchingUp = false;
      // keep the last real score, marked stale, and try again shortly
      this.set({ connection: 'stale' });
      if (this.catchUpTimer === null) {
        this.catchUpTimer = this.deps.setTimer(() => {
          this.catchUpTimer = null;
          void this.catchUp();
        }, 2000 + this.deps.random() * 1000);
      }
    }
  }

  /** A real update arrived: the score is current again (or still catching up). */
  private confirmed(): void {
    this.clearStaleTimer();
    this.set({ confirmedAt: this.deps.now(), connection: this.connectionNow() });
    // live again after a loss: the replay reached the server's latest seq, in order
    if (this.recovery && this.view.connection === 'live') {
      const { from, skipped } = this.recovery;
      this.recovery = null;
      this.set({ caughtUp: { recovered: Math.max(0, this.view.feed.lastSeq - from - skipped), missing: skipped, at: this.deps.now() } });
    }
  }

  private skip(n: number): void {
    if (this.recovery && n > 0) this.recovery.skipped += n;
  }

  private connectionNow(): Connection {
    if (this.view.offline) return 'stale';
    if (this.catchingUp || this.view.feed.lastSeq < this.replayTarget) return 'catching_up';
    if (this.socket && this.hasConnected) return 'live';
    return this.view.connection === 'stale' ? 'stale' : 'reconnecting';
  }

  private armStaleTimer(): void {
    if (this.staleTimer !== null) return;
    this.staleTimer = this.deps.setTimer(() => {
      this.staleTimer = null;
      if (this.view.connection !== 'live') this.set({ connection: 'stale' });
    }, STALE_AFTER_MS);
  }

  private clearStaleTimer(): void {
    if (this.staleTimer !== null) this.deps.clearTimer(this.staleTimer);
    this.staleTimer = null;
  }

  private clearReconnect(): void {
    if (this.reconnectTimer !== null) this.deps.clearTimer(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private dropSocket(): void {
    this.clearReconnect();
    if (this.catchUpTimer !== null) this.deps.clearTimer(this.catchUpTimer);
    this.catchUpTimer = null;
    this.clearStaleTimer();
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  private set(patch: Partial<FeedView>): void {
    this.view = { ...this.view, ...patch };
    for (const listener of this.listeners) listener(this.view);
  }
}

export type OtherMessage = { type: string } & Record<string, unknown>;

/** Server messages are checked before use: anything malformed is ignored, never applied. */
export function parseMessage(data: unknown): { kind: 'feed'; message: WsMessage } | { kind: 'other'; message: OtherMessage } | null {
  if (typeof data !== 'string') return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Record<string, unknown>;
  const int = (k: string) => Number.isInteger(m[k]);
  // the fields this client relies on are checked; the rest of a ball is shown as text only
  const feed = (ok: boolean) => (ok ? { kind: 'feed' as const, message: m as unknown as WsMessage } : null);
  switch (m.type) {
    case 'ball':
      return feed(int('seq') && int('cycle') && typeof m.score === 'object' && m.score !== null);
    case 'hello':
      return feed(int('latestSeq'));
    case 'gap':
      return feed(int('oldestSeq'));
    case 'hb':
      return feed(int('seq'));
    default:
      return typeof m.type === 'string' ? { kind: 'other', message: m as OtherMessage } : null;
  }
}

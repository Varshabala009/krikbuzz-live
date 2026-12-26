import type { WebSocket } from 'ws';
import type { BallDto } from '../api/serializeBall.js';
import { parseWsQuery } from './query.js';
import type { ReplayStore } from './store.js';

/** WebSocket close codes used here. */
export const CLOSE = {
  GOING_AWAY: 1001,
  POLICY: 1008,
  INTERNAL: 1011,
  TRY_AGAIN: 1013,
} as const;

export type ReplayStage = 'subscribed' | 'read';

export interface HubOptions {
  store: ReplayStore;
  /** ping every socket this often; terminate after two missed pongs in a row */
  pingIntervalMs?: number;
  /** send {type:"hb"} to extras sockets this often */
  hbIntervalMs?: number;
  /** a live socket further behind than this is dropped (it reconnects and replays) */
  maxBufferedBytes?: number;
  /** a replaying socket may buffer at most this many live balls */
  maxReplayBuffer?: number;
  /** inbound messages are ignored, but more than this many in one second closes the socket */
  maxInboundPerSecond?: number;
  /** test hook: runs at each stage of the replay so a test can commit balls in between */
  onReplayStage?: (stage: ReplayStage) => Promise<void>;
  log?: (message: string, error?: unknown) => void;
}

interface Pending {
  seq: number;
  text: string;
}

interface Client {
  ws: WebSocket;
  room: Room;
  extras: boolean;
  /** replaying: live balls go to `buffer`; live: they are sent straight away */
  state: 'replaying' | 'live';
  buffer: Pending[];
  /** highest seq sent; nothing at or below it is ever sent again */
  lastSent: number;
  awaitingPong: boolean;
  missedPongs: number;
  inboundWindowStart: number;
  inboundCount: number;
}

interface Room {
  clients: Set<Client>;
  /** latest committed seq this hub knows of, for hb */
  latestSeq: number;
}

const OPEN = 1; // WebSocket.OPEN

/**
 * Rooms per match. Balls arrive through publish() after their commit; each is turned into
 * text once and the same string goes to every socket in the room.
 */
export class Hub {
  private readonly store: ReplayStore;
  private readonly maxBufferedBytes: number;
  private readonly maxReplayBuffer: number;
  private readonly maxInboundPerSecond: number;
  private readonly onReplayStage: (stage: ReplayStage) => Promise<void>;
  private readonly log: (message: string, error?: unknown) => void;
  private readonly rooms = new Map<string, Room>();
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  /** how many times a ball was turned into text (tests check it is once per ball) */
  serializations = 0;
  /** reaction totals skipped for a slow socket (tests read it) */
  droppedReactions = 0;

  constructor(opts: HubOptions) {
    this.store = opts.store;
    this.maxBufferedBytes = opts.maxBufferedBytes ?? 1_048_576;
    this.maxReplayBuffer = opts.maxReplayBuffer ?? 1000;
    this.maxInboundPerSecond = opts.maxInboundPerSecond ?? 20;
    this.onReplayStage = opts.onReplayStage ?? (async () => undefined);
    this.log = opts.log ?? ((message, error) => console.error(message, error ?? ''));
    this.timers.push(setInterval(() => this.pingAll(), opts.pingIntervalMs ?? 15_000));
    this.timers.push(setInterval(() => this.heartbeatAll(), opts.hbIntervalMs ?? 15_000));
  }

  /** Called once per ball, after its commit (a DbSink listener). Never throws, never waits. */
  publish(matchId: string, ball: BallDto): void {
    const room = this.room(matchId);
    room.latestSeq = Math.max(room.latestSeq, ball.seq);
    if (room.clients.size === 0) return;
    const text = JSON.stringify({ type: 'ball', ...ball });
    this.serializations += 1;
    for (const client of room.clients) {
      if (client.state === 'replaying') {
        client.buffer.push({ seq: ball.seq, text });
        if (client.buffer.length > this.maxReplayBuffer) this.drop(client, CLOSE.TRY_AGAIN, 'replay too slow');
      } else {
        this.sendLive(client, ball.seq, text);
      }
    }
  }

  /**
   * A message for our own app only (commentary, chat): sent to live extras sockets, never to
   * the plain URL, which stays ball-only. A socket still replaying gets the stored line with
   * its ball instead.
   */
  publishExtra(matchId: string, message: { type: string } & Record<string, unknown>, opts: { dropAboveBytes?: number } = {}): void {
    const room = this.rooms.get(matchId);
    if (!room || room.clients.size === 0) return;
    const text = JSON.stringify(message);
    // droppable messages (reactions) skip any socket with more than a little queued, so a slow
    // client loses reactions long before it could fall behind on balls
    const limit = Math.min(opts.dropAboveBytes ?? this.maxBufferedBytes, this.maxBufferedBytes);
    for (const client of room.clients) {
      if (!client.extras || client.state !== 'live' || client.ws.readyState !== OPEN) continue;
      if (client.ws.bufferedAmount > limit) { if (opts.dropAboveBytes !== undefined) this.droppedReactions += 1; continue; }
      client.ws.send(text, (error) => { if (error) this.log('websocket send failed', error); });
    }
  }

  /** Runs the whole life of one socket: check, subscribe, replay, then live. */
  async handleConnection(ws: WebSocket, query: URLSearchParams): Promise<void> {
    ws.on('error', (error) => this.log('websocket error', error));
    const params = parseWsQuery(query);
    if (!params) {
      ws.close(CLOSE.POLICY, 'invalid matchId, since or extras');
      return;
    }

    let client: Client | null = null;
    try {
      if (!(await this.store.matchExists(params.matchId))) {
        ws.close(CLOSE.POLICY, 'unknown match');
        return;
      }
      if (ws.readyState !== OPEN) return;

      // 1. subscribe first: from here every committed ball is either buffered or in the read below
      const room = this.room(params.matchId);
      client = {
        ws, room, extras: params.extras, state: 'replaying', buffer: [], lastSent: 0,
        awaitingPong: false, missedPongs: 0, inboundWindowStart: 0, inboundCount: 0,
      };
      const c = client;
      room.clients.add(c);
      ws.on('close', () => room.clients.delete(c));
      ws.on('pong', () => { c.awaitingPong = false; c.missedPongs = 0; });
      ws.on('message', () => this.onInbound(c));
      await this.onReplayStage('subscribed');

      // 2. H and the balls since < seq <= H, from one snapshot
      const read = await this.store.readReplay(params.matchId, params.since);
      room.latestSeq = Math.max(room.latestSeq, read.latestSeq);
      await this.onReplayStage('read');

      // 3. extras first, then the replay in order, waiting for each send
      if (params.extras) {
        await this.sendAndWait(ws, JSON.stringify({ type: 'hello', latestSeq: read.latestSeq, oldestSeq: read.oldestSeq, cycle: read.cycle }));
        if (params.since !== null && read.oldestSeq !== null && params.since < read.oldestSeq - 1) {
          await this.sendAndWait(ws, JSON.stringify({ type: 'gap', oldestSeq: read.oldestSeq }));
        }
      }
      for (const ball of read.balls) {
        if (!(await this.sendAndWait(ws, JSON.stringify({ type: 'ball', ...ball })))) return;
        c.lastSent = ball.seq;
      }
      // with since given, everything up to H is accounted for (replayed, or already held by the client);
      // live only: nothing is, so every buffered ball is sent
      c.lastSent = params.since === null ? 0 : read.latestSeq;

      // 4. the buffered balls with seq > H, skipping any already sent; then live
      while (c.buffer.length > 0) {
        const next = c.buffer.shift();
        if (!next || next.seq <= c.lastSent) continue;
        if (!(await this.sendAndWait(ws, next.text))) return;
        c.lastSent = next.seq;
      }
      c.state = 'live';
    } catch (error) {
      this.log('websocket replay failed', error);
      if (client) client.room.clients.delete(client);
      if (ws.readyState === OPEN) ws.close(CLOSE.INTERNAL, 'replay failed');
    }
  }

  clientCount(matchId?: string): number {
    if (matchId !== undefined) return this.rooms.get(matchId)?.clients.size ?? 0;
    let n = 0;
    for (const room of this.rooms.values()) n += room.clients.size;
    return n;
  }

  /** Stops the timers and closes every socket (1001), terminating any that do not close within 1 s. */
  async close(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    const sockets = [...this.rooms.values()].flatMap((r) => [...r.clients].map((c) => c.ws));
    await Promise.all(sockets.map((ws) => new Promise<void>((resolve) => {
      if (ws.readyState > OPEN) return resolve();
      const timer = setTimeout(() => { ws.terminate(); resolve(); }, 1000);
      ws.once('close', () => { clearTimeout(timer); resolve(); });
      ws.close(CLOSE.GOING_AWAY, 'server shutting down');
    })));
    this.rooms.clear();
  }

  private room(matchId: string): Room {
    let room = this.rooms.get(matchId);
    if (!room) {
      room = { clients: new Set(), latestSeq: 0 };
      this.rooms.set(matchId, room);
    }
    return room;
  }

  private sendLive(client: Client, seq: number, text: string): void {
    if (seq <= client.lastSent) return; // never twice, never backwards
    if (client.ws.readyState !== OPEN) return;
    if (client.ws.bufferedAmount > this.maxBufferedBytes) {
      this.drop(client, null, 'too far behind');
      return;
    }
    client.ws.send(text, (error) => { if (error) this.log('websocket send failed', error); });
    client.lastSent = seq;
  }

  /** Resolves true once written to the socket, false if the socket is closed or failed. */
  private sendAndWait(ws: WebSocket, text: string): Promise<boolean> {
    return new Promise((resolve) => {
      if (ws.readyState !== OPEN) return resolve(false);
      ws.send(text, (error) => resolve(!error));
    });
  }

  /** Inbound messages are ignored (the socket is read-only); only a flood is closed. */
  private onInbound(client: Client): void {
    const now = Date.now();
    if (now - client.inboundWindowStart >= 1000) {
      client.inboundWindowStart = now;
      client.inboundCount = 0;
    }
    client.inboundCount += 1;
    if (client.inboundCount > this.maxInboundPerSecond) this.drop(client, CLOSE.POLICY, 'too many messages');
  }

  /** code null: terminate at once (the socket is not reading, so a close frame would not get through). */
  private drop(client: Client, code: number | null, reason: string): void {
    client.room.clients.delete(client);
    this.log(`websocket dropped: ${reason}`);
    if (code === null) client.ws.terminate();
    else client.ws.close(code, reason);
  }

  private pingAll(): void {
    for (const room of this.rooms.values()) {
      for (const client of room.clients) {
        if (client.awaitingPong) {
          client.missedPongs += 1;
          if (client.missedPongs >= 2) {
            this.drop(client, null, 'two missed pongs');
            continue;
          }
        }
        client.awaitingPong = true;
        if (client.ws.readyState === OPEN) client.ws.ping();
      }
    }
  }

  private heartbeatAll(): void {
    for (const room of this.rooms.values()) {
      const text = JSON.stringify({ type: 'hb', seq: room.latestSeq });
      for (const client of room.clients) {
        if (client.extras && client.state === 'live' && client.ws.readyState === OPEN) {
          client.ws.send(text, (error) => { if (error) this.log('websocket hb failed', error); });
        }
      }
    }
  }
}

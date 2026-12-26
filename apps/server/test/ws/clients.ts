import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import net from 'node:net';
import WebSocket from 'ws';
import type { ClientOptions } from 'ws';

// Test clients for the hub. Messages are kept in arrival order.

export interface Message {
  type: string;
  seq?: number;
  [key: string]: unknown;
}

export class TestClient {
  readonly ws: WebSocket;
  readonly messages: Message[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private waiters: (() => void)[] = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (data) => {
      this.messages.push(JSON.parse(String(data)) as Message);
      this.notify();
    });
    this.closed = new Promise((resolve) => {
      ws.on('close', (code, reason) => {
        resolve({ code, reason: String(reason) });
        this.notify();
      });
    });
    ws.on('error', () => undefined);
  }

  /** Resolves once the handshake is done (the hub may still be replaying). */
  static async open(url: string, options?: ClientOptions): Promise<TestClient> {
    const client = new TestClient(new WebSocket(url, options));
    await once(client.ws, 'open');
    return client;
  }

  balls(): Message[] {
    return this.messages.filter((m) => m.type === 'ball');
  }

  seqs(): number[] {
    return this.balls().map((m) => m.seq ?? -1);
  }

  /** Waits until `done()` is true, re-checking on every message; fails after timeoutMs. */
  async waitFor(done: () => boolean, what: string, timeoutMs = 4000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!done()) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timed out waiting for ${what}; got seqs ${JSON.stringify(this.seqs())}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, 50));
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
    }
  }

  waitForSeq(seq: number, timeoutMs?: number): Promise<void> {
    return this.waitFor(() => this.seqs().includes(seq), `seq ${seq}`, timeoutMs);
  }

  close(): void {
    this.ws.terminate();
  }

  private notify(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w();
  }
}

/** 1..n */
export const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A raw TCP client that completes the WebSocket handshake and then does nothing: it never
 * answers a ping. With `stall`, it also stops reading, so the server's send buffer fills.
 */
export async function rawSocket(port: number, path: string, { stall }: { stall: boolean }): Promise<net.Socket> {
  const socket = net.connect(port, '127.0.0.1');
  socket.on('error', () => undefined);
  await once(socket, 'connect');
  socket.write(
    `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
    `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
  );
  const [chunk] = (await once(socket, 'data')) as [Buffer];
  if (!chunk.toString().startsWith('HTTP/1.1 101')) throw new Error(`handshake failed: ${chunk.toString()}`);
  if (stall) socket.pause();
  else socket.on('data', () => undefined); // read and discard, never reply
  return socket;
}

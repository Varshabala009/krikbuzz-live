import { ballsSince, baseUrlArg, intArg, latestSeq, parseArgs, sleep, waitUntil, wsUrl } from './lib/common.js';
import type { Ball } from './lib/common.js';
import { spawnServer } from './lib/spawnServer.js';
import type { SpawnedServer } from './lib/spawnServer.js';

// Usage:
//   node scripts/dist/reconnect-test.js --mode reconnect (--url http(s)://host or ws(s)://host | --spawn) [--match demo]
//   node scripts/dist/reconnect-test.js --mode kill [--interval 500]
//
// reconnect: receive a few balls, disconnect, let more be committed, reconnect with
//            since=<last seq>, and check the sequence is continuous with no duplicates.
// kill:      starts its own server, hard-kills it mid-stream, restarts it, and checks the
//            client (which keeps reconnecting with since=<last seq>) recovers every ball.
// Both compare every received ball with GET /balls. Exit 1 on any failure.

/** One socket that collects ball messages in arrival order. */
function connect(url: string, onBall: (ball: Ball) => void): { socket: WebSocket; closed: Promise<void> } {
  const socket = new WebSocket(url);
  socket.onmessage = (event: MessageEvent) => {
    const msg = JSON.parse(String(event.data)) as Ball;
    if (msg.type === 'ball') onBall(msg);
  };
  // Node's built-in client fires only 'error' (no 'close') when it cannot connect at all, as
  // while the server is down, so either event ends this connection
  const closed = new Promise<void>((resolve) => {
    socket.onclose = () => resolve();
    socket.onerror = () => resolve();
  });
  return { socket, closed };
}

/** Checks continuity and duplicates, and that each ball equals the stored one. Returns the failures. */
async function verify(baseUrl: string, matchId: string, received: Ball[]): Promise<string[]> {
  const failures: string[] = [];
  const seqs = received.map((b) => b.seq);
  const first = seqs[0];
  if (first === undefined) return ['no ball received'];
  const dupes = seqs.length - new Set(seqs).size;
  if (dupes > 0) failures.push(`${dupes} duplicate balls`);
  seqs.forEach((seq, i) => { if (seq !== first + i) failures.push(`position ${i}: expected seq ${first + i}, got ${seq}`); });

  const stored = (await ballsSince(baseUrl, matchId, first - 1)).filter((b) => b.seq <= (seqs.at(-1) ?? 0));
  if (stored.length !== received.length) failures.push(`stored ${stored.length} balls in that range, received ${received.length}`);
  received.forEach((ball, i) => {
    const { type: _type, ...dto } = ball;
    if (JSON.stringify(dto) !== JSON.stringify(stored[i])) failures.push(`seq ${ball.seq} differs from GET /balls`);
  });
  console.log(`received seq ${first}..${seqs.at(-1)} (${seqs.length} balls), duplicates ${dupes}, compared with GET /balls: ${stored.length} stored`);
  return failures;
}

async function reconnectMode(baseUrl: string, matchId: string): Promise<string[]> {
  const received: Ball[] = [];
  const start = await latestSeq(baseUrl, matchId);
  const q = (since: number) => wsUrl(baseUrl, `matchId=${encodeURIComponent(matchId)}&since=${since}`);

  const first = connect(q(start), (b) => received.push(b));
  await waitUntil(() => received.length >= 3, '3 balls', 30_000);
  first.socket.close();
  await first.closed;
  const last = received.at(-1)?.seq ?? start;
  console.log(`connection 1: since=${start}, got ${received.map((b) => b.seq).join(',')}; disconnected at seq ${last}`);

  await waitUntil(async () => (await latestSeq(baseUrl, matchId)) >= last + 4, '4 more committed balls', 60_000);
  const missedUpTo = await latestSeq(baseUrl, matchId);
  console.log(`while away: seq ${last + 1}..${missedUpTo} committed`);

  const before = received.length;
  const second = connect(q(last), (b) => received.push(b));
  await waitUntil(() => (received.at(-1)?.seq ?? 0) >= missedUpTo + 3, 'replay plus 3 live balls', 60_000);
  second.socket.close();
  await second.closed;
  console.log(`connection 2: since=${last}, got ${received.slice(before).map((b) => b.seq).join(',')}`);
  return verify(baseUrl, matchId, received);
}

async function killMode(server: SpawnedServer, matchId: string): Promise<string[]> {
  const { baseUrl } = server;
  const received: Ball[] = [];
  let stopped = false;
  let reconnects = 0;
  const lastSeq = () => received.at(-1)?.seq ?? 0;

  // a client that never gives up: on every close it reconnects with since=<last seq>, with backoff and jitter
  let socket: WebSocket | null = null;
  const loop = (async () => {
    let attempt = 0;
    while (!stopped) {
      const conn = connect(wsUrl(baseUrl, `matchId=${matchId}&since=${lastSeq()}`), (b) => { received.push(b); attempt = 0; });
      socket = conn.socket;
      await conn.closed;
      if (stopped) break;
      reconnects += 1;
      attempt += 1;
      await sleep(Math.min(2000, 100 * 2 ** attempt) + Math.random() * 100);
    }
  })();
  await waitUntil(() => received.length >= 5, '5 balls', 30_000);
  const killedAt = lastSeq();
  await server.kill();
  console.log(`server hard-killed after the client had seq ${killedAt}`);
  await sleep(1500); // the feed is down; the client keeps retrying
  await server.restart();
  console.log('server restarted on the same schema');

  await waitUntil(() => lastSeq() >= killedAt + 6, '6 balls after the restart', 60_000);
  stopped = true;
  (socket as WebSocket | null)?.close();
  await loop;
  console.log(`client reconnected ${reconnects} time(s)`);
  return verify(baseUrl, matchId, received);
}

async function main(): Promise<number> {
  const args = parseArgs();
  const mode = args.get('mode');
  const matchId = args.get('match') ?? 'demo';
  const intervalMs = intArg(args, 'interval', 500);
  let server: SpawnedServer | null = null;
  try {
    let failures: string[];
    if (mode === 'reconnect') {
      let baseUrl = args.get('url');
      if (args.has('spawn')) {
        server = await spawnServer({ intervalMs });
        baseUrl = server.baseUrl;
        console.log(`spawned server ${baseUrl} on a temporary schema, a ball every ${intervalMs} ms`);
      }
      if (!baseUrl) throw new Error('give --url https://host (or http://, ws://, wss://) or --spawn');
      failures = await reconnectMode(baseUrlArg(baseUrl), matchId);
    } else if (mode === 'kill') {
      server = await spawnServer({ intervalMs });
      console.log(`spawned server ${server.baseUrl} on a temporary schema, a ball every ${intervalMs} ms`);
      failures = await killMode(server, matchId);
    } else {
      throw new Error('give --mode reconnect or --mode kill');
    }
    for (const f of failures) console.log(`FAIL: ${f}`);
    console.log(failures.length === 0 ? 'RESULT: PASS (continuous, no duplicates, matches GET /balls)' : 'RESULT: FAIL');
    return failures.length === 0 ? 0 : 1;
  } finally {
    await server?.cleanup();
  }
}

main().then((code) => process.exit(code), (error: unknown) => {
  console.error('reconnect-test error:', error instanceof Error ? error.message : error);
  process.exit(1);
});

import { baseUrlArg, intArg, latestSeq, parseArgs, sleep, waitUntil, wsUrl } from './lib/common.js';
import type { Ball } from './lib/common.js';
import { spawnServer } from './lib/spawnServer.js';
import type { SpawnedServer } from './lib/spawnServer.js';

// Usage: node scripts/dist/loadtest.js (--url http(s)://host or ws(s)://host | --spawn [--interval 2500])
//        [--clients 50] [--seconds 60] [--match demo]
//
// Opens N clients with since=<latest>, runs for D seconds, and for every ball and client
// records receive time minus committedAt. Latency compares this machine's clock with the
// server's; the spread (last client minus first client to receive a ball, both on this
// machine's clock) is independent of clock differences. Exit 1 if any ball is missing,
// duplicated or out of order, if no ball arrived, or if p95 latency is over 1000 ms.

interface ClientRecord {
  received: Map<number, number>; // seq -> first receive time
  duplicates: number;
  outOfOrder: number;
  otherMessages: number;
  lastSeq: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? NaN;
}

const fmt = (ms: number) => `${Math.round(ms)} ms`;

async function main(): Promise<number> {
  const args = parseArgs();
  const clients = intArg(args, 'clients', 50);
  const seconds = intArg(args, 'seconds', 60);
  const matchId = args.get('match') ?? 'demo';

  let server: SpawnedServer | null = null;
  let baseUrl = args.get('url');
  if (args.has('spawn')) {
    const intervalMs = intArg(args, 'interval', 2500);
    server = await spawnServer({ intervalMs });
    baseUrl = server.baseUrl;
    console.log(`spawned server ${baseUrl} on a temporary schema, a ball every ${intervalMs} ms`);
  }
  if (!baseUrl) throw new Error('give --url https://host (or http://, ws://, wss://) or --spawn');
  baseUrl = baseUrlArg(baseUrl);

  try {
    const since = await latestSeq(baseUrl, matchId);
    const url = wsUrl(baseUrl, `matchId=${encodeURIComponent(matchId)}&since=${since}`);
    const records: ClientRecord[] = [];
    const latencies: { seq: number; ms: number }[] = [];
    const sockets: WebSocket[] = [];

    for (let i = 0; i < clients; i++) {
      const rec: ClientRecord = { received: new Map(), duplicates: 0, outOfOrder: 0, otherMessages: 0, lastSeq: since };
      records.push(rec);
      const ws = new WebSocket(url);
      sockets.push(ws);
      ws.onmessage = (event: MessageEvent) => {
        const now = Date.now();
        const msg = JSON.parse(String(event.data)) as Ball | { type: string };
        if (msg.type !== 'ball') { rec.otherMessages += 1; return; }
        const ball = msg as Ball;
        if (rec.received.has(ball.seq)) { rec.duplicates += 1; return; }
        if (ball.seq <= rec.lastSeq) rec.outOfOrder += 1;
        rec.lastSeq = Math.max(rec.lastSeq, ball.seq);
        rec.received.set(ball.seq, now);
        latencies.push({ seq: ball.seq, ms: now - ball.committedAt });
      };
    }
    await waitUntil(() => sockets.every((s) => s.readyState === WebSocket.OPEN), `${clients} connections`, 15_000);
    // only balls committed after every client was connected count for latency
    const liveFrom = await latestSeq(baseUrl, matchId);
    console.log(`${clients} clients connected with since=${since}; running ${seconds} s`);

    await sleep(seconds * 1000);
    const last = await latestSeq(baseUrl, matchId);
    await sleep(3000); // let the last ball arrive everywhere
    const stillOpen = sockets.filter((s) => s.readyState === WebSocket.OPEN).length;
    for (const s of sockets) s.close();

    // report
    const expected: number[] = [];
    for (let seq = since + 1; seq <= last; seq++) expected.push(seq);
    let failed = false;
    console.log(`\nballs expected (seq ${since + 1}..${last}): ${expected.length}`);
    if (expected.length === 0) {
      console.log('FAIL: no ball was committed during the run');
      failed = true;
    }

    let totalMissing = 0;
    let totalDup = 0;
    let totalOrder = 0;
    console.log('\nclient  received  missing  duplicates  out-of-order  other-msgs');
    records.forEach((rec, i) => {
      const missing = expected.filter((seq) => !rec.received.has(seq)).length;
      totalMissing += missing;
      totalDup += rec.duplicates;
      totalOrder += rec.outOfOrder;
      const seen = expected.filter((seq) => rec.received.has(seq)).length;
      console.log(`${String(i + 1).padStart(6)}  ${String(seen).padStart(8)}  ${String(missing).padStart(7)}  ${String(rec.duplicates).padStart(10)}  ${String(rec.outOfOrder).padStart(12)}  ${String(rec.otherMessages).padStart(10)}`);
    });
    console.log(`totals: missing ${totalMissing}, duplicates ${totalDup}, out of order ${totalOrder}; sockets still open at the end ${stillOpen}/${clients}`);

    const live = latencies.filter((l) => l.seq > liveFrom && l.seq <= last).map((l) => l.ms).sort((a, b) => a - b);
    const p95 = percentile(live, 95);
    console.log(`\nlatency, receive time minus committedAt (${live.length} deliveries of balls ${liveFrom + 1}..${last}):`);
    console.log(`  p50 ${fmt(percentile(live, 50))}  p95 ${fmt(p95)}  p99 ${fmt(percentile(live, 99))}  max ${fmt(live.at(-1) ?? NaN)}`);

    const spreads: number[] = [];
    for (let seq = liveFrom + 1; seq <= last; seq++) {
      const times = records.map((r) => r.received.get(seq)).filter((t): t is number => t !== undefined);
      if (times.length > 0) spreads.push(Math.max(...times) - Math.min(...times));
    }
    spreads.sort((a, b) => a - b);
    console.log(`spread per ball, last client minus first client (clock-independent, ${spreads.length} balls):`);
    console.log(`  p50 ${fmt(percentile(spreads, 50))}  p95 ${fmt(percentile(spreads, 95))}  max ${fmt(spreads.at(-1) ?? NaN)}`);

    if (totalMissing > 0 || totalDup > 0 || totalOrder > 0) { console.log('FAIL: missing, duplicate or out-of-order balls'); failed = true; }
    if (!(p95 <= 1000)) { console.log('FAIL: p95 latency is over 1000 ms (or no live ball was measured)'); failed = true; }
    console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
    return failed ? 1 : 0;
  } finally {
    await server?.cleanup();
  }
}

main().then((code) => process.exit(code), (error: unknown) => {
  console.error('loadtest error:', error instanceof Error ? error.message : error);
  process.exit(1);
});

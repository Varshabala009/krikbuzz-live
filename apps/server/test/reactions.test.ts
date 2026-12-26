import { MAX_TAPS_PER_REQUEST, REACTION_REQUESTS_PER_MINUTE, REACTIONS } from '@krikbuzz/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer } from '../src/start.js';
import type { Started } from '../src/start.js';
import { freshDatabase, TEST_DATABASE_URL } from './db/testDb.js';
import type { TestDatabase } from './db/testDb.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from './timeouts.js';
import { TEST_JWT_SECRET } from './auth/secrets.js';

const describeDb = describe.skipIf(!TEST_DATABASE_URL);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const URL = '/api/matches/demo/reactions';

describeDb('live reactions', { timeout: 60_000 }, () => {
  let db: TestDatabase | undefined;
  let started: Started | undefined;
  afterEach(async () => {
    await started?.stop();
    started = undefined;
    await db?.drop();
    db = undefined;
  });

  async function boot(simMs: string | null = '500') {
    db = await freshDatabase();
    started = await startServer({ DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, ...(simMs === null ? { SIM_ENABLED: 'false' } : { SIM_INTERVAL_MS: simMs }) });
    await started.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = started.app.server.address() as { port: number };
    const { WebSocket } = await import('ws');
    const open = (query: string) => new Promise<{ ws: InstanceType<typeof WebSocket>; got: Record<string, unknown>[]; at: number[] }>((resolve) => {
      const got: Record<string, unknown>[] = [];
      const at: number[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo${query}`);
      ws.on('message', (d) => { got.push(JSON.parse(String(d))); at.push(Date.now()); });
      ws.on('open', () => resolve({ ws, got, at }));
    });
    const react = (reactions: unknown, ip = '10.0.0.1', headers: Record<string, string> = {}) =>
      started!.app.inject({ method: 'POST', url: URL, payload: { reactions }, remoteAddress: ip, headers });
    return { open, react };
  }
  const totals = (got: Record<string, unknown>[]) => {
    const sum: Record<string, number> = {};
    for (const m of got) if (m.type === 'reactions') for (const [e, n] of Object.entries(m.counts as Record<string, number>)) sum[e] = (sum[e] ?? 0) + n;
    return sum;
  };

  it('two clients see each other\'s taps; plain /ws still gets only balls; nothing is replayed', async () => {
    const s = await boot();
    const a = await s.open('&extras=1');
    const b = await s.open('&extras=1');
    const plain = await s.open('');
    expect((await s.react({ '🔥': 2 }, '10.0.0.1')).statusCode).toBe(202);
    expect((await s.react({ '👏': 1, '❤️': 3 }, '10.0.0.2')).statusCode).toBe(202);
    await wait(1600);
    for (const c of [a, b]) expect(totals(c.got)).toEqual({ '🔥': 2, '👏': 1, '❤️': 3 });
    // at most one total a second, and only when there were taps
    const msgs = a.got.filter((m) => m.type === 'reactions');
    expect(msgs.length).toBeGreaterThanOrEqual(1);
    expect(msgs.length).toBeLessThanOrEqual(2);
    expect(new Set(plain.got.map((m) => m.type))).toEqual(new Set(['ball']));
    // a client that connects (or reconnects from 0) later gets no old reactions
    const late = await s.open('&extras=1&since=0');
    await wait(1500);
    expect(late.got.some((m) => m.type === 'reactions')).toBe(false);
    for (const c of [a, b, plain, late]) c.ws.close();
  });

  it('accepts every listed emoji and refuses anything else, and caps taps per request', async () => {
    const s = await boot(null);
    expect(REACTIONS).toHaveLength(48);
    for (const [i, emoji] of REACTIONS.entries()) {
      const res = await s.react({ [emoji]: 1 }, `10.1.0.${i}`);
      expect(res.statusCode, emoji).toBe(202);
    }
    for (const bad of [{ '🍕': 1 }, { '❤': 1 }, { a: 1 }, { '<script>': 1 }, { '🔥': 0 }, { '🔥': 1.5 }, { '🔥': MAX_TAPS_PER_REQUEST + 1 }, {}]) {
      expect((await s.react(bad, '10.2.0.1')).statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect((await s.react({ '🔥': 6, '👏': 5 }, '10.2.0.2')).json().error.code).toBe('TOO_MANY_TAPS');
    expect((await started!.app.inject({ method: 'POST', url: '/api/matches/nope/reactions', payload: { reactions: { '🔥': 1 } } })).statusCode).toBe(404);
  });

  it(`limits each IP to ${REACTION_REQUESTS_PER_MINUTE} requests a minute; another IP has its own bucket`, async () => {
    const s = await boot(null);
    for (let i = 0; i < REACTION_REQUESTS_PER_MINUTE; i++) expect((await s.react({ '🔥': 1 }, '10.3.0.1')).statusCode).toBe(202);
    const over = await s.react({ '🔥': 1 }, '10.3.0.1');
    expect(over.statusCode).toBe(429);
    expect((await s.react({ '🔥': 1 }, '10.3.0.2')).statusCode).toBe(202);
  });

  it('with 50 clients reacting, every ball still arrives in order within 1 second', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, async () => {
    const s = await boot('500');
    const clients = await Promise.all(Array.from({ length: 50 }, () => s.open('&extras=1')));
    let reacting = true;
    const tapper = (async () => {
      let n = 0;
      while (reacting) {
        await Promise.all(clients.map((_, i) => s.react({ [REACTIONS[(n + i) % 48]!]: 1 + (i % 5) }, `10.4.${i}.${n % 250}`)));
        n++;
        await wait(50);
      }
    })();
    await wait(4000);
    reacting = false;
    await tapper;
    await wait(400);
    for (const c of clients) {
      const balls = c.got.map((m, i) => ({ m, at: c.at[i]! })).filter((x) => x.m.type === 'ball');
      expect(balls.length).toBeGreaterThan(5);
      const seqs = balls.map((x) => x.m.seq as number);
      for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBe(seqs[i - 1]! + 1);
      for (const x of balls) expect(x.at - Number(x.m.committedAt)).toBeLessThan(1000);
      expect(c.got.some((m) => m.type === 'reactions')).toBe(true);
      c.ws.close();
    }
  });
});

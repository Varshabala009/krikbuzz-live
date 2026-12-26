import { afterEach, describe, expect, it } from 'vitest';
import { startServer } from '../src/start.js';
import type { Started } from '../src/start.js';
import { TEST_JWT_SECRET } from './auth/secrets.js';
import { freshDatabase, TEST_DATABASE_URL } from './db/testDb.js';
import type { TestDatabase } from './db/testDb.js';
import { REAL_TIME_TEST_TIMEOUT_MS } from './timeouts.js';

// Needs PostgreSQL: skipped (and reported as skipped) without TEST_DATABASE_URL.
const describeDb = describe.skipIf(!TEST_DATABASE_URL);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describeDb('startServer', { timeout: REAL_TIME_TEST_TIMEOUT_MS }, () => {
  let db: TestDatabase | undefined;
  let started: Started | undefined;
  afterEach(async () => {
    await started?.stop();
    started = undefined;
    await db?.drop();
    db = undefined;
  });

  const count = async () => (await db?.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM balls'))?.rows[0]?.n;

  it('runs the migrations at startup and does not simulate when SIM_ENABLED=false', async () => {
    db = await freshDatabase({ migrated: false });
    started = await startServer({ DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, SIM_ENABLED: 'false', SIM_INTERVAL_MS: '500' });

    const { rows } = await db.pool.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations');
    expect(rows[0]?.n).toBe(7);
    expect(started.simulator).toBeNull();
    await wait(1200);
    expect(await count()).toBe(0);

    const health = await started.app.inject({ method: 'GET', url: '/api/health' });
    expect(health.json()).toEqual({ status: 'ok' });
  });

  it('starts the simulator when SIM_ENABLED is true, and stop() ends it', async () => {
    db = await freshDatabase();
    started = await startServer({ DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, MIGRATE_ON_START: 'false', SIM_INTERVAL_MS: '500' });
    await wait(1300);
    const played = await count();
    expect(played).toBeGreaterThanOrEqual(2);

    await started.stop();
    started = undefined;
    const afterStop = await count();
    await wait(1000);
    expect(await count()).toBe(afterStop);
  });

  it('extras commentary carries the live totals after its ball; the plain /ws still sends only balls', async () => {
    db = await freshDatabase();
    started = await startServer({ DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, MIGRATE_ON_START: 'false', SIM_INTERVAL_MS: '500' });
    await started.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = started.app.server.address() as { port: number };
    const { WebSocket } = await import('ws');
    const collect = (query: string) => {
      const got: { type: string; seq?: number; live?: { seq: number } }[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo${query}`);
      ws.on('message', (d) => got.push(JSON.parse(String(d))));
      return { got, ws };
    };
    const plain = collect('');
    const extras = collect('&extras=1');
    await wait(2500);
    plain.ws.close();
    extras.ws.close();

    expect(new Set(plain.got.map((m) => m.type))).toEqual(new Set(['ball']));
    const lines = extras.got.filter((m) => m.type === 'commentary');
    expect(lines.length).toBeGreaterThan(0);
    for (const m of lines) expect(m.live?.seq).toBe(m.seq);
  });

  it('the match endpoint reports the real number of open connections as "watching"; sockets get no new message', async () => {
    db = await freshDatabase();
    started = await startServer({ DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, MIGRATE_ON_START: 'false', SIM_INTERVAL_MS: '500' });
    await started.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = started.app.server.address() as { port: number };
    const watching = async () => (await started!.app.inject({ method: 'GET', url: '/api/matches/demo' })).json().watching;
    expect(await watching()).toBe(0);
    const { WebSocket } = await import('ws');
    const open = (q: string) => new Promise<{ ws: InstanceType<typeof WebSocket>; types: Set<string> }>((resolve) => {
      const types = new Set<string>();
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo${q}`);
      ws.on('message', (d) => types.add(JSON.parse(String(d)).type));
      ws.on('open', () => resolve({ ws, types }));
    });
    const a = await open('');
    const b = await open('&extras=1');
    await wait(200);
    expect(await watching()).toBe(2);
    a.ws.close();
    await wait(300);
    expect(await watching()).toBe(1);
    await wait(1200);
    b.ws.close();
    expect([...a.types].every((t) => t === 'ball')).toBe(true);
    expect([...b.types].every((t) => ['ball', 'hello', 'gap', 'hb', 'commentary', 'chat'].includes(t))).toBe(true);
    // an unknown match is still 404, with no count
    expect((await started.app.inject({ method: 'GET', url: '/api/matches/nope' })).statusCode).toBe(404);
  });

  it('resumes from the stored balls after a restart', async () => {
    db = await freshDatabase();
    const env = { DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, MIGRATE_ON_START: 'false', SIM_INTERVAL_MS: '500' };
    started = await startServer(env);
    await wait(1300);
    await started.stop();

    started = await startServer(env);
    await wait(1300);
    await started.stop();
    started = undefined;

    const { rows } = await db.pool.query<{ seq: number; script_index: number }>('SELECT seq, script_index FROM balls ORDER BY seq');
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.map((r) => r.seq)).toEqual(rows.map((_, i) => i + 1));
    expect(rows.map((r) => r.script_index)).toEqual(rows.map((_, i) => i));
  });

  it('refuses to start when a migration check fails', async () => {
    db = await freshDatabase();
    await db.pool.query("INSERT INTO schema_migrations (filename, checksum) VALUES ('9999_gone.sql', 'x')");
    await expect(startServer({ DATABASE_URL: db.url, JWT_SECRET: TEST_JWT_SECRET, SIM_ENABLED: 'false' })).rejects.toMatchObject({ code: 'MISSING_FILE' });
  });

  it('refuses to start with an invalid environment', async () => {
    await expect(startServer({ DATABASE_URL: 'not-a-url' })).rejects.toThrow(/DATABASE_URL/);
  });
});

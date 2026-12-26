import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import pg from 'pg';
import { ROOT, sleep } from './common.js';

export interface SpawnedServer {
  baseUrl: string;
  /** hard kill (TerminateProcess on Windows, SIGKILL elsewhere): no clean shutdown */
  kill(): Promise<void>;
  /** starts the server again on the same schema and port */
  restart(): Promise<void>;
  /** kills the server if running and drops its schema */
  cleanup(): Promise<void>;
}

async function freePort(): Promise<number> {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as net.AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/**
 * Starts the built server (apps/server/dist) as a child process on a temporary schema in
 * TEST_DATABASE_URL, so real data is never touched. Below 500 ms between balls (the
 * SIM_INTERVAL_MS minimum) it runs the script-only stress-server entry instead.
 */
export async function spawnServer({ intervalMs }: { intervalMs: number }): Promise<SpawnedServer> {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl?.startsWith('postgres')) throw new Error('--spawn needs TEST_DATABASE_URL (a postgres:// URL) in the environment or .env');

  // generated here, never from input, so it is safe to put into SQL as an identifier
  const schema = `kb_script_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const admin = new pg.Client({ connectionString: testUrl });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  const sep = testUrl.includes('?') ? '&' : '?';
  const databaseUrl = `${testUrl}${sep}options=${encodeURIComponent(`-c search_path=${schema}`)}`;

  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const stress = intervalMs < 500;
  const entry = `${ROOT}apps/server/dist/${stress ? 'stress-server.js' : 'server.js'}`;
  const env = {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    DATABASE_URL: databaseUrl,
    SIM_ENABLED: 'true',
    SIM_DEV_CONTROLS: 'false',
    MIGRATE_ON_START: 'true',
    // a throwaway secret per run: the scripts never sign in, but the server needs one to start
    JWT_SECRET: randomBytes(32).toString('hex'),
    ...(stress ? { STRESS_INTERVAL_MS: String(intervalMs) } : { SIM_INTERVAL_MS: String(intervalMs) }),
  };

  let child: ChildProcess | null = null;

  async function start(): Promise<void> {
    const proc = spawn(process.execPath, [entry], { env, stdio: ['ignore', 'ignore', 'inherit'] });
    child = proc;
    let exited = false;
    proc.once('exit', () => { exited = true; });
    const deadline = Date.now() + 20_000;
    for (;;) {
      if (exited) throw new Error('server exited during startup (see its output above)');
      if (Date.now() > deadline) throw new Error('server did not answer /api/health within 20 s');
      try {
        if ((await fetch(`${baseUrl}/api/health`)).ok) return;
      } catch {
        // not listening yet
      }
      await sleep(100);
    }
  }

  async function kill(): Promise<void> {
    const proc = child;
    child = null;
    if (!proc || proc.exitCode !== null) return;
    const exited = once(proc, 'exit');
    proc.kill('SIGKILL');
    await exited;
  }

  await start();
  return {
    baseUrl,
    kill,
    restart: start,
    async cleanup() {
      await kill();
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    },
  };
}

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { buildApp } from '../../src/app.js';
import type { AppOptions } from '../../src/app.js';
import type { Limits } from '../../src/api/rateLimits.js';
import { seedAdmin } from '../../src/services/auth.js';
import type { SimulatorFor } from '../../src/services/simulate.js';
import { freshDatabase } from '../db/testDb.js';
import type { TestDatabase } from '../db/testDb.js';
import { TEST_JWT_SECRET } from './secrets.js';

export { TEST_JWT_SECRET };

export interface AuthTestApp {
  db: TestDatabase;
  app: FastifyInstance;
  close(): Promise<void>;
}

/**
 * One migrated schema per test file, emptied before every test. Migrating takes a
 * database-wide advisory lock (~250 ms), so a schema per test made every database test in
 * the run wait in one queue; one per file keeps that queue short. Call inside a describe.
 */
export function sharedAuthDatabase(): () => TestDatabase {
  let db: TestDatabase | undefined;
  beforeAll(async () => { db = await freshDatabase(); });
  beforeEach(async () => {
    // CASCADE also empties the tables that point at these (predictions, chat, points, commentary)
    await db!.pool.query('TRUNCATE users, balls, overs, sim_state RESTART IDENTITY CASCADE');
  });
  afterAll(async () => { await db?.drop(); });
  return () => {
    if (!db) throw new Error('sharedAuthDatabase: the database is not ready yet');
    return db;
  };
}

/** An app with the auth and simulate routes on the given database, on inject() only. */
export async function authApp(db: TestDatabase, opts: {
  limits?: Partial<Limits>;
  now?: () => Date;
  simulatorFor?: SimulatorFor;
  trustProxy?: false | number;
  logger?: AppOptions['logger'];
  ai?: AppOptions['ai'];
  onChat?: AppOptions['onChat'];
  moderationTiming?: AppOptions['moderationTiming'];
} = {}): Promise<AuthTestApp> {
  const app = await buildApp({
    pool: db.pool,
    auth: { secret: TEST_JWT_SECRET, ...(opts.limits ? { limits: opts.limits } : {}), ...(opts.now ? { now: opts.now } : {}) },
    ...(opts.simulatorFor ? { simulatorFor: opts.simulatorFor } : {}),
    ...(opts.trustProxy !== undefined ? { trustProxy: opts.trustProxy } : {}),
    ...(opts.logger !== undefined ? { logger: opts.logger } : {}),
    ...(opts.ai ? { ai: opts.ai } : {}),
    ...(opts.onChat ? { onChat: opts.onChat } : {}),
    ...(opts.moderationTiming ? { moderationTiming: opts.moderationTiming } : {}),
  });
  return {
    db,
    app,
    async close() {
      await app.close();
    },
  };
}

export const FAN_PASSWORD = 'correct horse battery';
export const ADMIN = { email: 'admin@example.com', password: 'admin password 123', name: 'Admin' };

export const signupBody = (n: number | string) => ({ email: `fan${n}@example.com`, password: FAN_PASSWORD, name: `Fan ${n}` });

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

export function post(app: FastifyInstance, url: string, payload?: unknown, headers: Record<string, string> = {}) {
  return app.inject({ method: 'POST', url, headers, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });
}

/** Signs up a fan and returns the token and user from the response. */
export async function signupFan(app: FastifyInstance, n: number | string = 1): Promise<{ token: string; user: { id: number; email: string; role: string } }> {
  const res = await post(app, '/api/auth/signup', signupBody(n));
  if (res.statusCode !== 201) throw new Error(`signup failed: ${res.statusCode} ${res.body}`);
  return res.json();
}

/** Seeds the admin straight into the database and logs in as it. */
export async function adminToken(t: AuthTestApp): Promise<string> {
  await seedAdmin(t.db.pool, ADMIN);
  const res = await post(t.app, '/api/auth/login', { email: ADMIN.email, password: ADMIN.password });
  if (res.statusCode !== 200) throw new Error(`admin login failed: ${res.statusCode}`);
  return (res.json() as { token: string }).token;
}

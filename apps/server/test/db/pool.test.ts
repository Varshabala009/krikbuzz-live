import { afterEach, describe, expect, it } from 'vitest';
import { createPool } from '../../src/db/pool.js';
import { freshDatabase, TEST_DATABASE_URL } from './testDb.js';
import type { TestDatabase } from './testDb.js';

// Needs PostgreSQL: skipped (and reported as skipped) without TEST_DATABASE_URL.
const describeDb = describe.skipIf(!TEST_DATABASE_URL);

describeDb('pool: a dropped connection never crashes the process', () => {
  let db: TestDatabase | undefined;
  afterEach(async () => {
    await db?.drop();
    db = undefined;
  });

  it('a connection killed while checked out is logged, not thrown (the ECONNRESET crash)', async () => {
    db = await freshDatabase();
    const errors: Error[] = [];
    const pool = createPool(db.url, (e) => errors.push(e));
    const client = await pool.connect();
    const { rows } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    // without a listener on the checked-out client, this emits an unhandled 'error' and the
    // test process dies; with it, the error is reported to onError
    await db.pool.query('SELECT pg_terminate_backend($1)', [rows[0]!.pid]);
    await expect(client.query('SELECT 1')).rejects.toThrow();
    for (let i = 0; i < 50 && errors.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(errors.length).toBeGreaterThan(0);
    client.release(true);
    // the pool still works with a fresh connection
    expect((await pool.query<{ n: number }>('SELECT 1 AS n')).rows[0]?.n).toBe(1);
    await pool.end();
  });
});

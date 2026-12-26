import type { Pool, PoolClient } from './pool.js';

/** Runs `fn` in one transaction on one connection: COMMIT on success, ROLLBACK and rethrow on failure. */
export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // the connection itself failed; destroy it instead of returning it to the pool
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

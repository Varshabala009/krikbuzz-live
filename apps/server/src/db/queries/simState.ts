import type { CycleInfo } from '../../sim/index.js';
import type { Pool, PoolClient } from '../pool.js';

export async function readSimState(db: Pool | PoolClient, matchId: string): Promise<CycleInfo | null> {
  const { rows } = await db.query<{ cycle: number; seed: number; next_seed: number }>(
    'SELECT cycle, seed, next_seed FROM sim_state WHERE match_id = $1', [matchId],
  );
  const row = rows[0];
  return row ? { cycle: row.cycle, seed: row.seed, nextSeed: row.next_seed } : null;
}

export async function upsertSimState(client: PoolClient, matchId: string, info: CycleInfo): Promise<void> {
  await client.query(
    `INSERT INTO sim_state (match_id, cycle, seed, next_seed) VALUES ($1, $2, $3, $4)
     ON CONFLICT (match_id) DO UPDATE
       SET cycle = excluded.cycle, seed = excluded.seed, next_seed = excluded.next_seed, updated_at = now()`,
    [matchId, info.cycle, info.seed, info.nextSeed],
  );
}

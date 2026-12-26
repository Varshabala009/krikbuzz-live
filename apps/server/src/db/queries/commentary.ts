import type { Pool } from '../pool.js';
import type { BallRow } from './balls.js';

/** true if stored; false if the ball already has its one final line (a late line is discarded). */
export async function insertCommentary(db: Pool, matchId: string, seq: number, text: string, source: 'ai' | 'template', writtenLive = false): Promise<boolean> {
  const { rowCount } = await db.query(
    'INSERT INTO commentary (match_id, seq, text, source, written_live) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (match_id, seq) DO NOTHING',
    [matchId, seq, text, source, writtenLive],
  );
  return rowCount === 1;
}

/** The newest balls that have no line yet (after a restart), oldest first. */
export async function ballsWithoutCommentary(db: Pool, matchId: string, limit: number): Promise<BallRow[]> {
  const { rows } = await db.query<BallRow>(
    `SELECT * FROM (
       SELECT b.* FROM balls b
       WHERE b.match_id = $1 AND NOT EXISTS (SELECT 1 FROM commentary c WHERE c.match_id = b.match_id AND c.seq = b.seq)
       ORDER BY b.seq DESC LIMIT $2
     ) t ORDER BY seq`,
    [matchId, limit],
  );
  return rows;
}

/** The simulator's current cycle and seed, if it has run. */
export async function simState(db: Pool, matchId: string): Promise<{ cycle: number; seed: number; nextSeed: number } | null> {
  const { rows } = await db.query<{ cycle: number; seed: number; next_seed: number }>(
    'SELECT cycle, seed, next_seed FROM sim_state WHERE match_id = $1', [matchId],
  );
  const r = rows[0];
  return r ? { cycle: r.cycle, seed: r.seed, nextSeed: r.next_seed } : null;
}

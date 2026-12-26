import type { Pool } from '../pool.js';

export interface MatchRow {
  id: string;
  title: string;
  simulated: boolean;
  max_overs: number;
  latest_seq: number | null;
  cycle: number | null;
}

const SELECT_MATCH = `
  SELECT m.id, m.title, m.simulated, m.max_overs,
         (SELECT MAX(b.seq) FROM balls b WHERE b.match_id = m.id) AS latest_seq,
         s.cycle
  FROM matches m LEFT JOIN sim_state s ON s.match_id = m.id`;

export async function listMatches(db: Pool): Promise<MatchRow[]> {
  const { rows } = await db.query<MatchRow>(`${SELECT_MATCH} ORDER BY m.created_at, m.id`);
  return rows;
}

export async function findMatch(db: Pool, id: string): Promise<MatchRow | null> {
  const { rows } = await db.query<MatchRow>(`${SELECT_MATCH} WHERE m.id = $1`, [id]);
  return rows[0] ?? null;
}

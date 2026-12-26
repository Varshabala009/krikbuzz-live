import type { Pool } from '../pool.js';

export interface CycleInfo {
  cycle: number;
  /** when the cycle's last ball (or chat message) was stored; null if it has neither */
  lastActivity: Date | null;
  /** an over of this cycle is still open or locked */
  hasLiveOver: boolean;
}

/** Every cycle that still has rows in balls, overs, predictions, chat or commentary, newest first. */
export async function cyclesOf(db: Pool, matchId: string): Promise<CycleInfo[]> {
  const { rows } = await db.query<{ cycle: number; last_activity: Date | null; has_live_over: boolean }>(
    `WITH c AS (
       SELECT cycle FROM balls WHERE match_id = $1
       UNION SELECT cycle FROM overs WHERE match_id = $1
       UNION SELECT cycle FROM predictions WHERE match_id = $1
       UNION SELECT cycle FROM chat WHERE match_id = $1
     )
     SELECT c.cycle,
            GREATEST((SELECT max(created_at) FROM balls b WHERE b.match_id = $1 AND b.cycle = c.cycle),
                     (SELECT max(created_at) FROM chat h WHERE h.match_id = $1 AND h.cycle = c.cycle)) AS last_activity,
            EXISTS (SELECT 1 FROM overs o WHERE o.match_id = $1 AND o.cycle = c.cycle AND o.status IN ('open', 'locked')) AS has_live_over
     FROM c ORDER BY c.cycle DESC`,
    [matchId],
  );
  return rows.map((r) => ({ cycle: r.cycle, lastActivity: r.last_activity, hasLiveOver: r.has_live_over }));
}

/** The current cycle: the simulator's, or the newest stored ball's if that is higher. null before anything ran. */
export async function currentCycle(db: Pool, matchId: string): Promise<number | null> {
  const { rows } = await db.query<{ cycle: number | null }>(
    `SELECT GREATEST((SELECT cycle FROM sim_state WHERE match_id = $1),
                     (SELECT max(cycle) FROM balls WHERE match_id = $1)) AS cycle`,
    [matchId],
  );
  return rows[0]?.cycle ?? null;
}

export type RetentionTable = 'commentary' | 'prediction_scores' | 'predictions' | 'chat' | 'balls' | 'overs';

/**
 * Child tables first, so no batch relies on a cascade to delete more than its limit. Never:
 * users, user_points (leaderboard totals are permanent), matches, sim_state, ai_usage.
 */
export const DELETE_ORDER: readonly RetentionTable[] = ['commentary', 'prediction_scores', 'predictions', 'chat', 'balls', 'overs'];

// Each statement deletes at most $3 rows of cycle $2, and only if $2 is still below the current
// cycle at the moment it runs: a guard inside the statement itself, not only in the plan.
const GUARD = `$2 < GREATEST((SELECT cycle FROM sim_state WHERE match_id = $1), (SELECT max(cycle) FROM balls WHERE match_id = $1))`;

const BATCH_SQL: Record<RetentionTable, string> = {
  commentary: `DELETE FROM commentary WHERE (match_id, seq) IN (
      SELECT c.match_id, c.seq FROM commentary c JOIN balls b ON b.match_id = c.match_id AND b.seq = c.seq
      WHERE b.match_id = $1 AND b.cycle = $2 AND ${GUARD} LIMIT $3)`,
  prediction_scores: `DELETE FROM prediction_scores WHERE prediction_id IN (
      SELECT s.prediction_id FROM prediction_scores s JOIN predictions p ON p.id = s.prediction_id
      WHERE p.match_id = $1 AND p.cycle = $2 AND ${GUARD} LIMIT $3)`,
  predictions: `DELETE FROM predictions WHERE id IN (
      SELECT id FROM predictions WHERE match_id = $1 AND cycle = $2 AND ${GUARD} LIMIT $3)`,
  chat: `DELETE FROM chat WHERE id IN (
      SELECT id FROM chat WHERE match_id = $1 AND cycle = $2 AND ${GUARD} LIMIT $3)`,
  balls: `DELETE FROM balls WHERE (match_id, seq) IN (
      SELECT match_id, seq FROM balls WHERE match_id = $1 AND cycle = $2 AND ${GUARD} ORDER BY seq LIMIT $3)`,
  overs: `DELETE FROM overs WHERE (match_id, cycle, innings, over) IN (
      SELECT match_id, cycle, innings, over FROM overs WHERE match_id = $1 AND cycle = $2 AND ${GUARD} LIMIT $3)`,
};

/** One batch, as one statement: its own transaction (autocommit), never inside the ball transaction. */
export async function deleteBatch(db: Pool, table: RetentionTable, matchId: string, cycle: number, limit: number): Promise<number> {
  const { rowCount } = await db.query(BATCH_SQL[table], [matchId, cycle, limit]);
  return rowCount ?? 0;
}

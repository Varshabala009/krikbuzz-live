import type { AskBall } from '../../ai/ask/answers.js';
import type { Pool } from '../pool.js';

/** Every stored ball of the match's latest cycle, in order: the data every Ask answer is computed from. */
export async function currentCycleBalls(db: Pool, matchId: string): Promise<{ cycle: number | null; balls: AskBall[] }> {
  const { rows } = await db.query<AskBall & { cycle: number }>(
    `SELECT seq, cycle, innings, over, ball_in_over, legal, striker, non_striker, bowler, batter_runs, total_runs, player_out, delivery, state
     FROM balls
     WHERE match_id = $1 AND cycle = (SELECT cycle FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1)
     ORDER BY seq`,
    [matchId],
  );
  return { cycle: rows[0]?.cycle ?? null, balls: rows };
}

import type { LiveDto } from '@krikbuzz/shared';
import type { Pool } from '../db/pool.js';
import type { BallRow } from '../db/queries/balls.js';

type LiveBall = Pick<BallRow, 'seq' | 'innings' | 'over' | 'legal' | 'total_runs' | 'wicket_type'>;

/**
 * The over and partnership totals after the last of `balls`: the balls of one innings of one
 * cycle, in seq order. Pure, so it is tested without a database.
 */
export function liveFrom(balls: readonly LiveBall[]): LiveDto | null {
  const last = balls.at(-1);
  if (!last) return null;
  let overRuns = 0, overLegal = 0, partRuns = 0, partBalls = 0;
  for (const b of balls) {
    if (b.over === last.over) { overRuns += b.total_runs; if (b.legal) overLegal++; }
    partRuns += b.total_runs;
    if (b.legal) partBalls++;
    // a wicket ends the partnership: its runs belonged to the old pair, the next ball starts a new one
    if (b.wicket_type !== null) { partRuns = 0; partBalls = 0; }
  }
  return { seq: last.seq, innings: last.innings, over: { over: last.over, runs: overRuns, legalBalls: overLegal }, partnership: { runs: partRuns, balls: partBalls } };
}

/** The totals after ball `seq`, from its innings' stored balls. null when the ball is not stored. */
export async function liveAt(pool: Pool, matchId: string, seq: number): Promise<LiveDto | null> {
  const { rows } = await pool.query<LiveBall>(
    `SELECT b.seq, b.innings, b.over, b.legal, b.total_runs, b.wicket_type
       FROM balls b JOIN balls t ON t.match_id = b.match_id AND t.cycle = b.cycle AND t.innings = b.innings
      WHERE t.match_id = $1 AND t.seq = $2 AND b.seq <= $2
      ORDER BY b.seq`,
    [matchId, seq],
  );
  return liveFrom(rows);
}

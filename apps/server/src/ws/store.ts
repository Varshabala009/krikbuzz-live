import { serializeBall } from '../api/serializeBall.js';
import type { BallDto } from '../api/serializeBall.js';
import type { Pool } from '../db/pool.js';
import { BALL_WITH_COMMENTARY } from '../db/queries/balls.js';
import type { BallRow } from '../db/queries/balls.js';

/** What a connecting socket learns from the database, all from one snapshot. */
export interface ReplayRead {
  /** H: the highest stored seq (0 when there are no balls) */
  latestSeq: number;
  oldestSeq: number | null;
  cycle: number | null;
  /** balls with since < seq <= H, in order; empty when since is null (live only) */
  balls: BallDto[];
}

/** How the hub reads the database. Tests can give it an in-memory one. */
export interface ReplayStore {
  matchExists(matchId: string): Promise<boolean>;
  readReplay(matchId: string, since: number | null): Promise<ReplayRead>;
}

export function pgReplayStore(pool: Pool): ReplayStore {
  return {
    async matchExists(matchId) {
      const { rows } = await pool.query('SELECT 1 FROM matches WHERE id = $1', [matchId]);
      return rows.length > 0;
    },

    // REPEATABLE READ: every statement below sees the same snapshot, so H, oldestSeq and
    // the replayed balls agree even while new balls are being committed.
    async readReplay(matchId, since) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const { rows: [range] } = await client.query<{ latest: number | null; oldest: number | null; cycle: number | null }>(
          `SELECT MAX(seq) AS latest, MIN(seq) AS oldest,
                  (SELECT cycle FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1) AS cycle
           FROM balls WHERE match_id = $1`,
          [matchId],
        );
        const latestSeq = range?.latest ?? 0;
        let balls: BallDto[] = [];
        if (since !== null && since < latestSeq) {
          const { rows } = await client.query<BallRow>(
            `${BALL_WITH_COMMENTARY} WHERE b.match_id = $1 AND b.seq > $2 AND b.seq <= $3 ORDER BY b.seq`,
            [matchId, since, latestSeq],
          );
          balls = rows.map((r) => serializeBall(r));
        }
        await client.query('COMMIT');
        return { latestSeq, oldestSeq: range?.oldest ?? null, cycle: range?.cycle ?? null, balls };
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

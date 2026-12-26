import { ballFacts } from '@krikbuzz/shared';
import type { Delivery, DismissalKind, MatchState } from '@krikbuzz/shared';
import type { PlayedEntry } from '../../sim/index.js';
import type { Pool, PoolClient } from '../pool.js';

export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye';

/** A row of the balls table, as pg returns it. */
export interface BallRow {
  match_id: string;
  seq: number;
  cycle: number;
  script_index: number;
  innings: 1 | 2;
  over: number;
  ball_in_over: number;
  legal: boolean;
  striker: string;
  non_striker: string;
  bowler: string;
  batter_runs: number;
  extra_type: ExtraType | null;
  extra_runs: number;
  total_runs: number;
  bowler_runs: number;
  wicket_type: DismissalKind | null;
  player_out: string | null;
  delivery: Delivery;
  state: MatchState;
  created_at: Date;
  /** from the commentary table, on reads that join it */
  commentary_text?: string | null;
  commentary_source?: 'ai' | 'template' | null;
  commentary_live?: boolean | null;
}

/** SELECT list for reads that send balls to clients: each ball with its line, if written. */
export const BALL_WITH_COMMENTARY = `SELECT b.*, c.text AS commentary_text, c.source AS commentary_source, c.written_live AS commentary_live
  FROM balls b LEFT JOIN commentary c ON c.match_id = b.match_id AND c.seq = b.seq`;

/** The columns of one ball, before it has a seq. */
export interface BallColumns {
  cycle: number;
  scriptIndex: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  legal: boolean;
  striker: string;
  nonStriker: string;
  bowler: string;
  batterRuns: number;
  extraType: ExtraType | null;
  extraRuns: number;
  totalRuns: number;
  bowlerRuns: number;
  wicketType: DismissalKind | null;
  playerOut: string | null;
  delivery: Delivery;
  state: MatchState;
}

/**
 * The single mapping from a played script entry to the balls columns. Runs come from the
 * engine's ballFacts, so legal, total and bowler runs are defined in one place.
 */
export function ballColumns(played: PlayedEntry): BallColumns {
  const { entry } = played;
  const d = entry.delivery;
  const facts = ballFacts(d);
  return {
    cycle: played.cycle,
    scriptIndex: entry.index,
    innings: entry.innings,
    over: entry.over,
    ballInOver: entry.ballInOver,
    legal: facts.legal,
    striker: entry.striker,
    nonStriker: entry.nonStriker,
    bowler: d.bowler,
    batterRuns: facts.batterRuns,
    extraType: d.kind === 'bat' ? null : d.kind,
    extraRuns: facts.totalRuns - facts.batterRuns,
    totalRuns: facts.totalRuns,
    bowlerRuns: facts.bowlerRuns,
    wicketType: d.wicket?.kind ?? null,
    playerOut: d.wicket?.playerOut ?? null,
    delivery: d,
    state: entry.state,
  };
}

export async function nextSeq(client: PoolClient, matchId: string): Promise<number> {
  const { rows } = await client.query<{ seq: number }>(
    'SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM balls WHERE match_id = $1', [matchId],
  );
  return rows[0]?.seq ?? 1;
}

export async function insertBall(client: PoolClient, matchId: string, seq: number, b: BallColumns): Promise<BallRow> {
  const { rows } = await client.query<BallRow>(
    `INSERT INTO balls (match_id, seq, cycle, script_index, innings, over, ball_in_over, legal, striker,
       non_striker, bowler, batter_runs, extra_type, extra_runs, total_runs, bowler_runs, wicket_type,
       player_out, delivery, state)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
     RETURNING *`,
    [matchId, seq, b.cycle, b.scriptIndex, b.innings, b.over, b.ballInOver, b.legal, b.striker,
      b.nonStriker, b.bowler, b.batterRuns, b.extraType, b.extraRuns, b.totalRuns, b.bowlerRuns,
      b.wicketType, b.playerOut, JSON.stringify(b.delivery), JSON.stringify(b.state)],
  );
  const row = rows[0];
  if (!row) throw new Error('INSERT ... RETURNING gave no row');
  return row;
}

export async function countInCycle(db: Pool | PoolClient, matchId: string, cycle: number): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM balls WHERE match_id = $1 AND cycle = $2', [matchId, cycle],
  );
  return rows[0]?.n ?? 0;
}

export async function ballsSince(db: Pool, matchId: string, since: number): Promise<BallRow[]> {
  const { rows } = await db.query<BallRow>(
    `${BALL_WITH_COMMENTARY} WHERE b.match_id = $1 AND b.seq > $2 ORDER BY b.seq`, [matchId, since],
  );
  return rows;
}

export async function latestBall(db: Pool | PoolClient, matchId: string): Promise<BallRow | null> {
  const { rows } = await db.query<BallRow>(
    'SELECT * FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1', [matchId],
  );
  return rows[0] ?? null;
}

/** The lowest seq still stored for the match (older balls may have been deleted by retention). */
export async function oldestSeq(db: Pool, matchId: string): Promise<number | null> {
  const { rows } = await db.query<{ seq: number | null }>(
    'SELECT MIN(seq) AS seq FROM balls WHERE match_id = $1', [matchId],
  );
  return rows[0]?.seq ?? null;
}

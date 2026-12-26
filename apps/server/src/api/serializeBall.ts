import { ballFacts, formatOvers, formatRate, requiredRunRate, runRate } from '@krikbuzz/shared';
import type { BallDto, MatchState, ScoreDto } from '@krikbuzz/shared';
import type { BallRow } from '../db/queries/balls.js';
import { OVER_BASE, toApiOver } from './overBase.js';

// The shapes live in packages/shared so the web client uses the same definitions.
export type { BallDto, ScoreDto } from '@krikbuzz/shared';

const round2 = (n: number): number => Number(formatRate(n));

export function scoreOf(state: MatchState): ScoreDto {
  const c = state.current;
  const chase = requiredRunRate(state);
  return {
    innings: c.innings,
    runs: c.runs,
    wickets: c.wickets,
    legalBalls: c.legalBalls,
    overs: formatOvers(c.legalBalls),
    runRate: round2(runRate(state)),
    target: state.target,
    required: chase && { ...chase, rate: chase.rate === null ? null : round2(chase.rate) },
    status: state.status,
    endReason: state.endReason,
    result: state.result,
    striker: c.striker,
    nonStriker: c.nonStriker,
    freeHit: c.freeHit,
  };
}

/**
 * The single place a stored ball becomes its API shape: GET /balls uses it, and U5's
 * WebSocket message is this object plus "type": "ball".
 */
export function serializeBall(row: BallRow, overBase: number = OVER_BASE): BallDto {
  const { wicket } = row.delivery;
  return {
    seq: row.seq,
    cycle: row.cycle,
    innings: row.innings,
    over: toApiOver(row.over, overBase),
    ballInOver: row.ball_in_over,
    legal: row.legal,
    striker: row.striker,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    batterRuns: row.batter_runs,
    extraType: row.extra_type,
    extraRuns: row.extra_runs,
    totalRuns: row.total_runs,
    extras: ballFacts(row.delivery).extras,
    wicket: wicket && { type: wicket.kind, playerOut: wicket.playerOut, newBatter: wicket.newBatter },
    score: scoreOf(row.state),
    commentary: row.commentary_text && row.commentary_source
      ? { text: row.commentary_text, source: row.commentary_source, ...(row.commentary_live ? { writtenLive: true as const } : {}) }
      : null,
    committedAt: row.created_at.getTime(),
  };
}

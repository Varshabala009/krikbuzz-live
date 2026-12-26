import { ballFacts, formatOvers, formatRate, requiredRunRate, runRate } from '@krikbuzz/shared';
import type { DismissalKind, Extras, InningsEndReason, MatchResult, MatchState, MatchStatus } from '@krikbuzz/shared';
import type { BallRow, ExtraType } from '../db/queries/balls.js';
import { OVER_BASE, toApiOver } from './overBase.js';

/** The score after a ball. Clients show this; they never add runs themselves. */
export interface ScoreDto {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  /** scoreboard overs from legal balls, e.g. "14.3" */
  overs: string;
  runRate: number;
  target: number | null;
  required: { runsNeeded: number; ballsLeft: number; rate: number | null } | null;
  status: MatchStatus;
  endReason: InningsEndReason | null;
  result: MatchResult | null;
  striker: string;
  nonStriker: string;
  freeHit: boolean;
}

export interface BallDto {
  seq: number;
  cycle: number;
  innings: 1 | 2;
  /** zero-based inside; OVER_BASE is added here */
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
  /** where the extras went, so "no-ball + 2 leg-byes" is unambiguous */
  extras: Extras;
  wicket: { type: DismissalKind; playerOut: string; newBatter: string | null } | null;
  score: ScoreDto;
  /** filled in by U9 */
  commentary: null;
  /**
   * Epoch ms of balls.created_at: the start of the ball's transaction, a few ms before its
   * commit, so a latency measured from it is slightly high, never low. Server clock.
   */
  committedAt: number;
}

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
    commentary: null,
    committedAt: row.created_at.getTime(),
  };
}

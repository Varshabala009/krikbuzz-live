import { BALLS_PER_OVER } from './nextState.js';
import type { MatchState } from './types.js';

// The one place where overs and ball numbers are turned into text.

/** Scoreboard overs from legal balls: 93 legal balls is "15.3", 90 is "15.0". */
export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / BALLS_PER_OVER)}.${legalBalls % BALLS_PER_OVER}`;
}

/** A ball's own label from its zero-based over and ballInOver: over 14, ballInOver 5 is "14.6". */
export function ballLabel(over: number, ballInOver: number): string {
  return `${over}.${ballInOver + 1}`;
}

/** Runs per 6 legal balls in the current innings; 0 before the first legal ball. */
export function runRate(state: MatchState): number {
  const { runs, legalBalls } = state.current;
  return legalBalls === 0 ? 0 : (runs / legalBalls) * BALLS_PER_OVER;
}

export function formatRate(rate: number): string {
  return rate.toFixed(2);
}

export interface Chase {
  runsNeeded: number;
  ballsLeft: number;
  /** null when no legal balls are left */
  rate: number | null;
}

/** What the chasing side needs. null outside a live innings 2. */
export function requiredRunRate(state: MatchState): Chase | null {
  const { current, target, maxOvers, status } = state;
  if (current.innings !== 2 || target === null || status !== 'in_progress') return null;

  const runsNeeded = target - current.runs;
  const ballsLeft = maxOvers * BALLS_PER_OVER - current.legalBalls;
  const rate = ballsLeft === 0 ? null : (runsNeeded / ballsLeft) * BALLS_PER_OVER;
  return { runsNeeded, ballsLeft, rate };
}

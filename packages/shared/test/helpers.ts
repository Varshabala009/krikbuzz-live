import { createMatch } from '../src/engine/index.js';
import type { Delivery, InningsState, MatchState, PlayerId, Wicket } from '../src/engine/index.js';

/** Baseline S0: innings 1, 20 overs, 0/0, A on strike, B non-striker, bowler X, no free hit. */
export function s0(): MatchState {
  return at({});
}

/**
 * A start state built from S0. `legalBalls` also sets `over` and `ballInOver`
 * unless they are given, so fixtures only state what matters to them.
 */
export function at(
  innings: Partial<InningsState>,
  match: Partial<Omit<MatchState, 'current'>> = {},
): MatchState {
  const base = createMatch({ maxOvers: 20, openers: { striker: 'A', nonStriker: 'B' } });
  const legalBalls = innings.legalBalls ?? 0;
  return {
    ...base,
    ...match,
    current: {
      ...base.current,
      bowler: 'X',
      over: Math.floor(legalBalls / 6),
      ballInOver: legalBalls % 6,
      ...innings,
    },
  };
}

/** Innings 2 chasing 151 (first innings 150/6 in 20 overs). */
export function chasing(innings: Partial<InningsState>): MatchState {
  return at(
    { innings: 2, ...innings },
    { target: 151, firstInningsTotal: { runs: 150, wickets: 6, legalBalls: 120 } },
  );
}

const BOWLER = 'X';

export const bat = (runs: number, wicket: Wicket | null = null): Delivery => ({
  kind: 'bat', runs, bowler: BOWLER, wicket,
});
export const bye = (runs: number, wicket: Wicket | null = null): Delivery => ({
  kind: 'bye', runs, bowler: BOWLER, wicket,
});
export const legbye = (runs: number, wicket: Wicket | null = null): Delivery => ({
  kind: 'legbye', runs, bowler: BOWLER, wicket,
});
export const wide = (runs: number, wicket: Wicket | null = null): Delivery => ({
  kind: 'wide', runs, bowler: BOWLER, wicket,
});
export const noball = (
  runs: number,
  runsAs: 'bat' | 'bye' | 'legbye' = 'bat',
  wicket: Wicket | null = null,
): Delivery => ({ kind: 'noball', runs, runsAs, bowler: BOWLER, wicket });

export const out = (
  kind: Wicket['kind'],
  playerOut: PlayerId,
  newBatter: PlayerId | null = 'C',
): Wicket => ({ kind, playerOut, newBatter });

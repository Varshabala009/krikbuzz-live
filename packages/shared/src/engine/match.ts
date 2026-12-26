import { EngineError } from './errors.js';
import type { InningsState, MatchState, Openers } from './types.js';

export const DEFAULT_MAX_OVERS = 20;

export interface NewMatch {
  maxOvers?: number;
  openers: Openers;
}

/** A new match at the first ball of innings 1. */
export function createMatch({ maxOvers = DEFAULT_MAX_OVERS, openers }: NewMatch): MatchState {
  if (!Number.isInteger(maxOvers) || maxOvers < 1) {
    throw new EngineError('INVALID_STATE', `maxOvers must be a whole number of at least 1, got ${maxOvers}`);
  }
  return {
    maxOvers,
    target: null,
    status: 'in_progress',
    endReason: null,
    result: null,
    firstInningsTotal: null,
    current: freshInnings(1, openers),
  };
}

/**
 * Starts innings 2 once innings 1 is complete. nextState stops at innings_complete;
 * the simulator calls this straight away, so there is no idle gap.
 */
export function startInnings(state: MatchState, openers: Openers): MatchState {
  if (state.status !== 'innings_complete' || state.current.innings !== 1) {
    throw new EngineError('INVALID_STATE', 'innings 2 can start only after innings 1 is complete');
  }
  return { ...state, status: 'in_progress', endReason: null, current: freshInnings(2, openers) };
}

function freshInnings(innings: 1 | 2, { striker, nonStriker }: Openers): InningsState {
  if (striker === nonStriker || striker === '' || nonStriker === '') {
    throw new EngineError('INVALID_PLAYER', 'the openers must be two different players');
  }
  return {
    innings,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    over: 0,
    ballInOver: 0,
    striker,
    nonStriker,
    bowler: null,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    freeHit: false,
  };
}

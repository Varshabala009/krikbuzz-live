import { ballFacts } from './ballFacts.js';
import { EngineError } from './errors.js';
import { MAX_WICKETS, checkWicket } from './wicket.js';
import type { Delivery, Extras, InningsEndReason, InningsState, MatchResult, MatchState } from './types.js';

export const BALLS_PER_OVER = 6;

/**
 * Score one delivery. Pure: never mutates `state`, no I/O, no clock.
 * Throws EngineError for anything it cannot score; it never scores silently.
 */
export function nextState(state: MatchState, delivery: Delivery): MatchState {
  if (state.status !== 'in_progress') {
    throw new EngineError('INNINGS_OVER', `no delivery is possible: the ${state.status.replace('_', ' ')}`);
  }
  if (state.current.innings === 2 && state.target === null) {
    throw new EngineError('INVALID_STATE', 'innings 2 has no target');
  }
  if (delivery.bowler === '') {
    throw new EngineError('INVALID_PLAYER', 'the delivery has no bowler');
  }

  const facts = ballFacts(delivery);
  checkWicket(state.current, delivery);

  const before = state.current;
  let { striker, nonStriker, over, ballInOver } = before;
  let bowler: string | null = delivery.bowler;

  // Odd runs taken means the batters crossed. A boundary is 4 or 6, so it never rotates.
  if (delivery.runs % 2 === 1) [striker, nonStriker] = [nonStriker, striker];

  const { wicket } = delivery;
  if (wicket?.newBatter) {
    // The new batter takes the slot of the dismissed player. For a non-run-out that is
    // always the striker (checked in checkWicket), so the new batter faces next.
    if (striker === wicket.playerOut) striker = wicket.newBatter;
    else nonStriker = wicket.newBatter;
  }

  if (facts.legal) {
    ballInOver += 1;
    if (ballInOver === BALLS_PER_OVER) {
      over += 1;
      ballInOver = 0;
      [striker, nonStriker] = [nonStriker, striker];
      bowler = null;
    }
  }

  const current: InningsState = {
    innings: before.innings,
    runs: before.runs + facts.totalRuns,
    wickets: before.wickets + (wicket ? 1 : 0),
    legalBalls: before.legalBalls + (facts.legal ? 1 : 0),
    over,
    ballInOver,
    striker,
    nonStriker,
    bowler,
    extras: addExtras(before.extras, facts.extras),
    freeHit: delivery.kind === 'noball' || (before.freeHit && delivery.kind === 'wide'),
  };

  return endOfInnings({ ...state, current });
}

function addExtras(a: Extras, b: Extras): Extras {
  return {
    wides: a.wides + b.wides,
    noBalls: a.noBalls + b.noBalls,
    byes: a.byes + b.byes,
    legByes: a.legByes + b.legByes,
  };
}

/** Ends the innings (and the match, in innings 2) if this delivery finished it. */
function endOfInnings(state: MatchState): MatchState {
  const { current, target } = state;
  const reason = endReason(state);
  if (reason === null) return state;

  if (current.innings === 1) {
    return {
      ...state,
      status: 'innings_complete',
      endReason: reason,
      target: current.runs + 1,
      firstInningsTotal: { runs: current.runs, wickets: current.wickets, legalBalls: current.legalBalls },
    };
  }
  // innings 2 always has a target: nextState checks it before scoring
  return { ...state, status: 'match_complete', endReason: reason, result: result(current, target ?? 0, reason) };
}

function endReason({ current, target, maxOvers }: MatchState): InningsEndReason | null {
  // Checked first: the innings ends the moment the target is reached, on any delivery.
  if (current.innings === 2 && target !== null && current.runs >= target) return 'target_reached';
  if (current.wickets === MAX_WICKETS) return 'all_out';
  if (current.legalBalls === maxOvers * BALLS_PER_OVER) return 'overs_used';
  return null;
}

function result(chase: InningsState, target: number, reason: InningsEndReason): MatchResult {
  if (reason === 'target_reached') return { kind: 'won_by_wickets', margin: MAX_WICKETS - chase.wickets };
  const defended = target - 1 - chase.runs;
  return defended === 0 ? { kind: 'tie', margin: null } : { kind: 'won_by_runs', margin: defended };
}

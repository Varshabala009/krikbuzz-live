import { EngineError } from './errors.js';
import type { Delivery, DismissalKind, InningsState, Wicket } from './types.js';

export const MAX_WICKETS = 10;

const ALL_KINDS: readonly DismissalKind[] = ['bowled', 'caught', 'lbw', 'stumped', 'hitwicket', 'runout'];

/** Which dismissals each delivery type allows. Every no-ball allows run-out only, whatever runsAs is. */
const ALLOWED: Record<Delivery['kind'], readonly DismissalKind[]> = {
  bat: ALL_KINDS,
  wide: ['stumped', 'hitwicket', 'runout'],
  noball: ['runout'],
  bye: ['runout'],
  legbye: ['runout'],
};

/** Throws unless the delivery's wicket (if any) is legal in the current innings state. */
export function checkWicket(state: InningsState, delivery: Delivery): void {
  const { wicket } = delivery;
  if (wicket === null) return;

  if (!ALL_KINDS.includes(wicket.kind)) {
    throw new EngineError('INVALID_DISMISSAL', `unsupported dismissal: ${String(wicket.kind)}`);
  }
  if (!ALLOWED[delivery.kind].includes(wicket.kind)) {
    throw new EngineError('INVALID_DISMISSAL', `${wicket.kind} is not possible off a ${delivery.kind}`);
  }
  if (wicket.kind !== 'runout' && delivery.runs !== 0) {
    throw new EngineError('INVALID_DISMISSAL', `${wicket.kind} cannot have runs attached`);
  }
  if (state.freeHit && wicket.kind !== 'runout') {
    throw new EngineError('FREE_HIT_DISMISSAL', `only a run-out is possible on a free hit, got ${wicket.kind}`);
  }
  checkPlayers(state, wicket);
}

function checkPlayers(state: InningsState, wicket: Wicket): void {
  const atCrease = [state.striker, state.nonStriker];
  if (!atCrease.includes(wicket.playerOut)) {
    throw new EngineError('INVALID_PLAYER', `${wicket.playerOut} is not batting`);
  }
  // Only a run-out can dismiss the non-striker.
  if (wicket.kind !== 'runout' && wicket.playerOut !== state.striker) {
    throw new EngineError('INVALID_DISMISSAL', `${wicket.kind} must dismiss the striker`);
  }

  const lastWicket = state.wickets + 1 === MAX_WICKETS;
  if (lastWicket && wicket.newBatter !== null) {
    throw new EngineError('INVALID_PLAYER', 'no new batter comes in after the 10th wicket');
  }
  if (!lastWicket && wicket.newBatter === null) {
    throw new EngineError('INVALID_PLAYER', 'a new batter is required');
  }
  if (wicket.newBatter !== null && atCrease.includes(wicket.newBatter)) {
    throw new EngineError('INVALID_PLAYER', `${wicket.newBatter} is already batting`);
  }
}

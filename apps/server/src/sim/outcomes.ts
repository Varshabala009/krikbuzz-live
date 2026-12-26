import type { Delivery, DismissalKind, InningsState, PlayerId } from '@krikbuzz/shared';
import { weightedPick } from './prng.js';

// Relative weights (approved by the author). They add up to 101, so they are used as
// proportions, not percentages.
export const OUTCOME_WEIGHTS = {
  dot: 35,
  single: 30,
  two: 8,
  three: 1,
  four: 11,
  six: 4,
  wide: 4,
  noball: 2,
  byeOrLegbye: 2,
  wicket: 4,
} as const;

export type Outcome = keyof typeof OUTCOME_WEIGHTS;

const WIDE_RUNS = { 0: 85, 1: 10, 4: 5 } as const;
const NOBALL_BAT_RUNS = { 0: 60, 1: 25, 4: 10, 6: 5 } as const;
const BYE_RUNS = { 1: 85, 4: 15 } as const;
const RUNOUT_RUNS = { 0: 50, 1: 50 } as const;
const DISMISSALS: Record<DismissalKind, number> = {
  caught: 50, bowled: 20, lbw: 15, runout: 8, stumped: 5, hitwicket: 2,
};

const BAT_RUNS: Partial<Record<Outcome, number>> = { dot: 0, single: 1, two: 2, three: 3, four: 4, six: 6 };

export interface DeliveryContext {
  state: InningsState;
  bowler: PlayerId;
  /** the next batter in the order, or null if this would be the 10th wicket */
  nextBatter: PlayerId | null;
  /** false once the innings has used its quota of wides and no-balls */
  allowExtras: boolean;
}

function pickRuns(rand: () => number, weights: Readonly<Record<number, number>>): number {
  return Number(weightedPick(rand, weights as Readonly<Record<string, number>>));
}

export function pickOutcome(rand: () => number, ctx: DeliveryContext): Outcome {
  const { wide, noball, ...withoutExtras } = OUTCOME_WEIGHTS;
  const outcome = ctx.allowExtras ? weightedPick(rand, OUTCOME_WEIGHTS) : weightedPick(rand, withoutExtras);
  // On a free hit the only possible dismissal is a run-out; a "wicket" becomes a dot ball instead.
  return outcome === 'wicket' && ctx.state.freeHit ? 'dot' : outcome;
}

/** Turns an outcome into one delivery. The engine validates it when the script is built. */
export function buildDelivery(rand: () => number, ctx: DeliveryContext): Delivery {
  const outcome = pickOutcome(rand, ctx);
  const base = { bowler: ctx.bowler, wicket: null };

  const batRuns = BAT_RUNS[outcome];
  if (batRuns !== undefined) return { ...base, kind: 'bat', runs: batRuns };

  switch (outcome) {
    case 'wide':
      return { ...base, kind: 'wide', runs: pickRuns(rand, WIDE_RUNS) };
    case 'noball':
      return { ...base, kind: 'noball', runs: pickRuns(rand, NOBALL_BAT_RUNS), runsAs: 'bat' };
    case 'byeOrLegbye':
      return { ...base, kind: rand() < 0.5 ? 'bye' : 'legbye', runs: pickRuns(rand, BYE_RUNS) };
    default:
      return wicketDelivery(rand, ctx);
  }
}

function wicketDelivery(rand: () => number, ctx: DeliveryContext): Delivery {
  const kind = weightedPick(rand, DISMISSALS);
  const { striker, nonStriker } = ctx.state;
  if (kind === 'runout') {
    const runs = pickRuns(rand, RUNOUT_RUNS);
    const playerOut = rand() < 0.5 ? striker : nonStriker;
    return { kind: 'bat', runs, bowler: ctx.bowler, wicket: { kind, playerOut, newBatter: ctx.nextBatter } };
  }
  // every other dismissal is of the striker, with no runs attached
  return { kind: 'bat', runs: 0, bowler: ctx.bowler, wicket: { kind, playerOut: striker, newBatter: ctx.nextBatter } };
}

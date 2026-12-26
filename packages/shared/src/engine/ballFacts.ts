import { EngineError } from './errors.js';
import type { BallFacts, Delivery, Extras } from './types.js';

/** Runs penalty for a wide or a no-ball, on top of any runs taken. */
export const EXTRA_PENALTY = 1;

/** Allowed `runs` for each delivery type (overthrows are out of scope). */
const RUN_RANGE = {
  bat: [0, 6],
  bye: [1, 4],
  legbye: [1, 4],
  wide: [0, 4],
  noballBat: [0, 6],
  noballBye: [1, 4],
} as const;

const NO_EXTRAS: Extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };

function checkRuns(runs: number, [min, max]: readonly [number, number], what: string): void {
  if (!Number.isInteger(runs) || runs < min || runs > max) {
    throw new EngineError('INVALID_RUNS', `${what}: runs must be a whole number from ${min} to ${max}, got ${runs}`);
  }
}

/**
 * The facts of one delivery on its own: whether it is legal, and where its runs go.
 * This is the single definition of legal, totalRuns and bowlerRuns; nextState and
 * the ball ingest both call it.
 */
export function ballFacts(delivery: Delivery): BallFacts {
  const { runs } = delivery;
  switch (delivery.kind) {
    case 'bat':
      checkRuns(runs, RUN_RANGE.bat, 'bat');
      return facts(true, runs, NO_EXTRAS, runs);
    case 'bye':
      checkRuns(runs, RUN_RANGE.bye, 'bye');
      return facts(true, 0, { ...NO_EXTRAS, byes: runs }, 0);
    case 'legbye':
      checkRuns(runs, RUN_RANGE.legbye, 'leg-bye');
      return facts(true, 0, { ...NO_EXTRAS, legByes: runs }, 0);
    case 'wide': {
      checkRuns(runs, RUN_RANGE.wide, 'wide');
      const wides = EXTRA_PENALTY + runs;
      return facts(false, 0, { ...NO_EXTRAS, wides }, wides);
    }
    case 'noball':
      return noBallFacts(delivery);
    default:
      return unsupported('delivery kind', delivery);
  }
}

function noBallFacts(delivery: Extract<Delivery, { kind: 'noball' }>): BallFacts {
  const { runs, runsAs } = delivery;
  const penalty = { ...NO_EXTRAS, noBalls: EXTRA_PENALTY };
  switch (runsAs) {
    case 'bat':
      checkRuns(runs, RUN_RANGE.noballBat, 'no-ball off the bat');
      return facts(false, runs, penalty, EXTRA_PENALTY + runs);
    case 'bye':
      checkRuns(runs, RUN_RANGE.noballBye, 'no-ball byes');
      // byes off a no-ball are not charged to the bowler; only the penalty is
      return facts(false, 0, { ...penalty, byes: runs }, EXTRA_PENALTY);
    case 'legbye':
      checkRuns(runs, RUN_RANGE.noballBye, 'no-ball leg-byes');
      return facts(false, 0, { ...penalty, legByes: runs }, EXTRA_PENALTY);
    default:
      return unsupported('no-ball runsAs', runsAs);
  }
}

function facts(legal: boolean, batterRuns: number, extras: Extras, bowlerRuns: number): BallFacts {
  const totalRuns = batterRuns + extras.wides + extras.noBalls + extras.byes + extras.legByes;
  return { legal, batterRuns, extras, totalRuns, bowlerRuns };
}

// Reached only by data that bypassed the types (for example a bad script entry or a stored row).
// The `never` parameter makes the compiler fail here if a new delivery type is added but not handled.
function unsupported(what: string, value: never): never {
  throw new EngineError('UNSUPPORTED_DELIVERY', `unsupported ${what}: ${JSON.stringify(value)}`);
}

// Scoring fixtures for nextState. These match docs/scoring-rules.md.
// Protected once approved by the author: change a rule there first, then here.
//
// Every state fixture starts from S0 unless it says otherwise:
// innings 1, 20 overs, 0/0, next ball 0.0, A on strike, B non-striker, bowler X, no free hit.
// `extras` lists only the counters that change; all others must stay 0.

import type {
  Delivery, EngineErrorCode, Extras, InningsEndReason, MatchResult, MatchState, MatchStatus, PlayerId,
} from '../../src/engine/index.js';
import { at, bat, bye, chasing, legbye, noball, out, s0, wide } from '../helpers.js';

export interface Expected {
  runs: number;
  wickets: number;
  legalBalls: number;
  over: number;
  ballInOver: number;
  striker: PlayerId;
  nonStriker: PlayerId;
  freeHit: boolean;
  status: MatchStatus;
  extras?: Partial<Extras>;
  bowler?: PlayerId | null;
  /** from ballFacts(delivery) */
  bowlerRuns?: number;
  batterRuns?: number;
  endReason?: InningsEndReason | null;
  target?: number | null;
  result?: MatchResult | null;
}

export interface StateFixture {
  name: string;
  start: () => MatchState;
  delivery: Delivery;
  expected: Expected;
}

export interface ErrorFixture {
  name: string;
  start: () => MatchState;
  delivery: Delivery;
  error: EngineErrorCode;
}

const live = { freeHit: false, status: 'in_progress' } as const;

export const stateFixtures: StateFixture[] = [
  // --- runs off the bat ---
  { name: '1 dot ball', start: s0, delivery: bat(0),
    expected: { ...live, runs: 0, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'A', nonStriker: 'B', bowlerRuns: 0, batterRuns: 0 } },
  { name: '2a one run rotates strike', start: s0, delivery: bat(1),
    expected: { ...live, runs: 1, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'B', nonStriker: 'A', bowlerRuns: 1, batterRuns: 1 } },
  { name: '2b two runs keep strike', start: s0, delivery: bat(2),
    expected: { ...live, runs: 2, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'A', nonStriker: 'B', bowlerRuns: 2 } },
  { name: '2c three runs rotate strike', start: s0, delivery: bat(3),
    expected: { ...live, runs: 3, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'B', nonStriker: 'A', bowlerRuns: 3 } },
  { name: '3 four', start: s0, delivery: bat(4),
    expected: { ...live, runs: 4, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'A', nonStriker: 'B', bowlerRuns: 4, batterRuns: 4 } },
  { name: '4 six', start: s0, delivery: bat(6),
    expected: { ...live, runs: 6, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'A', nonStriker: 'B', bowlerRuns: 6, batterRuns: 6 } },

  // --- wides ---
  { name: '5 wide is 1 run, not a legal ball', start: s0, delivery: wide(0),
    expected: { ...live, runs: 1, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'A', nonStriker: 'B', extras: { wides: 1 }, bowlerRuns: 1, batterRuns: 0 } },
  { name: '6a wide plus 1 run: 2 wides, strike rotates', start: s0, delivery: wide(1),
    expected: { ...live, runs: 2, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'B', nonStriker: 'A', extras: { wides: 2 }, bowlerRuns: 2 } },
  { name: '6b wide to the boundary is 5 wides', start: s0, delivery: wide(4),
    expected: { ...live, runs: 5, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'A', nonStriker: 'B', extras: { wides: 5 }, bowlerRuns: 5 } },

  // --- no-balls ---
  { name: '7 no-ball is 1 run and gives a free hit', start: s0, delivery: noball(0),
    expected: { runs: 1, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'A', nonStriker: 'B', freeHit: true, status: 'in_progress', extras: { noBalls: 1 }, bowlerRuns: 1 } },
  { name: '8a no-ball plus 4 off the bat', start: s0, delivery: noball(4, 'bat'),
    expected: { runs: 5, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'A', nonStriker: 'B', freeHit: true, status: 'in_progress', extras: { noBalls: 1 }, bowlerRuns: 5, batterRuns: 4 } },
  { name: '8b no-ball plus 1 off the bat rotates strike', start: s0, delivery: noball(1, 'bat'),
    expected: { runs: 2, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'B', nonStriker: 'A', freeHit: true, status: 'in_progress', extras: { noBalls: 1 }, bowlerRuns: 2, batterRuns: 1 } },
  { name: '9a no-ball plus 2 byes: only the penalty is charged to the bowler', start: s0, delivery: noball(2, 'bye'),
    expected: { runs: 3, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'A', nonStriker: 'B', freeHit: true, status: 'in_progress', extras: { noBalls: 1, byes: 2 }, bowlerRuns: 1, batterRuns: 0 } },
  { name: '9b no-ball plus 1 leg-bye rotates strike', start: s0, delivery: noball(1, 'legbye'),
    expected: { runs: 2, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'B', nonStriker: 'A', freeHit: true, status: 'in_progress', extras: { noBalls: 1, legByes: 1 }, bowlerRuns: 1 } },

  // --- byes and leg-byes ---
  { name: '10 bye is legal and not charged to the bowler', start: s0, delivery: bye(1),
    expected: { ...live, runs: 1, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'B', nonStriker: 'A', extras: { byes: 1 }, bowlerRuns: 0, batterRuns: 0 } },
  { name: '11 leg-bye four', start: s0, delivery: legbye(4),
    expected: { ...live, runs: 4, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'A', nonStriker: 'B', extras: { legByes: 4 }, bowlerRuns: 0 } },
  { name: '12 three leg-byes rotate strike', start: s0, delivery: legbye(3),
    expected: { ...live, runs: 3, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'B', nonStriker: 'A', extras: { legByes: 3 }, bowlerRuns: 0 } },

  // --- wickets ---
  { name: '13a bowled: new batter takes strike', start: s0, delivery: bat(0, out('bowled', 'A')),
    expected: { ...live, runs: 0, wickets: 1, legalBalls: 1, over: 0, ballInOver: 1, striker: 'C', nonStriker: 'B', bowlerRuns: 0 } },
  { name: '13b caught: no crossing, new batter takes strike', start: s0, delivery: bat(0, out('caught', 'A')),
    expected: { ...live, runs: 0, wickets: 1, legalBalls: 1, over: 0, ballInOver: 1, striker: 'C', nonStriker: 'B' } },
  { name: '13c stumped off a wide counts the wide', start: s0, delivery: wide(0, out('stumped', 'A')),
    expected: { ...live, runs: 1, wickets: 1, legalBalls: 0, over: 0, ballInOver: 0, striker: 'C', nonStriker: 'B', extras: { wides: 1 }, bowlerRuns: 1 } },
  { name: '13d hit-wicket off a wide', start: s0, delivery: wide(0, out('hitwicket', 'A')),
    expected: { ...live, runs: 1, wickets: 1, legalBalls: 0, over: 0, ballInOver: 0, striker: 'C', nonStriker: 'B', extras: { wides: 1 } } },

  // --- run-outs: rotate for completed runs, then newBatter takes playerOut's slot ---
  { name: '14a run-out of non-striker after 1 run: runs to batter and bowler', start: s0, delivery: bat(1, out('runout', 'B')),
    expected: { ...live, runs: 1, wickets: 1, legalBalls: 1, over: 0, ballInOver: 1, striker: 'C', nonStriker: 'A', bowlerRuns: 1, batterRuns: 1 } },
  { name: '14b run-out of striker with no run completed', start: s0, delivery: bat(0, out('runout', 'A')),
    expected: { ...live, runs: 0, wickets: 1, legalBalls: 1, over: 0, ballInOver: 1, striker: 'C', nonStriker: 'B', bowlerRuns: 0 } },
  { name: '14c run-out off a wide after 1 run: 2 wides charged', start: s0, delivery: wide(1, out('runout', 'A')),
    expected: { ...live, runs: 2, wickets: 1, legalBalls: 0, over: 0, ballInOver: 0, striker: 'B', nonStriker: 'C', extras: { wides: 2 }, bowlerRuns: 2 } },
  { name: '14d run-out off a no-ball bye: free hit still follows', start: s0, delivery: noball(1, 'bye', out('runout', 'B')),
    expected: { runs: 2, wickets: 1, legalBalls: 0, over: 0, ballInOver: 0, striker: 'C', nonStriker: 'A', freeHit: true, status: 'in_progress', extras: { noBalls: 1, byes: 1 }, bowlerRuns: 1 } },
  { name: '14e run-out off a leg-bye', start: s0, delivery: legbye(1, out('runout', 'A')),
    expected: { ...live, runs: 1, wickets: 1, legalBalls: 1, over: 0, ballInOver: 1, striker: 'B', nonStriker: 'C', extras: { legByes: 1 }, bowlerRuns: 0 } },

  // --- over end ---
  { name: '15a 6th legal ball ends the over and swaps strike', start: () => at({ legalBalls: 5 }), delivery: bat(0),
    expected: { ...live, runs: 0, wickets: 0, legalBalls: 6, over: 1, ballInOver: 0, striker: 'B', nonStriker: 'A', bowler: null } },
  { name: '15b 1 run off the last ball: two swaps, same striker', start: () => at({ legalBalls: 5 }), delivery: bat(1),
    expected: { ...live, runs: 1, wickets: 0, legalBalls: 6, over: 1, ballInOver: 0, striker: 'A', nonStriker: 'B', bowler: null } },
  { name: '15c a wide on ball 6 does not end the over', start: () => at({ legalBalls: 5 }), delivery: wide(0),
    expected: { ...live, runs: 1, wickets: 0, legalBalls: 5, over: 0, ballInOver: 5, striker: 'A', nonStriker: 'B', extras: { wides: 1 }, bowler: 'X' } },
  { name: '15d wicket on the last ball: new batter in, then the over swap', start: () => at({ legalBalls: 5 }), delivery: bat(0, out('bowled', 'A')),
    expected: { ...live, runs: 0, wickets: 1, legalBalls: 6, over: 1, ballInOver: 0, striker: 'B', nonStriker: 'C', bowler: null } },
  { name: '15e the over before a new bowler: bowler is set from the delivery', start: () => at({ legalBalls: 6, bowler: null }), delivery: bat(0),
    expected: { ...live, runs: 0, wickets: 0, legalBalls: 7, over: 1, ballInOver: 1, striker: 'A', nonStriker: 'B', bowler: 'X' } },

  // --- free hit: freeHitNext = isNoBall OR (freeHitNow AND isWide) ---
  { name: '16a legal ball on a free hit ends the free hit', start: () => at({ freeHit: true }), delivery: bat(0),
    expected: { ...live, runs: 0, wickets: 0, legalBalls: 1, over: 0, ballInOver: 1, striker: 'A', nonStriker: 'B' } },
  { name: '16b wide on a free hit keeps the free hit', start: () => at({ freeHit: true }), delivery: wide(0),
    expected: { runs: 1, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'A', nonStriker: 'B', freeHit: true, status: 'in_progress', extras: { wides: 1 } } },
  { name: '16c no-ball on a free hit keeps the free hit', start: () => at({ freeHit: true }), delivery: noball(0),
    expected: { runs: 1, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0, striker: 'A', nonStriker: 'B', freeHit: true, status: 'in_progress', extras: { noBalls: 1 } } },
  { name: '16d run-out is allowed on a free hit', start: () => at({ freeHit: true }), delivery: bat(0, out('runout', 'B')),
    expected: { ...live, runs: 0, wickets: 1, legalBalls: 1, over: 0, ballInOver: 1, striker: 'A', nonStriker: 'C' } },
  { name: '16e no-ball before ball 6: the free hit is the 6th ball', start: () => at({ legalBalls: 5 }), delivery: noball(0),
    expected: { runs: 1, wickets: 0, legalBalls: 5, over: 0, ballInOver: 5, striker: 'A', nonStriker: 'B', freeHit: true, status: 'in_progress', extras: { noBalls: 1 } } },
  { name: '16f a free hit on ball 6 ends with the over', start: () => at({ legalBalls: 5, freeHit: true }), delivery: bat(0),
    expected: { ...live, runs: 0, wickets: 0, legalBalls: 6, over: 1, ballInOver: 0, striker: 'B', nonStriker: 'A', bowler: null } },

  // --- innings end ---
  { name: '17 innings 1 all out at 10 wickets sets the target', start: () => at({ runs: 120, wickets: 9, legalBalls: 80 }), delivery: bat(0, out('caught', 'A', null)),
    expected: { runs: 120, wickets: 10, legalBalls: 81, over: 13, ballInOver: 3, striker: 'A', nonStriker: 'B', freeHit: false, status: 'innings_complete', endReason: 'all_out', target: 121, result: null } },
  { name: '18 innings 1 ends when the overs are used', start: () => at({ runs: 150, wickets: 4, legalBalls: 119 }), delivery: bat(0),
    expected: { runs: 150, wickets: 4, legalBalls: 120, over: 20, ballInOver: 0, striker: 'B', nonStriker: 'A', freeHit: false, status: 'innings_complete', endReason: 'overs_used', target: 151, result: null, bowler: null } },
  { name: '19a target reached off the bat: won by 7 wickets', start: () => chasing({ runs: 147, wickets: 3, legalBalls: 100 }), delivery: bat(4),
    expected: { runs: 151, wickets: 3, legalBalls: 101, over: 16, ballInOver: 5, striker: 'A', nonStriker: 'B', freeHit: false, status: 'match_complete', endReason: 'target_reached', target: 151, result: { kind: 'won_by_wickets', margin: 7 } } },
  { name: '19b target reached with a wide', start: () => chasing({ runs: 150, wickets: 3, legalBalls: 100 }), delivery: wide(0),
    expected: { runs: 151, wickets: 3, legalBalls: 100, over: 16, ballInOver: 4, striker: 'A', nonStriker: 'B', freeHit: false, status: 'match_complete', endReason: 'target_reached', result: { kind: 'won_by_wickets', margin: 7 }, extras: { wides: 1 } } },
  { name: '19c target reached with a no-ball: no free hit is left to play', start: () => chasing({ runs: 150, wickets: 3, legalBalls: 100 }), delivery: noball(0),
    expected: { runs: 151, wickets: 3, legalBalls: 100, over: 16, ballInOver: 4, striker: 'A', nonStriker: 'B', freeHit: true, status: 'match_complete', endReason: 'target_reached', result: { kind: 'won_by_wickets', margin: 7 }, extras: { noBalls: 1 } } },
  { name: '19d chasing side all out short: defending side wins by runs', start: () => chasing({ runs: 140, wickets: 9, legalBalls: 100 }), delivery: bat(0, out('bowled', 'A', null)),
    expected: { runs: 140, wickets: 10, legalBalls: 101, over: 16, ballInOver: 5, striker: 'A', nonStriker: 'B', freeHit: false, status: 'match_complete', endReason: 'all_out', result: { kind: 'won_by_runs', margin: 10 } } },
  { name: '19e chasing side runs out of overs short: won by runs', start: () => chasing({ runs: 140, wickets: 5, legalBalls: 119 }), delivery: bat(0),
    expected: { runs: 140, wickets: 5, legalBalls: 120, over: 20, ballInOver: 0, striker: 'B', nonStriker: 'A', freeHit: false, status: 'match_complete', endReason: 'overs_used', result: { kind: 'won_by_runs', margin: 10 } } },
  { name: '19f level scores at the end is a tie', start: () => chasing({ runs: 150, wickets: 5, legalBalls: 119 }), delivery: bat(0),
    expected: { runs: 150, wickets: 5, legalBalls: 120, over: 20, ballInOver: 0, striker: 'B', nonStriker: 'A', freeHit: false, status: 'match_complete', endReason: 'overs_used', result: { kind: 'tie', margin: null } } },
];

const freeHit = () => at({ freeHit: true });
const done = () => at({ runs: 150, wickets: 4, legalBalls: 120 }, { status: 'innings_complete', endReason: 'overs_used', target: 151 });

export const errorFixtures: ErrorFixture[] = [
  // --- state ---
  { name: 'delivery after the innings ended', start: done, delivery: bat(0), error: 'INNINGS_OVER' },
  { name: 'innings 2 without a target', start: () => at({ innings: 2 }), delivery: bat(0), error: 'INVALID_STATE' },

  // --- unsupported delivery types ---
  { name: 'unknown delivery kind', start: s0, delivery: { kind: 'penalty', runs: 5, bowler: 'X', wicket: null } as unknown as Delivery, error: 'UNSUPPORTED_DELIVERY' },
  { name: 'unknown no-ball runsAs', start: s0, delivery: { kind: 'noball', runs: 1, runsAs: 'overthrow', bowler: 'X', wicket: null } as unknown as Delivery, error: 'UNSUPPORTED_DELIVERY' },

  // --- run ranges: bat 0-6, byes and leg-byes 1-4, wide 0-4, no-ball bat 0-6, no-ball byes 1-4 ---
  { name: 'bat 7', start: s0, delivery: bat(7), error: 'INVALID_RUNS' },
  { name: 'bat -1', start: s0, delivery: bat(-1), error: 'INVALID_RUNS' },
  { name: 'bat 1.5', start: s0, delivery: bat(1.5), error: 'INVALID_RUNS' },
  { name: 'bye 0', start: s0, delivery: bye(0), error: 'INVALID_RUNS' },
  { name: 'bye 5', start: s0, delivery: bye(5), error: 'INVALID_RUNS' },
  { name: 'leg-bye 0', start: s0, delivery: legbye(0), error: 'INVALID_RUNS' },
  { name: 'wide 5', start: s0, delivery: wide(5), error: 'INVALID_RUNS' },
  { name: 'no-ball bat 7', start: s0, delivery: noball(7, 'bat'), error: 'INVALID_RUNS' },
  { name: 'no-ball bye 0', start: s0, delivery: noball(0, 'bye'), error: 'INVALID_RUNS' },
  { name: 'no-ball leg-bye 5', start: s0, delivery: noball(5, 'legbye'), error: 'INVALID_RUNS' },

  // --- dismissals allowed by delivery type ---
  { name: 'bowled off a wide', start: s0, delivery: wide(0, out('bowled', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'caught off a wide', start: s0, delivery: wide(0, out('caught', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'lbw off a wide', start: s0, delivery: wide(0, out('lbw', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'bowled off a no-ball', start: s0, delivery: noball(0, 'bat', out('bowled', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'stumped off a no-ball', start: s0, delivery: noball(0, 'bat', out('stumped', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'caught off a bye', start: s0, delivery: bye(1, out('caught', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'lbw off a leg-bye', start: s0, delivery: legbye(1, out('lbw', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'caught with runs attached', start: s0, delivery: bat(2, out('caught', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'stumped off a wide with runs attached', start: s0, delivery: wide(1, out('stumped', 'A')), error: 'INVALID_DISMISSAL' },
  { name: 'bowled names the non-striker', start: s0, delivery: bat(0, out('bowled', 'B')), error: 'INVALID_DISMISSAL' },
  { name: 'unknown dismissal kind', start: s0, delivery: bat(0, { kind: 'handled', playerOut: 'A', newBatter: 'C' } as unknown as NonNullable<Delivery['wicket']>), error: 'INVALID_DISMISSAL' },

  // --- free hit: only run-out ---
  { name: 'bowled on a free hit', start: freeHit, delivery: bat(0, out('bowled', 'A')), error: 'FREE_HIT_DISMISSAL' },
  { name: 'stumped off a wide on a free hit', start: freeHit, delivery: wide(0, out('stumped', 'A')), error: 'FREE_HIT_DISMISSAL' },

  // --- players ---
  { name: 'playerOut is not at the crease', start: s0, delivery: bat(0, out('runout', 'Z')), error: 'INVALID_PLAYER' },
  { name: 'no newBatter before the 10th wicket', start: s0, delivery: bat(0, out('bowled', 'A', null)), error: 'INVALID_PLAYER' },
  { name: 'newBatter given on the 10th wicket', start: () => at({ wickets: 9 }), delivery: bat(0, out('bowled', 'A', 'C')), error: 'INVALID_PLAYER' },
  { name: 'newBatter is already batting', start: s0, delivery: bat(0, out('bowled', 'A', 'B')), error: 'INVALID_PLAYER' },
  { name: 'empty bowler id', start: s0, delivery: { kind: 'bat', runs: 0, bowler: '', wicket: null }, error: 'INVALID_PLAYER' },
];

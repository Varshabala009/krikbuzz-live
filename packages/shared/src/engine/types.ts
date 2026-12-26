// Numbering used everywhere inside the system:
// - innings is 1 or 2
// - over and ballInOver are zero-based. Over 14, ballInOver 2 is displayed as 14.3.
// - a wide or no-ball has ballInOver equal to the legal balls already bowled in that over,
//   so it shares its label with the next legal ball.
// OVER_BASE is applied only at the API boundary, never here.

export type PlayerId = string;

export type DismissalKind = 'bowled' | 'caught' | 'lbw' | 'stumped' | 'hitwicket' | 'runout';

export interface Wicket {
  kind: DismissalKind;
  playerOut: PlayerId;
  /** null only when this is the 10th wicket */
  newBatter: PlayerId | null;
}

interface DeliveryBase {
  bowler: PlayerId;
  wicket: Wicket | null;
}

/**
 * One delivery. `runs` never includes the 1-run wide or no-ball penalty:
 * it is the runs taken (or the boundary) on that delivery.
 */
export type Delivery = DeliveryBase &
  (
    | { kind: 'bat'; runs: number } // legal; 0 is a dot ball
    | { kind: 'bye'; runs: number } // legal
    | { kind: 'legbye'; runs: number } // legal
    | { kind: 'wide'; runs: number } // not legal; all runs are wides
    | { kind: 'noball'; runs: number; runsAs: 'bat' | 'bye' | 'legbye' } // not legal
  );

export type DeliveryKind = Delivery['kind'];

export interface Extras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

export interface InningsState {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  /** legal balls in this innings; the scoreboard's overs come from this */
  legalBalls: number;
  /** zero-based over of the NEXT delivery */
  over: number;
  /** legal balls already bowled in `over` (0..5): the NEXT delivery's ballInOver */
  ballInOver: number;
  striker: PlayerId;
  nonStriker: PlayerId;
  /** bowler of the current over; null after an over ends until the next delivery names one */
  bowler: PlayerId | null;
  extras: Extras;
  /** the next delivery is a free hit */
  freeHit: boolean;
}

export type MatchStatus = 'in_progress' | 'innings_complete' | 'match_complete';

export type InningsEndReason = 'all_out' | 'overs_used' | 'target_reached';

export interface MatchResult {
  kind: 'won_by_runs' | 'won_by_wickets' | 'tie';
  /** null for a tie */
  margin: number | null;
}

export interface InningsTotal {
  runs: number;
  wickets: number;
  legalBalls: number;
}

export interface MatchState {
  maxOvers: number;
  /** first-innings runs + 1; set when innings 1 ends */
  target: number | null;
  status: MatchStatus;
  /** why the current innings ended; null while it is in progress */
  endReason: InningsEndReason | null;
  result: MatchResult | null;
  firstInningsTotal: InningsTotal | null;
  current: InningsState;
}

/** Facts about one delivery on its own, as stored in the `balls` table. */
export interface BallFacts {
  legal: boolean;
  batterRuns: number;
  extras: Extras;
  totalRuns: number;
  bowlerRuns: number;
}

export interface Openers {
  striker: PlayerId;
  nonStriker: PlayerId;
}

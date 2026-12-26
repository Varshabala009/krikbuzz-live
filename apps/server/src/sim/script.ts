import { createMatch, MAX_WICKETS, nextState, startInnings } from '@krikbuzz/shared';
import type { Delivery, MatchState, PlayerId } from '@krikbuzz/shared';
import { chooseBowler } from './bowlers.js';
import { SimulatorError } from './errors.js';
import { buildDelivery } from './outcomes.js';
import { checkSeed, mulberry32 } from './prng.js';
import { openersOf, TEAMS } from './teams.js';
import type { Team } from './teams.js';

export const SCRIPT_MAX_OVERS = 20;
/** Once an innings has this many wides and no-balls, no more are drawn: at most 120 + 30 = 150 deliveries. */
export const MAX_EXTRAS_PER_INNINGS = 30;
/** Innings 1 is regenerated if it has no wicket or no boundary; this many tries is far more than needed. */
const MAX_INNINGS_ATTEMPTS = 20;

export interface ScriptEntry {
  /** position in the cycle, 0-based: entry N is the cycle's (N + 1)th stored ball */
  index: number;
  innings: 1 | 2;
  /** this delivery's own zero-based over and ballInOver */
  over: number;
  ballInOver: number;
  striker: PlayerId;
  nonStriker: PlayerId;
  delivery: Delivery;
  /** the engine's state after this delivery */
  state: MatchState;
}

export interface Script {
  seed: number;
  maxOvers: number;
  /** [side batting in innings 1, side batting in innings 2] */
  batting: readonly [Team, Team];
  entries: readonly ScriptEntry[];
}

type Played = Omit<ScriptEntry, 'index'>;

/**
 * The complete, ordered list of deliveries for one cycle (both innings). Pure: the same
 * seed always gives the same script. Every delivery is scored by the engine as it is
 * generated, so the innings end exactly where the list says.
 */
export function generateScript(seed: number): Script {
  checkSeed(seed);
  const rand = mulberry32(seed);
  const batting: readonly [Team, Team] = rand() < 0.5 ? [TEAMS[0], TEAMS[1]] : [TEAMS[1], TEAMS[0]];

  const start = createMatch({ maxOvers: SCRIPT_MAX_OVERS, openers: openersOf(batting[0]) });
  const first = playFirstInnings(rand, start, batting[0], batting[1]);
  const afterFirst = first.at(-1)?.state ?? start;
  const second = playInnings(rand, startInnings(afterFirst, openersOf(batting[1])), batting[1], batting[0]);

  const entries = [...first, ...second].map((played, index) => ({ index, ...played }));
  return { seed, maxOvers: SCRIPT_MAX_OVERS, batting, entries };
}

/** Innings 1 must have at least one wicket and one boundary; regenerate it (still deterministic) until it does. */
function playFirstInnings(rand: () => number, start: MatchState, batting: Team, bowling: Team): Played[] {
  for (let attempt = 0; attempt < MAX_INNINGS_ATTEMPTS; attempt++) {
    const innings = playInnings(rand, start, batting, bowling);
    const hasWicket = innings.some((p) => p.delivery.wicket !== null);
    const hasBoundary = innings.some((p) => isBoundary(p.delivery));
    if (hasWicket && hasBoundary) return innings;
  }
  throw new SimulatorError('GENERATION_FAILED', 'innings 1 had no wicket or no boundary after every attempt');
}

export function isBoundary(d: Delivery): boolean {
  const offBat = d.kind === 'bat' || (d.kind === 'noball' && d.runsAs === 'bat');
  return offBat && (d.runs === 4 || d.runs === 6);
}

function playInnings(rand: () => number, start: MatchState, batting: Team, bowling: Team): Played[] {
  const played: Played[] = [];
  const oversBowled = new Map<PlayerId, number>();
  let lastBowler: PlayerId | null = null;
  let bowler: PlayerId | null = null;
  let extras = 0;
  let state = start;

  while (state.status === 'in_progress') {
    const cur = state.current;
    if (cur.bowler === null) {
      // a new over (or the innings' first): the engine clears the bowler after each over
      lastBowler = bowler;
      bowler = chooseBowler(rand, bowling.bowlers, oversBowled, lastBowler);
      oversBowled.set(bowler, (oversBowled.get(bowler) ?? 0) + 1);
    }
    if (bowler === null) throw new Error('unreachable: a bowler is chosen at the start of every over');

    const nextBatter = batting.players[cur.wickets + 2] ?? null;
    let delivery = buildDelivery(rand, {
      state: cur, bowler, nextBatter, allowExtras: extras < MAX_EXTRAS_PER_INNINGS,
    });
    delivery = avoidWinOnLastWicket(state, delivery);

    const next = nextState(state, delivery);
    played.push({
      innings: cur.innings, over: cur.over, ballInOver: cur.ballInOver,
      striker: cur.striker, nonStriker: cur.nonStriker, delivery, state: next,
    });
    if (delivery.kind === 'wide' || delivery.kind === 'noball') extras += 1;
    state = next;
  }
  return played;
}

/**
 * Rule: an innings never ends with the target reached and the 10th wicket on the same ball
 * (the engine would report "won by 0 wickets"). If a delivery would do both, its wicket is
 * removed and its runs are kept.
 */
export function avoidWinOnLastWicket(state: MatchState, delivery: Delivery): Delivery {
  if (delivery.wicket === null || state.current.innings !== 2) return delivery;
  const next = nextState(state, delivery);
  if (next.endReason === 'target_reached' && next.current.wickets === MAX_WICKETS) {
    return { ...delivery, wicket: null };
  }
  return delivery;
}

/**
 * Index of the first delivery of the second-to-last over of an innings. Predictions for the
 * next innings' over 0 open here, so the window is at least one full over (design-spec §6).
 *
 * Short innings: if the innings ends in its first over there is no second-to-last over; the
 * window then opens at the innings' first delivery and is shorter than one over. With the
 * script's weights this practically never happens.
 */
export function firstOverWindowStart(
  script: { entries: readonly Pick<ScriptEntry, 'index' | 'innings' | 'over'>[] },
  innings: 1 | 2,
): number {
  const ofInnings = script.entries.filter((e) => e.innings === innings);
  const last = ofInnings.at(-1);
  if (last === undefined) throw new Error(`the script has no innings ${innings}`);
  const windowOver = Math.max(last.over - 1, 0);
  const start = ofInnings.find((e) => e.over === windowOver);
  if (start === undefined) throw new Error('unreachable: every over before the last has deliveries');
  return start.index;
}

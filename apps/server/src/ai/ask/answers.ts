import { batterFigures, bowlerFigures, formatOvers, formatRate } from '@krikbuzz/shared';
import type { Delivery, MatchState } from '@krikbuzz/shared';

/** A stored ball of the current cycle, as the Ask query reads it. */
export interface AskBall {
  seq: number;
  innings: 1 | 2;
  over: number;
  ball_in_over: number;
  legal: boolean;
  striker: string;
  non_striker: string;
  bowler: string;
  batter_runs: number;
  total_runs: number;
  player_out: string | null;
  delivery: Delivery;
  state: MatchState;
}

export interface Evidence {
  seq: number;
  /** "Inn 1, 4.3" */
  label: string;
  text: string;
}

export interface Answer {
  answer: string;
  /** how the number was computed, in words */
  computation: string;
  /** the stored balls it came from (at most MAX_EVIDENCE, the most relevant) */
  evidence: Evidence[];
}

export const MAX_EVIDENCE = 12;

const label = (b: AskBall) => `Inn ${b.innings}, ${b.over}.${b.ball_in_over + 1}`;

function describe(b: AskBall): string {
  const d = b.delivery;
  const what = d.wicket ? `OUT (${d.wicket.playerOut}, ${d.wicket.kind === 'runout' ? 'run out' : d.wicket.kind})`
    : d.kind === 'wide' ? `wide, ${b.total_runs}`
      : d.kind === 'noball' ? `no-ball, ${b.total_runs}`
        : d.kind === 'bye' || d.kind === 'legbye' ? `${b.total_runs} ${d.kind === 'bye' ? 'bye' : 'leg-bye'}${b.total_runs === 1 ? '' : 's'}`
          : `${b.batter_runs} run${b.batter_runs === 1 ? '' : 's'}`;
  return `${b.bowler} to ${b.striker}: ${what}`;
}

const evidence = (balls: readonly AskBall[]): Evidence[] => balls.slice(-MAX_EVIDENCE).map((b) => ({ seq: b.seq, label: label(b), text: describe(b) }));
const figureInput = (balls: readonly AskBall[]) => balls.map((b) => ({ striker: b.striker, nonStriker: b.non_striker, delivery: b.delivery }));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

/** Every answer covers one loop of the simulated match only: mixing loops gives meaningless totals. */
export const NO_BALLS: Answer = { answer: 'No balls have been bowled in this loop of the match yet.', computation: 'There are no stored balls for the current cycle.', evidence: [] };

export function currentScore(balls: readonly AskBall[]): Answer {
  const last = balls.at(-1);
  if (!last) return NO_BALLS;
  const s = last.state;
  const c = s.current;
  let answer = `Innings ${c.innings}: ${c.runs}/${c.wickets} after ${formatOvers(c.legalBalls)} overs.`;
  if (s.target !== null && s.status === 'in_progress') answer += ` Target ${s.target}: ${s.target - c.runs} more needed.`;
  return { answer, computation: `The score stored with the latest ball (seq ${last.seq}).`, evidence: evidence([last]) };
}

export function batter(balls: readonly AskBall[], player: string): Answer {
  const mine = balls.filter((b) => b.striker === player || b.non_striker === player);
  const f = batterFigures(figureInput(balls)).find((x) => x.player === player);
  if (!f || mine.length === 0) return { answer: `${player} has not batted yet in this loop of the match.`, computation: `No stored ball of the current cycle has ${player} at the crease.`, evidence: [] };
  const faced = balls.filter((b) => b.striker === player);
  const out = balls.find((b) => b.player_out === player);
  return {
    answer: `${player} has ${plural(f.runs, 'run')} from ${plural(f.balls, 'ball')}${f.out ? ', and is out' : ', not out'}.`,
    computation: `Runs off the bat on every ball ${player} faced, and balls faced counting every delivery except wides (${faced.length} stored balls).`,
    evidence: evidence(out ? [...faced.filter((b) => b.batter_runs > 0), out].sort((a, b) => a.seq - b.seq) : faced.filter((b) => b.batter_runs > 0)),
  };
}

export function topScorer(balls: readonly AskBall[]): Answer {
  if (balls.length === 0) return NO_BALLS;
  const figures = batterFigures(figureInput(balls));
  const best = Math.max(...figures.map((f) => f.runs));
  const leaders = figures.filter((f) => f.runs === best);
  const names = leaders.map((f) => `${f.player} (${f.runs} from ${f.balls} balls)`).join(' and ');
  const leaderNames = new Set(leaders.map((f) => f.player));
  return {
    answer: leaders.length > 1 ? `Joint top scorers: ${names}.` : `Top scorer: ${names}.`,
    computation: `Runs off the bat for every batter across all ${balls.length} stored balls of this loop, highest first.`,
    evidence: evidence(balls.filter((b) => leaderNames.has(b.striker) && b.batter_runs > 0)),
  };
}

export function bowler(balls: readonly AskBall[], player: string): Answer {
  const f = bowlerFigures(figureInput(balls)).find((x) => x.player === player);
  if (!f) return { answer: `${player} has not bowled yet in this loop of the match.`, computation: `No stored ball of the current cycle was bowled by ${player}.`, evidence: [] };
  const theirs = balls.filter((b) => b.bowler === player);
  return {
    answer: `${player}: ${f.wickets}/${f.runs} from ${formatOvers(f.legalBalls)} overs.`,
    computation: 'Wickets credited to the bowler (not run-outs) and runs charged to the bowler (no byes or leg-byes), from every ball they bowled.',
    evidence: evidence(theirs.filter((b) => b.delivery.wicket || b.total_runs >= 4)),
  };
}

export function bestBowler(balls: readonly AskBall[]): Answer {
  const figures = bowlerFigures(figureInput(balls));
  if (figures.length === 0) return NO_BALLS;
  const sorted = [...figures].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  const top = sorted[0]!;
  return {
    answer: `${top.player} has the best figures: ${top.wickets}/${top.runs} from ${formatOvers(top.legalBalls)} overs.`,
    computation: 'Most wickets credited to the bowler, then fewest runs conceded, across all stored balls of this loop.',
    evidence: evidence(balls.filter((b) => b.bowler === top.player && b.delivery.wicket && b.delivery.wicket.kind !== 'runout')),
  };
}

/** `over` is the over as people count it (1 is the first over); stored overs are zero-based. */
export function overRuns(balls: readonly AskBall[], innings: 1 | 2, over: number): Answer {
  const these = balls.filter((b) => b.innings === innings && b.over === over - 1);
  if (these.length === 0) return { answer: `The ${ordinal(over)} over of innings ${innings} has not been bowled yet.`, computation: 'No stored balls for that over in the current cycle.', evidence: [] };
  const runs = these.reduce((sum, b) => sum + b.total_runs, 0);
  const legal = these.filter((b) => b.legal).length;
  const wickets = these.filter((b) => b.delivery.wicket).length;
  return {
    answer: `The ${ordinal(over)} over of innings ${innings} went for ${plural(runs, 'run')}${wickets ? ` and ${plural(wickets, 'wicket')}` : ''}${legal < 6 ? ` (${legal} legal balls so far)` : ''}.`,
    computation: `Total runs, extras included, of the ${these.length} stored deliveries in that over.`,
    evidence: evidence(these),
  };
}

export function overRange(balls: readonly AskBall[], innings: 1 | 2, from: number, to: number): Answer {
  const these = balls.filter((b) => b.innings === innings && b.over >= from - 1 && b.over <= to - 1);
  if (these.length === 0) return { answer: `Overs ${from} to ${to} of innings ${innings} have not been bowled yet.`, computation: 'No stored balls for those overs in the current cycle.', evidence: [] };
  const runs = these.reduce((sum, b) => sum + b.total_runs, 0);
  return {
    answer: `Overs ${from} to ${to} of innings ${innings} went for ${plural(runs, 'run')}.`,
    computation: `Total runs, extras included, of the ${these.length} stored deliveries in those overs.`,
    evidence: evidence(these.filter((b) => b.total_runs >= 4 || b.delivery.wicket)),
  };
}

export function lastOver(balls: readonly AskBall[]): Answer {
  const last = balls.at(-1);
  if (!last) return NO_BALLS;
  // the last completed over: the current one if it just ended, else the one before it
  const complete = last.legal && last.ball_in_over === 5;
  const over = complete ? last.over : last.over - 1;
  if (over < 0) return { answer: `No over of innings ${last.innings} has been completed yet.`, computation: 'The latest ball is in the first over.', evidence: [] };
  return overRuns(balls, last.innings, over + 1);
}

export function wickets(balls: readonly AskBall[]): Answer {
  const last = balls.at(-1);
  if (!last) return NO_BALLS;
  const innings = last.innings;
  const fallen = balls.filter((b) => b.innings === innings && b.delivery.wicket);
  return {
    answer: `${plural(fallen.length, 'wicket')} down in innings ${innings}${fallen.length ? `: ${fallen.map((b) => b.player_out).join(', ')}` : ''}.`,
    computation: `Stored balls of innings ${innings} with a dismissal.`,
    evidence: evidence(fallen),
  };
}

export function runRate(balls: readonly AskBall[]): Answer {
  const last = balls.at(-1);
  if (!last) return NO_BALLS;
  const c = last.state.current;
  const rate = c.legalBalls === 0 ? 0 : (c.runs / c.legalBalls) * 6;
  let answer = `Run rate ${formatRate(rate)} (${c.runs} runs from ${formatOvers(c.legalBalls)} overs).`;
  const s = last.state;
  if (s.target !== null && s.status === 'in_progress') {
    const ballsLeft = s.maxOvers * 6 - c.legalBalls;
    const need = s.target - c.runs;
    if (ballsLeft > 0) answer += ` Required rate ${formatRate((need / ballsLeft) * 6)} (${need} from ${ballsLeft} balls).`;
  }
  return { answer, computation: 'Runs divided by legal balls, times 6, from the score stored with the latest ball.', evidence: evidence([last]) };
}

// ---- "why" questions: code compares stored numbers and states the rule; it never names a cause ----

/** The balls of the current innings (the innings of the latest stored ball). */
function currentInnings(balls: readonly AskBall[]): AskBall[] {
  const last = balls.at(-1);
  return last ? balls.filter((b) => b.innings === last.innings) : [];
}
const sumRuns = (bs: readonly AskBall[]) => bs.reduce((s, b) => s + b.total_runs, 0);
const countWickets = (bs: readonly AskBall[]) => bs.filter((b) => b.delivery.wicket).length;
const legalCount = (bs: readonly AskBall[]) => bs.filter((b) => b.legal).length;
const rate = (runs: number, legal: number) => (legal === 0 ? 0 : (runs / legal) * 6);
const NO_CAUSE = 'The stored balls show what changed, not why.';

export const MOMENTUM_WINDOW = 12;

/**
 * Splits an innings into the last `size` legal balls and the `size` before them, walking back
 * from the latest ball. A wide or no-ball counts with the legal ball that follows it, and one
 * after the latest legal ball counts with the latest group.
 */
export function lastTwoWindows(innings: readonly AskBall[], size = MOMENTUM_WINDOW): { recent: AskBall[]; before: AskBall[] } | null {
  const recent: AskBall[] = [];
  const before: AskBall[] = [];
  let legalSeen = 0;
  for (let i = innings.length - 1; i >= 0; i--) {
    const b = innings[i]!;
    if (b.legal) legalSeen += 1;
    if (legalSeen <= size) recent.unshift(b);
    else if (legalSeen <= size * 2) before.unshift(b);
    else break;
  }
  return legalCount(before) === size ? { recent, before } : null;
}

const groupText = (runs: number, wkts: number) => `${plural(runs, 'run')} and ${plural(wkts, 'wicket')}`;

export function momentum(balls: readonly AskBall[]): Answer {
  const inn = currentInnings(balls);
  if (inn.length === 0) return NO_BALLS;
  const n = inn[0]!.innings;
  const split = lastTwoWindows(inn);
  if (!split) {
    const legal = legalCount(inn);
    return {
      answer: `Too few balls to compare yet: innings ${n} has ${plural(legal, 'legal ball')}, and the comparison needs ${MOMENTUM_WINDOW * 2} (the last ${MOMENTUM_WINDOW} and the ${MOMENTUM_WINDOW} before).`,
      computation: `Counted the legal balls of innings ${n}. The comparison needs two groups of ${MOMENTUM_WINDOW}.`,
      evidence: evidence(inn),
    };
  }
  const r = { runs: sumRuns(split.recent), wkts: countWickets(split.recent) };
  const p = { runs: sumRuns(split.before), wkts: countWickets(split.before) };
  const diff = r.runs - p.runs;
  const runsPart = diff > 0 ? `${plural(diff, 'run')} more` : diff < 0 ? `${plural(-diff, 'run')} fewer` : 'the same number of runs';
  const wktsPart = r.wkts > p.wkts ? `${plural(r.wkts - p.wkts, 'wicket')} more fell` : r.wkts < p.wkts ? `${plural(p.wkts - r.wkts, 'wicket')} fewer fell` : 'the same number of wickets fell';
  return {
    answer: `In innings ${n}, the last ${MOMENTUM_WINDOW} legal balls went for ${groupText(r.runs, r.wkts)} (${formatRate(rate(r.runs, MOMENTUM_WINDOW))} an over). `
      + `The ${MOMENTUM_WINDOW} before went for ${groupText(p.runs, p.wkts)} (${formatRate(rate(p.runs, MOMENTUM_WINDOW))} an over). `
      + `So ${runsPart} came, and ${wktsPart}. ${NO_CAUSE}`,
    computation: `Runs (extras included) and wickets in the last ${MOMENTUM_WINDOW} legal balls of innings ${n}, against the ${MOMENTUM_WINDOW} legal balls before them. A wide or no-ball counts with the legal ball after it. Rate = runs ÷ ${MOMENTUM_WINDOW} × 6.`,
    evidence: evidence([...split.before, ...split.recent].filter((b) => b.delivery.wicket || b.batter_runs >= 4)),
  };
}

export const MIN_BALLS_FOR_RATE = 6;

export function sinceLastWicket(balls: readonly AskBall[]): Answer {
  const inn = currentInnings(balls);
  if (inn.length === 0) return NO_BALLS;
  const n = inn[0]!.innings;
  const at = inn.map((b) => Boolean(b.delivery.wicket)).lastIndexOf(true);
  if (at < 0) return { answer: `No wicket has fallen in innings ${n} yet.`, computation: `No stored ball of innings ${n} has a dismissal.`, evidence: evidence(inn.slice(-1)) };
  const wicket = inn[at]!;
  const upTo = inn.slice(0, at + 1);
  const after = inn.slice(at + 1);
  const b = { runs: sumRuns(upTo), legal: legalCount(upTo) };
  const a = { runs: sumRuns(after), legal: legalCount(after) };
  const head = `The last wicket was ${wicket.player_out} at ${label(wicket)}. Up to and including that ball: ${plural(b.runs, 'run')} from ${plural(b.legal, 'legal ball')}, ${formatRate(rate(b.runs, b.legal))} an over.`;
  let tail: string;
  if (a.legal === 0) tail = ' No legal ball has been bowled since, so there is nothing to compare yet.';
  else {
    tail = ` Since then: ${plural(a.runs, 'run')} from ${plural(a.legal, 'legal ball')}, ${formatRate(rate(a.runs, a.legal))} an over.`;
    if (a.legal < MIN_BALLS_FOR_RATE) tail += ` That is only ${plural(a.legal, 'legal ball')}, too few for the rate to mean much.`;
    else tail += ` ${NO_CAUSE}`;
  }
  return {
    answer: head + tail,
    computation: `Run rate = runs (extras included) ÷ legal balls × 6, for innings ${n} up to and including the latest wicket, and for the balls after it. Under ${MIN_BALLS_FOR_RATE} legal balls is called too few.`,
    evidence: evidence([wicket, ...after]),
  };
}

export const MIN_BALLS_FOR_PRESSURE = 6;

export interface PressureFigures { player: string; runs: number; balls: number; dots: number; strikeRate: number }

/** Runs, balls faced (wides excluded, like the scorecard), dot balls and strike rate in one innings. */
export function pressureFigures(innings: readonly AskBall[], player: string): PressureFigures {
  const faced = innings.filter((b) => b.striker === player && b.delivery.kind !== 'wide');
  const runs = faced.reduce((s, b) => s + b.batter_runs, 0);
  const dots = faced.filter((b) => b.batter_runs === 0).length;
  return { player, runs, balls: faced.length, dots, strikeRate: faced.length === 0 ? 0 : (runs / faced.length) * 100 };
}

const sr = (x: number) => x.toFixed(1);
const PRESSURE_RULE = `Rule: the batter with the lower strike rate (runs per 100 balls faced) is under more pressure; if equal, the one with more dot balls. Each needs at least ${MIN_BALLS_FOR_PRESSURE} balls faced.`;

export function pressure(balls: readonly AskBall[]): Answer {
  const last = balls.at(-1);
  if (!last) return NO_BALLS;
  if (last.state.status !== 'in_progress') {
    return { answer: 'No innings is in progress right now, so there are no current batters to compare.', computation: 'The match state stored with the latest ball is not in progress.', evidence: evidence([last]) };
  }
  const inn = currentInnings(balls);
  const pair = [last.state.current.striker, last.state.current.nonStriker];
  const [x, y] = pair.map((p) => pressureFigures(inn, p)) as [PressureFigures, PressureFigures];
  const line = (f: PressureFigures) => `${f.player} ${f.runs} from ${plural(f.balls, 'ball')} (strike rate ${sr(f.strikeRate)}, ${plural(f.dots, 'dot ball')})`;
  const figures = `${line(x)}; ${line(y)}.`;
  const theirBalls = inn.filter((b) => pair.includes(b.striker));
  const ev = evidence(theirBalls);
  const computation = `${PRESSURE_RULE} Balls faced exclude wides; a dot ball is one faced with no runs off the bat. Current batters from the state stored with the latest ball.`;
  const short = [x, y].filter((f) => f.balls < MIN_BALLS_FOR_PRESSURE);
  if (short.length > 0) {
    return {
      answer: `Too few balls to say: ${short.map((f) => `${f.player} has faced ${plural(f.balls, 'ball')}`).join(' and ')}, and the rule needs at least ${MIN_BALLS_FOR_PRESSURE} each. ${figures}`,
      computation, evidence: ev,
    };
  }
  const byRate = x.strikeRate - y.strikeRate;
  const under = byRate < 0 ? x : byRate > 0 ? y : x.dots > y.dots ? x : y.dots > x.dots ? y : null;
  const verdict = under === null
    ? 'By this rule neither is under more pressure: same strike rate and same dot balls.'
    : `By this rule, ${under.player} is under more pressure${byRate === 0 ? ' (same strike rate, more dot balls)' : ' (lower strike rate)'}.`;
  return { answer: `${verdict} ${figures} This is a rule about scoring, not about how they feel.`, computation, evidence: ev };
}

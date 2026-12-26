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

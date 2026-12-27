import type { BallDto } from '@krikbuzz/shared';
import { endsOver, eventOf } from './overView.js';

/**
 * The spoken lines of the commentary voice: written for the ear, like a TV commentator, never
 * the feed text read out. Every number comes from the balls the server sent. A wording that
 * needs a fact (a batter's runs and balls, "another six", "on fire", the runs in the over) is
 * used only when the held balls prove that fact; otherwise it is not a candidate. Nothing about
 * shot directions, catches, fielders or the crowd.
 */

export type LineKind =
  | 'six' | 'four' | 'wicket' | 'overEnd' | 'inningsEnd' | 'matchEnd'
  | 'dot' | 'single' | 'runs' | 'wide' | 'noball' | 'byes';

/** A batter's figures after a ball: runs, balls faced (every delivery but a wide), fours, sixes. */
export interface Figures { runs: number; balls: number; fours: number; sixes: number }

export interface Facts {
  ball: BallDto;
  /** spoken names: first names, unless two people at the crease share one */
  striker: string;
  nonStriker: string;
  bowler: string;
  out: string | null;
  newBatter: string | null;
  /** "98 for 1" */
  score: string;
  /** the striker's figures before and after this ball; null unless this innings is held from its first ball */
  bat: { before: Figures; after: Figures } | null;
  /** the dismissed batter's figures after this ball, under the same rule */
  outFigures: Figures | null;
  /** the ball just before, in the same innings and loop; null if not held */
  prev: BallDto | null;
  /** runs in this over so far (extras included), when the over's start is held */
  overRuns: number | null;
  /** who faces next, from the server's score; null once the innings is over */
  nextOnStrike: string | null;
  /** the chase after this ball, while it is on */
  chase: { need: number; balls: number } | null;
}

const sameRun = (a: BallDto, b: BallDto) => a.cycle === b.cycle && a.innings === b.innings && a.seq === b.seq - 1;
/** the ball is the innings' (or loop's) first: its own figures are the whole score */
const opens = (b: BallDto) => b.score.innings === b.innings && b.score.runs === b.totalRuns
  && b.score.wickets === (b.wicket ? 1 : 0) && b.score.legalBalls === (b.legal ? 1 : 0);
const empty = (): Figures => ({ runs: 0, balls: 0, fours: 0, sixes: 0 });
const first = (name: string) => name.split(/\s+/)[0] || name;

/** The exact facts about the last held ball. */
export function factsOf(held: readonly BallDto[]): Facts | null {
  const ball = held.at(-1);
  if (!ball) return null;
  // the unbroken run of held balls that ends with this one
  let start = held.length - 1;
  while (start > 0 && sameRun(held[start - 1]!, held[start]!)) start--;
  const chain = held.slice(start);
  const fromStart = opens(chain[0]!);

  let before: Figures | null = null;
  let after: Figures | null = null;
  let outFigures: Figures | null = null;
  if (fromStart) {
    const figs = new Map<string, Figures>();
    const get = (p: string) => { let f = figs.get(p); if (!f) { f = empty(); figs.set(p, f); } return f; };
    chain.forEach((b, i) => {
      const f = get(b.striker);
      if (i === chain.length - 1) before = { ...f };
      f.runs += b.batterRuns;
      if (b.extraType !== 'wide') f.balls += 1;
      if (b.batterRuns === 4) f.fours += 1;
      if (b.batterRuns === 6) f.sixes += 1;
    });
    after = { ...get(ball.striker) };
    if (ball.wicket) outFigures = { ...get(ball.wicket.playerOut) };
  }

  // runs in the over: the score now minus the score after the previous over's last ball
  let overRuns: number | null = null;
  const lastOfPrev = [...chain].reverse().find((b) => b.over < ball.over);
  if (lastOfPrev) overRuns = lastOfPrev.over === ball.over - 1 ? ball.score.runs - lastOfPrev.score.runs : null;
  else if (fromStart && ball.over === 0) overRuns = ball.score.runs;

  const people = [ball.striker, ball.nonStriker, ball.wicket?.newBatter ?? ''].filter(Boolean);
  const say = (name: string) => (people.filter((p) => p !== name && first(p) === first(name)).length ? name : first(name));
  const live = ball.score.status === 'in_progress';
  const r = ball.score.required;
  return {
    ball,
    striker: say(ball.striker),
    nonStriker: say(ball.nonStriker),
    bowler: first(ball.bowler),
    out: ball.wicket ? say(ball.wicket.playerOut) : null,
    newBatter: ball.wicket?.newBatter ? say(ball.wicket.newBatter) : null,
    score: `${ball.score.runs} for ${ball.score.wickets}`,
    bat: before && after ? { before, after } : null,
    outFigures,
    prev: chain.length > 1 ? chain.at(-2)! : null,
    overRuns,
    nextOnStrike: live && ball.score.innings === ball.innings ? say(ball.score.striker) : null,
    chase: live && ball.innings === 2 && r && r.runsNeeded > 0 && r.ballsLeft > 0 ? { need: r.runsNeeded, balls: r.ballsLeft } : null,
  };
}

// ---- saying numbers ----
const WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "1 run", "12 runs" */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "two", "five": small numbers as words, bigger as digits */
const word = (n: number) => WORD[n] ?? String(n);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const DISMISSAL: Record<string, string> = {
  bowled: 'bowled', caught: 'caught', lbw: 'out lbw', stumped: 'stumped', runout: 'run out', hitwicket: 'out hit wicket',
};

// ---- the proven facts that some wordings need ----
const onFire = (f: Facts) => !!f.bat && f.bat.after.runs >= 20 && f.bat.after.balls > 0 && (f.bat.after.runs / f.bat.after.balls) * 100 >= 180;
const milestone = (f: Facts) => (f.bat ? [100, 50].find((m) => f.bat!.before.runs < m && f.bat!.after.runs >= m) ?? null : null);
const markWord = (m: number) => (m === 100 ? 'a hundred' : 'fifty');
const prevBoundary = (f: Facts) => !!f.prev && (f.prev.batterRuns === 4 || f.prev.batterRuns === 6);
const creditsBowler = (f: Facts) => !!f.ball.wicket && f.ball.wicket.type !== 'runout';

type Wording = (f: Facts) => string | null;
/** a wording and whether it rests on a special, proven fact (those are preferred) */
interface W { say: Wording; rich?: boolean }
const plain = (say: Wording): W => ({ say });
const rich = (say: Wording): W => ({ say, rich: true });

export const WORDINGS: Record<LineKind, W[]> = {
  six: [
    plain((f) => `Oh, that's massive! ${f.striker} sends it all the way for six!`),
    plain((f) => `Six! What a strike from ${f.striker}, and that takes them to ${f.score}!`),
    plain((f) => `That is huge! Six more for ${f.striker}, and the score moves to ${f.score}!`),
    plain((f) => `Bang! ${f.striker} clears the rope, and that's six off ${f.bowler}!`),
    plain((f) => `Maximum! ${f.striker} goes big, and that's six more to the total!`),
    plain((f) => `${f.striker} lifts that one over the rope for six! They are ${f.score} now.`),
    plain((f) => `Six runs! ${f.striker} has hit that one out of the park off ${f.bowler}!`),
    rich((f) => (onFire(f) && f.bat!.before.sixes > 0 ? `Oh, that's massive! ${f.striker} is on fire! Another six, and ${f.striker} races to ${f.bat!.after.runs} off just ${count(f.bat!.after.balls, 'ball')}!` : null)),
    rich((f) => (f.bat && f.bat.before.sixes > 0 ? `Another six for ${f.striker}! That's ${word(f.bat.after.sixes)} sixes now, and ${f.bat.after.runs} off ${count(f.bat.after.balls, 'ball')}!` : null)),
    rich((f) => (f.bat && f.bat.after.runs >= 10 ? `Six! ${f.striker} moves to ${f.bat.after.runs} from just ${count(f.bat.after.balls, 'ball')} with that one!` : null)),
    rich((f) => (onFire(f) ? `${f.striker} is on fire! Six more, and that's ${f.bat!.after.runs} runs from ${count(f.bat!.after.balls, 'ball')}!` : null)),
    rich((f) => (f.prev?.batterRuns === 6 ? `Back-to-back sixes! ${f.striker} is taking ${f.bowler} apart here!` : null)),
    rich((f) => { const m = milestone(f); return m ? `Six, and that brings up ${markWord(m)} for ${f.striker}! What a way to get there!` : null; }),
    rich((f) => { const m = milestone(f); return m ? `Up to ${m} in style! ${f.striker} gets there with a huge six!` : null; }),
  ],
  four: [
    plain((f) => `Cracking shot! Four more to ${f.striker}, and the pressure is right back on ${f.bowler}!`),
    plain((f) => `Four! ${f.striker} finds the boundary, and they move along to ${f.score}!`),
    plain((f) => `That's beautifully timed by ${f.striker}, and it races away for four!`),
    plain((f) => `Shot! ${f.striker} picks up four more, and that's ${f.score} now!`),
    plain((f) => `Four runs to ${f.striker}! The field has no answer to that one!`),
    plain((f) => `Boundary! ${f.striker} gets four, and the score ticks on to ${f.score}!`),
    plain((f) => `Lovely stuff from ${f.striker}! That's four, and ${f.bowler} will not enjoy that!`),
    rich((f) => (f.bat && f.bat.before.fours + f.bat.before.sixes > 0 ? `Another boundary for ${f.striker}! That's ${f.bat.after.runs} off ${count(f.bat.after.balls, 'ball')} now!` : null)),
    rich((f) => (prevBoundary(f) ? `Back-to-back boundaries! ${f.striker} is right on top of ${f.bowler} now!` : null)),
    rich((f) => (f.bat && f.bat.after.runs >= 10 ? `Four more! ${f.striker} moves along nicely to ${f.bat.after.runs} from ${count(f.bat.after.balls, 'ball')}!` : null)),
    rich((f) => (onFire(f) ? `${f.striker} is on fire! Four more, and that's ${f.bat!.after.runs} from just ${count(f.bat!.after.balls, 'ball')}!` : null)),
    rich((f) => { const m = milestone(f); return m ? `Four, and that's ${markWord(m)} for ${f.striker}! A superb knock, and well deserved!` : null; }),
    rich((f) => { const m = milestone(f); return m ? `Four to bring up ${markWord(m)}! What an innings this is from ${f.striker}!` : null; }),
    rich((f) => (f.bat && f.bat.before.fours > 0 ? `Four more for ${f.striker}, and that is ${word(f.bat.after.fours)} fours in the innings now!` : null)),
  ],
  wicket: [
    plain((f) => `Gone! ${f.out} has to walk back, and they are ${f.score} now!`),
    plain((f) => `That's out! ${f.out} is ${DISMISSAL[f.ball.wicket!.type]}, and the score reads ${f.score}.`),
    plain((f) => `Wicket! ${f.out} is ${DISMISSAL[f.ball.wicket!.type]}, and that's a big moment in this game!`),
    plain((f) => `Oh, that is out! ${f.out} goes, and they slip to ${f.score}!`),
    plain((f) => `Gone! ${f.out} is ${DISMISSAL[f.ball.wicket!.type]}! That's ${word(f.ball.score.wickets)} down now.`),
    plain((f) => `And that's the end of ${f.out}! The score is ${f.score} now.`),
    rich((f) => (f.newBatter ? `Breakthrough! ${f.out} is ${DISMISSAL[f.ball.wicket!.type]}, and ${f.newBatter} walks out to the middle.` : null)),
    rich((f) => (f.outFigures && f.outFigures.runs >= 30 ? `Gone! Huge wicket! ${f.out} has to walk back for ${f.outFigures.runs}!` : null)),
    rich((f) => (f.outFigures && creditsBowler(f) ? `${f.bowler} strikes! ${f.out} is ${DISMISSAL[f.ball.wicket!.type]} for ${f.outFigures.runs} off ${count(f.outFigures.balls, 'ball')}!` : null)),
    rich((f) => (f.outFigures && f.newBatter ? `Wicket! ${f.out} falls for ${f.outFigures.runs}, and ${f.newBatter} is the new batter in.` : null)),
    rich((f) => (f.outFigures?.runs === 0 ? `Out for a duck! ${f.out} goes without scoring, and that hurts them!` : null)),
    rich((f) => (creditsBowler(f) ? `What a moment! ${f.bowler} gets ${f.out}, and they are ${f.score}!` : null)),
    rich((f) => (f.ball.wicket?.type === 'runout' ? `Run out! ${f.out} is short of the ground, and has to go!` : null)),
    rich((f) => (f.ball.wicket?.type === 'bowled' ? `Bowled! ${f.bowler} hits the stumps, and ${f.out} has to go!` : null)),
    rich((f) => (f.outFigures && f.outFigures.runs > 0 ? `Gone! ${f.out} walks back for ${f.outFigures.runs} from ${count(f.outFigures.balls, 'ball')}, and they are ${f.score}.` : null)),
  ],
  overEnd: [
    plain((f) => `That's the end of over ${f.ball.over + 1}, and the score is ${f.score}.`),
    plain((f) => `Over ${f.ball.over + 1} is done, and they are ${f.score} at this stage.`),
    plain((f) => `And that completes over ${f.ball.over + 1}. The scoreboard reads ${f.score}.`),
    plain((f) => `End of the over, and they are ${f.score} after ${count(f.ball.over + 1, 'over')}.`),
    plain((f) => `That's ${count(f.ball.over + 1, 'over')} gone, and the total stands at ${f.score}.`),
    plain((f) => `Time for a change of ends, with the score on ${f.score}.`),
    rich((f) => (f.overRuns !== null ? `End of the over, ${count(f.overRuns, 'run')} from it. They move to ${f.score}.` : null)),
    rich((f) => (f.overRuns !== null && f.overRuns >= 12 ? `A big over, ${count(f.overRuns, 'run')} from it! They are ${f.score} now.` : null)),
    rich((f) => (f.overRuns !== null && f.overRuns > 0 && f.overRuns <= 4 ? `A quiet over, just ${count(f.overRuns, 'run')} from it. They are ${f.score}.` : null)),
    rich((f) => (f.overRuns === 0 ? `Not a single run from that over, and they stay on ${f.score}.` : null)),
    rich((f) => (f.chase ? `End of the over. They need ${f.chase.need} from ${count(f.chase.balls, 'ball')} now.` : null)),
    rich((f) => (f.chase && f.overRuns !== null ? `${cap(count(f.overRuns, 'run'))} from that over, and now it's ${f.chase.need} needed from ${f.chase.balls}.` : null)),
  ],
  inningsEnd: [
    plain((f) => `That's the end of the innings! They finish on ${f.score}.`),
    plain((f) => `And that is the innings done, with ${f.score} on the board.`),
    plain((f) => `The innings is over, and they have posted ${f.score}.`),
    plain((f) => `That wraps up the innings. The final total is ${f.score}.`),
    plain((f) => `The innings ends at ${f.score}, and the target is ${f.ball.score.runs + 1}.`),
    plain((f) => `${f.ball.score.runs + 1} to win, then! The innings closes on ${f.score}.`),
    rich((f) => (f.ball.score.endReason === 'all_out' ? `They are all out for ${f.ball.score.runs}! That's the end of the innings.` : null)),
  ],
  matchEnd: [
    plain((f) => `That's the end of the match, with the final score at ${f.score}.`),
    plain((f) => `And that's the match over! It finishes on ${f.score}.`),
    plain((f) => `The match is complete, and the last score is ${f.score}.`),
    plain((f) => `That brings the curtain down on this match, at ${f.score}.`),
    plain((f) => `What a contest that was, and it ends with the score on ${f.score}.`),
    plain((f) => `The last ball is bowled, and the match finishes at ${f.score}.`),
    rich((f) => { const r = f.ball.score.result; return r?.kind === 'won_by_wickets' && r.margin ? `That's the game! They chase it down and win by ${count(r.margin, 'wicket')}!` : null; }),
    rich((f) => { const r = f.ball.score.result; return r?.kind === 'won_by_wickets' && r.margin ? `And it's all over! Victory by ${count(r.margin, 'wicket')}, the chase is complete!` : null; }),
    rich((f) => { const r = f.ball.score.result; return r?.kind === 'won_by_runs' && r.margin ? `That's the match! The bowling side defends it and wins by ${count(r.margin, 'run')}!` : null; }),
    rich((f) => { const r = f.ball.score.result; return r?.kind === 'won_by_runs' && r.margin ? `It's all over! The chase falls short, by ${count(r.margin, 'run')} in the end!` : null; }),
    rich((f) => (f.ball.score.result?.kind === 'tie' ? `It's a tie! The scores are level, what a finish to this match!` : null)),
    rich((f) => (f.ball.score.result?.kind === 'tie' ? `Nothing to separate them! It ends in a tie at ${f.score}!` : null)),
  ],
  dot: [
    plain((f) => `No run there, and ${f.bowler} keeps ${f.striker} quiet for now.`),
    plain((f) => `Dot ball. ${f.striker} can't get that one away, nothing taken.`),
    plain((f) => `Nothing from that delivery, and ${f.bowler} wins that little battle.`),
    plain((f) => `No run. Tidy from ${f.bowler}, and the score stays on ${f.score}.`),
    plain((f) => `${f.bowler} keeps it tight, and there's no run from that ball.`),
    plain((f) => `Dot ball, and the pressure builds a little on ${f.striker} here.`),
  ],
  single: [
    rich((f) => (f.nextOnStrike === f.striker ? `Just a single, and ${f.striker} keeps the strike.` : null)),
    rich((f) => (f.nextOnStrike && f.nextOnStrike !== f.striker ? `Just a single, and ${f.nextOnStrike} gets on strike now.` : null)),
    rich((f) => (f.nextOnStrike ? `They pick up a single, and ${f.nextOnStrike} will face the next one.` : null)),
    rich((f) => (f.nextOnStrike && f.nextOnStrike !== f.striker ? `Easy single for ${f.striker}, rotating the strike to ${f.nextOnStrike}.` : null)),
    plain((f) => `Just the one run, and the score moves on to ${f.score}.`),
    plain((f) => `A single to ${f.striker}, and they tick along to ${f.score}.`),
    plain((f) => `${f.striker} takes a single, and that keeps the scoreboard moving along.`),
    plain((f) => `One more run for ${f.striker}, and they are ${f.score} now.`),
    plain((f) => `A single, and the score ticks over to ${f.score}.`),
    plain((f) => `${f.striker} and ${f.nonStriker} take a single, and they are ${f.score}.`),
  ],
  runs: [
    plain((f) => `They come back for ${word(f.ball.batterRuns)}, good running from ${f.striker} and ${f.nonStriker}.`),
    plain((f) => `${f.striker} picks up ${f.ball.batterRuns} runs, and the score moves to ${f.score}.`),
    plain((f) => `${cap(word(f.ball.batterRuns))} runs to ${f.striker}, and that keeps things ticking along nicely.`),
    plain((f) => `Good running! ${f.ball.batterRuns} more for ${f.striker}, and they are ${f.score}.`),
    plain((f) => `${f.striker} and ${f.nonStriker} run hard and pick up ${word(f.ball.batterRuns)} there.`),
    plain((f) => `${f.ball.batterRuns} runs added, and the total is now ${f.score}.`),
  ],
  wide: [
    plain((f) => `Wide called by the umpire, and that's ${count(f.ball.totalRuns, 'extra')} to the total.`),
    plain((f) => `That's a wide, so ${f.bowler} will have to bowl that one again.`),
    plain((f) => `Wide! ${f.bowler} strays, and that's ${f.ball.totalRuns} more for the batting side.`),
    plain((f) => `A wide from ${f.bowler}, and there's an extra ball to come.`),
    plain((f) => `Wide ball, and the score moves along to ${f.score}.`),
    plain((f) => `${f.bowler} sends down a wide, and that's ${count(f.ball.totalRuns, 'extra')} to the total.`),
    rich((f) => (f.ball.totalRuns > 1 ? `Wide, and they pick up ${f.ball.totalRuns} runs from it in total!` : null)),
  ],
  noball: [
    rich((f) => (f.ball.score.freeHit ? `No ball! And that means a free hit is coming up next.` : null)),
    rich((f) => (f.ball.score.freeHit ? `It's a no ball from ${f.bowler}, and a free hit follows!` : null)),
    plain((f) => `No ball called, and that's ${count(f.ball.totalRuns, 'run')} to the total from it.`),
    plain((f) => `A no ball from ${f.bowler}, and the score moves to ${f.score}.`),
    plain((f) => `No ball! ${cap(count(f.ball.totalRuns, 'run'))} added, and they are ${f.score} now.`),
    plain((f) => `That's a no ball, so ${f.bowler} has an extra delivery to bowl.`),
    plain((f) => `No ball, and ${f.bowler} will have to bowl that one again.`),
    plain((f) => `No ball, an extra for the batting side, and it's ${f.score}.`),
  ],
  byes: [
    plain((f) => `${cap(byes(f))}, and they pick up ${count(f.ball.extraRuns, 'run')} to make it ${f.score}.`),
    plain((f) => `${f.ball.extraRuns} ${byes(f)} added, nothing off the bat, and it's ${f.score}.`),
    plain((f) => `They take ${f.ball.extraRuns} ${byes(f)}, and the score moves to ${f.score}.`),
    plain((f) => `Nothing off the bat, but ${f.ball.extraRuns} ${byes(f)} keep the score moving.`),
    plain((f) => `${cap(byes(f))} signalled, ${f.ball.extraRuns} more to the total, and they are ${f.score}.`),
    plain((f) => `A little extra: ${f.ball.extraRuns} ${byes(f)}, and the total is ${f.score}.`),
  ],
};

function byes(f: Facts): string {
  const one = f.ball.extraType === 'legbye' ? 'leg bye' : 'bye';
  return f.ball.extraRuns === 1 ? one : `${one}s`;
}

/** The kind of line for the ball itself (an over or innings end is a separate line). */
export function kindOf(ball: BallDto): LineKind {
  const e = eventOf(ball);
  if (e) return e;
  switch (ball.extraType) {
    case 'wide': return 'wide';
    case 'noball': return 'noball';
    case 'bye': case 'legbye': return 'byes';
    default: return ball.batterRuns === 0 ? 'dot' : ball.batterRuns === 1 ? 'single' : 'runs';
  }
}

/** The end line this ball brings, if any. */
export function endKindOf(ball: BallDto): LineKind | null {
  if (ball.score.status === 'match_complete') return 'matchEnd';
  if (ball.score.status === 'innings_complete') return 'inningsEnd';
  return endsOver(ball) ? 'overEnd' : null;
}

/** never one of the last 5 wordings */
export const RECENT = 5;

/**
 * Picks wordings: only those whose facts hold, never one of the last 5 used, and the ones built
 * on a special proven fact (on fire, another six, a milestone, the over's runs) three times as
 * likely as a plain one.
 */
export class LinePicker {
  readonly recent: string[] = [];
  constructor(private readonly rand: () => number = Math.random) {}

  pick(kind: LineKind, facts: Facts): string | null {
    const all = WORDINGS[kind].map((w, i) => ({ id: `${kind}:${i}`, text: w.say(facts), rich: !!w.rich })).filter((c) => c.text !== null);
    if (all.length === 0) return null;
    const fresh = all.filter((c) => !this.recent.includes(c.id));
    // (cannot happen: every kind has at least 6 plain wordings, more than the last 5)
    const pool = fresh.length ? fresh : [all.reduce((a, b) => (this.recent.indexOf(a.id) <= this.recent.indexOf(b.id) ? a : b))];
    const weight = (c: { rich: boolean }) => (c.rich ? 3 : 1);
    let r = this.rand() * pool.reduce((s, c) => s + weight(c), 0);
    let chosen = pool[pool.length - 1]!;
    for (const c of pool) { r -= weight(c); if (r < 0) { chosen = c; break; } }
    this.recent.push(chosen.id);
    if (this.recent.length > RECENT) this.recent.shift();
    return chosen.text;
  }
}

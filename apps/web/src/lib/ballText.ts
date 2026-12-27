import { ballLabel } from '@krikbuzz/shared';
import type { BallDto, DismissalKind, ScoreDto } from '@krikbuzz/shared';

export type OutcomeKind = 'wicket' | 'boundary' | 'extra' | 'runs' | 'dot';

const DISMISSAL: Record<DismissalKind, string> = {
  bowled: 'bowled', caught: 'caught', lbw: 'lbw', stumped: 'stumped', hitwicket: 'hit wicket', runout: 'run out',
};

/** "14.3": over 14, ball index 2. Extras share the label of the next legal ball. */
export const labelOf = (ball: Pick<BallDto, 'over' | 'ballInOver'>) => ballLabel(ball.over, ball.ballInOver);

/** The short chip shown beside a ball: W, 4, 6, 1wd, nb+2, 2lb, 1, 0. */
export function outcomeOf(ball: BallDto): { chip: string; kind: OutcomeKind } {
  if (ball.wicket) return { chip: 'W', kind: 'wicket' };
  const { extras } = ball;
  if (extras.wides > 0) return { chip: `${extras.wides}wd`, kind: 'extra' };
  if (extras.noBalls > 0) return { chip: ball.batterRuns > 0 ? `nb+${ball.batterRuns}` : extras.byes + extras.legByes > 0 ? `nb+${extras.byes + extras.legByes}b` : 'nb', kind: 'extra' };
  if (extras.byes > 0) return { chip: `${extras.byes}b`, kind: 'extra' };
  if (extras.legByes > 0) return { chip: `${extras.legByes}lb`, kind: 'extra' };
  if (ball.batterRuns === 4 || ball.batterRuns === 6) return { chip: String(ball.batterRuns), kind: 'boundary' };
  return { chip: String(ball.batterRuns), kind: ball.batterRuns === 0 ? 'dot' : 'runs' };
}

/** One plain sentence for the feed and for screen readers. */
export function describeBall(ball: BallDto): string {
  const who = `${ball.bowler} to ${ball.striker}`;
  if (ball.wicket) {
    const out = `${ball.wicket.playerOut} ${DISMISSAL[ball.wicket.type]}`;
    return `${who}: OUT, ${out}${ball.totalRuns > 0 ? ` (${runs(ball.totalRuns)} scored)` : ''}.`;
  }
  const { extras } = ball;
  if (extras.wides > 0) return `${who}: wide, ${runs(ball.totalRuns)}.`;
  if (extras.noBalls > 0) return `${who}: no-ball, ${runs(ball.totalRuns)}${ball.batterRuns > 0 ? ` (${runs(ball.batterRuns)} off the bat)` : ''}. Free hit next.`;
  if (extras.byes > 0) return `${who}: ${extras.byes} bye${extras.byes === 1 ? '' : 's'}.`;
  if (extras.legByes > 0) return `${who}: ${extras.legByes} leg-bye${extras.legByes === 1 ? '' : 's'}.`;
  if (ball.batterRuns === 6) return `${who}: SIX!`;
  if (ball.batterRuns === 4) return `${who}: FOUR!`;
  if (ball.batterRuns === 0) return `${who}: no run.`;
  return `${who}: ${runs(ball.batterRuns)}.`;
}

/** What happened, without who bowled to whom: shown until (or instead of) the commentary line. */
export function resultWords(ball: BallDto): string {
  const text = describeBall(ball);
  const who = `${ball.bowler} to ${ball.striker}: `;
  return text.startsWith(who) ? text.slice(who.length) : text;
}

const runs = (n: number) => `${n} run${n === 1 ? '' : 's'}`;

/** "45/3" */
export const scoreLine = (s: Pick<ScoreDto, 'runs' | 'wickets'>) => `${s.runs}/${s.wickets}`;

/**
 * The result in words. The score does not carry team names, so the winner is described by
 * batting order, which the result kind decides on its own.
 */
export function resultText(score: ScoreDto): string | null {
  const r = score.result;
  if (!r) return null;
  if (r.kind === 'tie') return 'Match tied.';
  if (r.kind === 'won_by_runs') return `Side batting first won by ${r.margin} run${r.margin === 1 ? '' : 's'}.`;
  return `Side batting second won by ${r.margin} wicket${r.margin === 1 ? '' : 's'}.`;
}

/** "Need 23 from 14 balls" during a chase, else null. */
export function chaseText(score: ScoreDto): string | null {
  if (!score.required || score.status !== 'in_progress') return null;
  const { runsNeeded, ballsLeft } = score.required;
  return `Need ${runsNeeded} from ${ballsLeft} ball${ballsLeft === 1 ? '' : 's'}`;
}

/** words that only lead into the score ("taking them to", "the score is", "to end the over at") */
const LEAD_IN = new Set([
  'making', 'make', 'makes', 'taking', 'take', 'takes', 'moving', 'move', 'moves', 'bringing', 'bring', 'brings',
  'leaving', 'leave', 'leaves', 'pushing', 'push', 'pushes', 'lifting', 'lift', 'lifts', 'sending', 'send', 'sends',
  'it', 'them', 'they', 'the', 'score', 'scores', 'total', 'totals', 'scoreboard', 'team', 'side', 'to', 'at', 'on', 'up', 'and',
  'now', 'is', 'are', 'reads', 'read', 'stands', 'stand', 'stays', 'stay', 'remains', 'remain', 'with', 'for', 'of', 'in',
  'onto', 'into', 'falls', 'wicket', 'jumps', 'jump', 'goes', 'go', 'climbs', 'climb', 'sits', 'sit', 'still',
  'advances', 'advance', 'holds', 'hold', 'reaches', 'reach', 'rises', 'rise', 'ticks', 'tick', 'grows', 'increases',
  'improves', 'edges', 'creeps', 'races', 'surges', 'settles', 'shows', 'as', 'while', 'keeping', 'keeps', 'keep',
  'finishes', 'finish', 'ends', 'unchanged', 'steady',
]);

/**
 * The commentary line as shown: the same words, without the ball's own score and the words that
 * only lead into it ("Score is 62/2.", ", taking them to 62/2", "to end the over at 62/2"), which
 * the scoreboard already shows. Display only: the stored line is never changed, and no other
 * number is touched.
 */
export function withoutScore(text: string, score: Pick<ScoreDto, 'runs' | 'wickets'>): string {
  const token = new RegExp(`(?<![\\d/])${score.runs}/${score.wickets}(?![\\d/])`);
  const m = token.exec(text);
  if (!m) return text;
  let before = text.slice(0, m.index);
  let after = text.slice(m.index + m[0].length).replace(/^\s+(?:after\s+\d+(?:\.\d)?\s+overs?|on the (?:score)?board|(?:remains|is|was|stays)(?: the (?:score|total))?|now)\b/i, '');
  for (;;) {
    before = before.replace(/[\s,;:\u2013-]+$/, '');
    const w = /([A-Za-z']+)$/.exec(before);
    if (!w || !LEAD_IN.has(w[1]!.toLowerCase())) break;
    before = before.slice(0, w.index);
  }
  // a short clause still about the score ("score now firmly"): drop the whole clause
  const clause = /(^|[,;.!?]\s*)([^,;.!?]*)$/.exec(before);
  if (clause && /\b(score|total)\b/i.test(clause[2]!) && clause[2]!.trim().split(/\s+/).length <= 5) before = before.slice(0, clause.index + clause[1]!.length);
  let out = `${before}${after}`.replace(/\s+([.!?,])/g, '$1').replace(/[,;:]+([.!?])/g, '$1').replace(/([.!?])[.,]+/g, '$1').replace(/,\s*$/, '').replace(/\s{2,}/g, ' ').trim();
  if (!out) return text;
  if (!/[.!?]$/.test(out)) out += '.';
  return out;
}

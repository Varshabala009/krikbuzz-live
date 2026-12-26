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

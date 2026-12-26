import type { BallDto } from '@krikbuzz/shared';
import { endsOver } from './overView.js';

/**
 * One short line at the end of an over, made by code from the balls the server sent, e.g.
 * "11 runs, 1 wicket. Up from 4 last over." An over's figures are the server's score after
 * its last ball minus the score after the over before (0/0 at the innings start), so the
 * browser never adds up balls. Not AI, and not labelled as such.
 */
interface Totals { runs: number; wickets: number }

const sameInnings = (a: BallDto, b: BallDto) => a.cycle === b.cycle && a.innings === b.innings;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The index of the ball that ends over `over` of `ref`'s innings, if it is loaded. */
function endOf(balls: readonly BallDto[], before: number, ref: BallDto, over: number): number {
  for (let i = before; i >= 0; i--) {
    const b = balls[i]!;
    if (!sameInnings(b, ref) || b.over < over) return -1;
    if (b.over === over && endsOver(b)) return i;
  }
  return -1;
}

/**
 * The over ending at `end` is fully loaded when the ball that ended the over before it is held
 * (or, for over 1, the innings's start is held) and no seq is missing in between. Returns its
 * totals at the start, or null if it is not fully loaded.
 */
function startOf(balls: readonly BallDto[], end: number): Totals | null {
  const ref = balls[end]!;
  if (ref.score.innings !== ref.innings) return null;
  let from: number;
  let start: Totals;
  if (ref.over === 0) {
    // the innings's first ball must be held: the ball before it is another innings, or a seq gap is ruled out below
    let i = end;
    while (i > 0 && sameInnings(balls[i - 1]!, ref)) i--;
    const prev = balls[i - 1];
    // held from the very first ball, or right after the previous innings's last ball
    const first = balls[i]!;
    if (prev ? prev.seq !== first.seq - 1 : first.seq !== 1) return null;
    from = i;
    start = { runs: 0, wickets: 0 };
  } else {
    const p = endOf(balls, end - 1, ref, ref.over - 1);
    if (p < 0) return null;
    from = p + 1;
    start = { runs: balls[p]!.score.runs, wickets: balls[p]!.score.wickets };
  }
  // no ball missing between the start and the end
  if (from > end || balls[end]!.seq - balls[from]!.seq !== end - from) return null;
  return start;
}

function totalsOf(balls: readonly BallDto[], end: number): Totals | null {
  const start = startOf(balls, end);
  if (!start) return null;
  const s = balls[end]!.score;
  return { runs: s.runs - start.runs, wickets: s.wickets - start.wickets };
}

/** `balls` oldest first; `end` the index of a ball that ends an over. */
export function overSummary(balls: readonly BallDto[], end: number): string | null {
  const ball = balls[end];
  if (!ball || !endsOver(ball)) return null;
  const now = totalsOf(balls, end);
  if (!now) return null;
  let text = `${plural(now.runs, 'run')}${now.wickets > 0 ? `, ${plural(now.wickets, 'wicket')}` : ''}.`;
  if (ball.over > 0) {
    const p = endOf(balls, end - 1, ball, ball.over - 1);
    const last = p >= 0 ? totalsOf(balls, p) : null;
    // the comparison is left out unless the last over is fully loaded too
    if (last) text += now.runs > last.runs ? ` Up from ${last.runs} last over.` : now.runs < last.runs ? ` Down from ${last.runs} last over.` : ' Same as last over.';
  }
  return text;
}

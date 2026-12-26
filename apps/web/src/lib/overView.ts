import type { BallDto } from '@krikbuzz/shared';

// Views of balls the page already holds. Nothing here adds runs: totals always come from the
// server's score on the ball; these only pick out and label balls.

/**
 * The ball allowed to animate: one that arrived on its own while live. A replayed or caught-up
 * batch (or a single ball applied while still catching up) gets 0, so nothing flashes.
 */
export function animateSeqFor(applied: readonly BallDto[], live: boolean): number {
  return applied.length === 1 && live ? (applied[0]?.seq ?? 0) : 0;
}

export type BallEvent = 'wicket' | 'six' | 'four' | null;

/** The big moments, for event cards and the highlight. A six off a no-ball is still a six. */
export function eventOf(ball: BallDto): BallEvent {
  if (ball.wicket) return 'wicket';
  if (ball.batterRuns === 6) return 'six';
  if (ball.batterRuns === 4) return 'four';
  return null;
}

/** An over ends on its 6th legal ball, or when the innings ends. */
export const endsOver = (ball: BallDto) => (ball.legal && ball.ballInOver === 5) || ball.score.status !== 'in_progress';

export interface ThisOver {
  /** people count overs from 1 */
  number: number;
  innings: 1 | 2;
  balls: BallDto[];
  complete: boolean;
}

/** The over of the latest ball, from the balls held (the feed holds far more than one over). */
export function thisOver(balls: readonly BallDto[]): ThisOver | null {
  const last = balls.at(-1);
  if (!last) return null;
  const these = balls.filter((b) => b.cycle === last.cycle && b.innings === last.innings && b.over === last.over);
  return { number: last.over + 1, innings: last.innings, balls: these, complete: endsOver(last) };
}

/** The bowler of the over in progress; null between overs, when the next bowler is not known yet. */
export function currentBowler(balls: readonly BallDto[]): string | null {
  const last = balls.at(-1);
  return last && !endsOver(last) ? last.bowler : null;
}

/** "Coastal Comets vs Highland Hawks" as two names. */
export function teamsOf(title: string): [string, string] | null {
  const parts = title.split(/\s+vs\.?\s+/i);
  return parts.length === 2 && parts[0] && parts[1] ? [parts[0], parts[1]] : null;
}

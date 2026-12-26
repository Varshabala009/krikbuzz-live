import type { BallDto } from '@krikbuzz/shared';
import { describeBall, resultText, scoreLine } from './ballText.js';

/**
 * What the polite live region says after new balls. Only events worth interrupting for:
 * wickets, boundaries, the end of an over and the end of an innings or match. Dots and
 * singles stay silent, and a catch-up of many balls is summarised, not read out one by one.
 */
export function announcementFor(balls: readonly BallDto[]): string | null {
  if (balls.length === 0) return null;
  const last = balls.at(-1) as BallDto;
  if (balls.length > 3) return `Caught up: ${balls.length} balls. Score ${scoreLine(last.score)} after ${last.score.overs} overs.`;
  const parts: string[] = [];
  for (const ball of balls) {
    if (ball.wicket || (!ball.extraType && (ball.batterRuns === 4 || ball.batterRuns === 6))) parts.push(describeBall(ball));
    if (ball.score.status === 'match_complete') parts.push(resultText(ball.score) ?? 'Match complete.');
    else if (ball.score.status === 'innings_complete') parts.push(`End of innings: ${scoreLine(ball.score)}. Target ${ball.score.runs + 1}.`);
    else if (ball.legal && ball.ballInOver === 5) parts.push(`End of over ${ball.over + 1}: ${scoreLine(ball.score)}.`);
  }
  return parts.length > 0 ? parts.join(' ') : null;
}

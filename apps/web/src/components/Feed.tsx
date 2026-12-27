import { Fragment } from 'react';
import type { BallDto } from '@krikbuzz/shared';
import { lineFor } from '../lib/commentary.js';
import type { CommentaryLines } from '../lib/commentary.js';
import { overSummary } from '../lib/overSummary.js';
import { hypeLines } from '../lib/hype.js';
import { endsOver } from '../lib/overView.js';
import { BallRow, LatestBall, OverEndRow } from './BallRow.js';
import { EmptyState } from './States.js';

/**
 * Newest ball first: the latest as one large card at the top, then the rest as rows. The list is
 * not a live region itself: the page announces only key events.
 */
export function Feed({ balls, newestSeq, lines = new Map() }: { balls: readonly BallDto[]; newestSeq: number; lines?: CommentaryLines }) {
  if (balls.length === 0) {
    return (
      <EmptyState title="No balls yet">
        The next delivery is on its way. Balls appear here as they are bowled.
      </EmptyState>
    );
  }
  const hype = hypeLines(balls);
  const newestFirst = [...balls].reverse();
  const [latest, ...rest] = newestFirst;
  return (
    <ol aria-label="Ball by ball, newest first">
      <LatestBall ball={latest!} isNew={latest!.seq === newestSeq} commentary={lineFor(latest!, lines)} hype={hype.get(latest!.seq) ?? null} />
      {endsOver(latest!) && <OverEndRow ball={latest!} summary={overSummary(balls, balls.length - 1)} />}
      {rest.map((ball, r) => (
        <Fragment key={ball.seq}>
          {/* newest first, so an over's summary sits above its last ball */}
          {endsOver(ball) && <OverEndRow ball={ball} summary={overSummary(balls, balls.length - 2 - r)} />}
          <BallRow ball={ball} isNew={false} commentary={lineFor(ball, lines)} hype={hype.get(ball.seq) ?? null} />
        </Fragment>
      ))}
    </ol>
  );
}

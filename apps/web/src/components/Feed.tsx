import { Fragment } from 'react';
import type { BallDto } from '@krikbuzz/shared';
import { lineFor } from '../lib/commentary.js';
import type { CommentaryLines } from '../lib/commentary.js';
import { overSummary } from '../lib/overSummary.js';
import { hypeLines } from '../lib/hype.js';
import { endsOver } from '../lib/overView.js';
import { BallRow, OverEndRow } from './BallRow.js';
import { EmptyState } from './States.js';

/** Newest ball first. The list is not a live region itself: the page announces only key events. */
export function Feed({ balls, newestSeq, lines = new Map() }: { balls: readonly BallDto[]; newestSeq: number; lines?: CommentaryLines }) {
  if (balls.length === 0) {
    return (
      <EmptyState title="No balls yet">
        The next delivery is on its way. Balls appear here as they are bowled.
      </EmptyState>
    );
  }
  const hype = hypeLines(balls);
  return (
    <ol aria-label="Ball by ball, newest first">
      {[...balls].reverse().map((ball, r) => (
        <Fragment key={ball.seq}>
          {/* newest first, so an over's summary sits above its last ball */}
          {endsOver(ball) && <OverEndRow ball={ball} summary={overSummary(balls, balls.length - 1 - r)} />}
          <BallRow ball={ball} isNew={ball.seq === newestSeq} commentary={lineFor(ball, lines)} hype={hype.get(ball.seq) ?? null} />
        </Fragment>
      ))}
    </ol>
  );
}

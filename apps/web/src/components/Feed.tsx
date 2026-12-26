import { Fragment } from 'react';
import type { BallDto } from '@krikbuzz/shared';
import { lineFor } from '../lib/commentary.js';
import type { CommentaryLines } from '../lib/commentary.js';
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
  return (
    <ol aria-label="Ball by ball, newest first">
      {[...balls].reverse().map((ball) => (
        <Fragment key={ball.seq}>
          {/* newest first, so an over's summary sits above its last ball */}
          {endsOver(ball) && <OverEndRow ball={ball} />}
          <BallRow ball={ball} isNew={ball.seq === newestSeq} commentary={lineFor(ball, lines)} />
        </Fragment>
      ))}
    </ol>
  );
}

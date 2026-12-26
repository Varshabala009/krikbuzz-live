import type { BallDto } from '@krikbuzz/shared';
import { lineFor } from '../lib/commentary.js';
import type { CommentaryLines } from '../lib/commentary.js';
import { BallRow } from './BallRow.js';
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
        <BallRow key={ball.seq} ball={ball} isNew={ball.seq === newestSeq} commentary={lineFor(ball, lines)} />
      ))}
    </ol>
  );
}

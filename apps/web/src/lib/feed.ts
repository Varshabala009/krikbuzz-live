import type { BallDto, ScoreDto } from '@krikbuzz/shared';

/** How many balls the feed keeps on screen; older ones are still stored on the server. */
export const FEED_LIMIT = 120;

export interface FeedState {
  /** newest last; at most FEED_LIMIT */
  balls: BallDto[];
  /** seq of the last ball applied; the next one must be lastSeq + 1 */
  lastSeq: number;
  /** the score attached to the highest-seq ball: the client never adds runs itself */
  score: ScoreDto | null;
  cycle: number | null;
}

export type BallOutcome = 'applied' | 'duplicate' | 'gap';

export const emptyFeed = (lastSeq: number, score: ScoreDto | null, cycle: number | null): FeedState => ({ balls: [], lastSeq, score, cycle });

/**
 * Applies one ball if it is exactly the next one. An old or repeated seq is a duplicate and
 * changes nothing. A seq further ahead means balls were missed: nothing is applied, and the
 * caller fetches the missing ones (GET /balls?since=lastSeq) before going on.
 */
export function applyBall(state: FeedState, ball: BallDto): { state: FeedState; outcome: BallOutcome } {
  if (ball.seq <= state.lastSeq) return { state, outcome: 'duplicate' };
  if (ball.seq !== state.lastSeq + 1) return { state, outcome: 'gap' };
  return { state: withBall(state, ball), outcome: 'applied' };
}

/**
 * Applies balls fetched from GET /balls (or buffered during a catch-up), in seq order.
 * `oldestSeq` is set when the server deleted the balls right after lastSeq (retention): the
 * feed then continues from the oldest stored ball instead of waiting for balls that are gone.
 */
export function applyBatch(state: FeedState, balls: readonly BallDto[], oldestSeq?: number): { state: FeedState; applied: BallDto[] } {
  let next = oldestSeq !== undefined && oldestSeq > state.lastSeq + 1 ? { ...state, lastSeq: oldestSeq - 1 } : state;
  const applied: BallDto[] = [];
  for (const ball of [...balls].sort((a, b) => a.seq - b.seq)) {
    const result = applyBall(next, ball);
    if (result.outcome === 'gap') break; // the rest cannot be applied in order
    if (result.outcome === 'applied') applied.push(ball);
    next = result.state;
  }
  return { state: next, applied };
}

function withBall(state: FeedState, ball: BallDto): FeedState {
  const balls = state.balls.length >= FEED_LIMIT ? [...state.balls.slice(state.balls.length - FEED_LIMIT + 1), ball] : [...state.balls, ball];
  return { balls, lastSeq: ball.seq, score: ball.score, cycle: ball.cycle };
}

import { bucketRange } from '@krikbuzz/shared';
import type { BallDto, Bucket } from '@krikbuzz/shared';

export interface OverProgress {
  runs: number;
  legalBalls: number;
}

/** Runs and legal balls so far in one over, from the balls in the feed (server totals, not guesses). */
export function overProgress(balls: readonly BallDto[], over: { cycle: number; innings: number; over: number }): OverProgress {
  let runs = 0;
  let legalBalls = 0;
  for (const b of balls) {
    if (b.cycle !== over.cycle || b.innings !== over.innings || b.over !== over.over) continue;
    runs += b.totalRuns;
    if (b.legal) legalBalls++;
  }
  return { runs, legalBalls };
}

/**
 * The call tracker line during a locked over: "Scored 4, need 2 to 6 from 3 balls".
 * Extras count toward the total, as in scoring.
 */
export function trackerText(bucket: Bucket, progress: OverProgress): string {
  const { min, max } = bucketRange(bucket);
  const left = 6 - progress.legalBalls;
  const balls = `${left} ball${left === 1 ? '' : 's'}`;
  const scored = `Scored ${progress.runs}`;
  if (max !== null && progress.runs > max) return `${scored}: already past ${bucket}.`;
  if (progress.runs >= min) return max === null ? `${scored}: in ${bucket}. Your pick is safe.` : `${scored}: in ${bucket} now. Stay at ${max} or under for ${balls}.`;
  const needLow = min - progress.runs;
  return max === null ? `${scored}, need ${needLow} or more from ${balls}.` : `${scored}, need ${needLow} to ${max - progress.runs} from ${balls}.`;
}

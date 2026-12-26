import { bucketRange } from '@krikbuzz/shared';
import type { Bucket } from '@krikbuzz/shared';

/** Runs and legal balls so far in one over: the server's totals (the browser never adds them up). */
export interface OverProgress {
  runs: number;
  legalBalls: number;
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

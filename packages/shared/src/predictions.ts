// Prediction rules (design-spec §6), shared by the server's scoring and the web tracker.

/** Exactly the three buckets of the contract, in order. */
export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

export const EXACT_POINTS = 10;
/** "3 for the next one": either neighbouring bucket (author's working assumption). */
export const ADJACENT_POINTS = 3;

export const isBucket = (value: unknown): value is Bucket => typeof value === 'string' && (BUCKETS as readonly string[]).includes(value);

/** The bucket an over's total falls in. The total counts every run in the over, extras included. */
export function bucketOf(runs: number): Bucket {
  if (!Number.isInteger(runs) || runs < 0) throw new RangeError(`runs must be a whole number of 0 or more, got ${runs}`);
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** 10 for the right bucket, 3 for a neighbouring one, 0 otherwise. */
export function pointsFor(pick: Bucket, overRuns: number): 0 | 3 | 10 {
  const distance = Math.abs(BUCKETS.indexOf(pick) - BUCKETS.indexOf(bucketOf(overRuns)));
  if (distance === 0) return EXACT_POINTS;
  if (distance === 1) return ADJACENT_POINTS;
  return 0;
}

/** Lowest and highest total of a bucket; null for no upper limit. */
export function bucketRange(bucket: Bucket): { min: number; max: number | null } {
  switch (bucket) {
    case '0-5':
      return { min: 0, max: 5 };
    case '6-10':
      return { min: 6, max: 10 };
    case '11+':
      return { min: 11, max: null };
  }
}

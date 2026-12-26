import { describe, expect, it } from 'vitest';
import { bucketOf, bucketRange, BUCKETS, isBucket, pointsFor } from '../src/index.js';

describe('prediction buckets', () => {
  it('are exactly 0-5, 6-10 and 11+', () => {
    expect(BUCKETS).toEqual(['0-5', '6-10', '11+']);
    expect(isBucket('6-10')).toBe(true);
    for (const bad of ['6 - 10', '11', '0-6', 5, null]) expect(isBucket(bad)).toBe(false);
  });

  it('put each total in the right bucket at every boundary', () => {
    expect([0, 5, 6, 10, 11, 36].map(bucketOf)).toEqual(['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
    expect(() => bucketOf(-1)).toThrow(RangeError);
  });

  it('score 10 exact, 3 for either neighbour, 0 two buckets away', () => {
    expect(pointsFor('6-10', 8)).toBe(10);
    expect(pointsFor('6-10', 2)).toBe(3);
    expect(pointsFor('6-10', 14)).toBe(3);
    expect(pointsFor('0-5', 6)).toBe(3);
    expect(pointsFor('0-5', 11)).toBe(0);
    expect(pointsFor('11+', 5)).toBe(0);
  });

  it('give each bucket its range', () => {
    expect(bucketRange('0-5')).toEqual({ min: 0, max: 5 });
    expect(bucketRange('11+')).toEqual({ min: 11, max: null });
  });
});

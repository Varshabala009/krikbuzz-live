import { describe, expect, it } from 'vitest';
import { liveFrom } from '../../src/services/live.js';

const b = (seq: number, over: number, total: number, extra: { legal?: boolean; wicket?: boolean } = {}) => ({
  seq, innings: 1 as const, over, legal: extra.legal ?? true, total_runs: total, wicket_type: extra.wicket ? ('bowled' as const) : null,
});

describe('live totals (server side, so the browser never adds runs)', () => {
  it('counts the over of the last ball, extras included, legal balls only', () => {
    const live = liveFrom([b(1, 0, 4), b(2, 0, 1), b(3, 1, 2), b(4, 1, 1, { legal: false }), b(5, 1, 0)]);
    expect(live?.over).toEqual({ over: 1, runs: 3, legalBalls: 2 });
    expect(live?.seq).toBe(5);
  });

  it('restarts the partnership after a wicket, including a wicket on the last ball', () => {
    expect(liveFrom([b(1, 0, 4), b(2, 0, 0, { wicket: true }), b(3, 0, 1), b(4, 0, 2, { legal: false })])?.partnership).toEqual({ runs: 3, balls: 1 });
    expect(liveFrom([b(1, 0, 4), b(2, 0, 1, { wicket: true })])?.partnership).toEqual({ runs: 0, balls: 0 });
  });

  it('is null with no balls', () => {
    expect(liveFrom([])).toBeNull();
  });
});

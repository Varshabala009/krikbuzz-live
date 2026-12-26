import { describe, expect, it } from 'vitest';
import { overProgress, trackerText } from '../src/lib/tracker.js';
import { ball } from './helpers.js';

describe('call tracker', () => {
  it('adds up runs and legal balls of one over only, extras included', () => {
    const none = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };
    const balls = [
      ball(1, { over: 2, totalRuns: 1 }),
      ball(2, { over: 3, totalRuns: 4 }),
      ball(3, { over: 3, legal: false, totalRuns: 1, extraType: 'wide', extras: { ...none, wides: 1 } }),
      ball(4, { over: 3, totalRuns: 0 }),
      ball(5, { over: 3, innings: 2, totalRuns: 6 }),
    ];
    expect(overProgress(balls, { cycle: 1, innings: 1, over: 3 })).toEqual({ runs: 5, legalBalls: 2 });
  });

  it('says what is still needed for each bucket', () => {
    expect(trackerText('6-10', { runs: 4, legalBalls: 3 })).toBe('Scored 4, need 2 to 6 from 3 balls.');
    expect(trackerText('6-10', { runs: 7, legalBalls: 5 })).toBe('Scored 7: in 6-10 now. Stay at 10 or under for 1 ball.');
    expect(trackerText('0-5', { runs: 8, legalBalls: 2 })).toBe('Scored 8: already past 0-5.');
    expect(trackerText('11+', { runs: 3, legalBalls: 1 })).toBe('Scored 3, need 8 or more from 5 balls.');
    expect(trackerText('11+', { runs: 12, legalBalls: 4 })).toBe('Scored 12: in 11+. Your pick is safe.');
  });
});

import { describe, expect, it } from 'vitest';
import { trackerText } from '../src/lib/tracker.js';

describe('call tracker', () => {
  it('says what is still needed for each bucket', () => {
    expect(trackerText('6-10', { runs: 4, legalBalls: 3 })).toBe('Scored 4, need 2 to 6 from 3 balls.');
    expect(trackerText('6-10', { runs: 7, legalBalls: 5 })).toBe('Scored 7: in 6-10 now. Stay at 10 or under for 1 ball.');
    expect(trackerText('0-5', { runs: 8, legalBalls: 2 })).toBe('Scored 8: already past 0-5.');
    expect(trackerText('11+', { runs: 3, legalBalls: 1 })).toBe('Scored 3, need 8 or more from 5 balls.');
    expect(trackerText('11+', { runs: 12, legalBalls: 4 })).toBe('Scored 12: in 11+. Your pick is safe.');
  });
});

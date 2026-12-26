import { describe, expect, it } from 'vitest';
import { announcementFor } from '../src/lib/announce.js';
import { chaseText, describeBall, labelOf, outcomeOf, resultText } from '../src/lib/ballText.js';
import { ball, score } from './helpers.js';

const none = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };

describe('ball text', () => {
  it('labels balls from zero-based over and ballInOver', () => {
    expect(labelOf({ over: 14, ballInOver: 2 })).toBe('14.3');
  });

  it('gives a chip and a sentence for every kind of delivery', () => {
    const cases = [
      [ball(1, { batterRuns: 0, totalRuns: 0 }), '0', 'dot', 'no run'],
      [ball(1, { batterRuns: 4, totalRuns: 4 }), '4', 'boundary', 'FOUR!'],
      [ball(1, { batterRuns: 6, totalRuns: 6 }), '6', 'boundary', 'SIX!'],
      [ball(1, { legal: false, batterRuns: 0, extraType: 'wide', extraRuns: 1, totalRuns: 1, extras: { ...none, wides: 1 } }), '1wd', 'extra', 'wide, 1 run'],
      [ball(1, { legal: false, batterRuns: 2, extraType: 'noball', extraRuns: 1, totalRuns: 3, extras: { ...none, noBalls: 1 } }), 'nb+2', 'extra', 'no-ball, 3 runs (2 runs off the bat)'],
      [ball(1, { batterRuns: 0, extraType: 'legbye', extraRuns: 2, totalRuns: 2, extras: { ...none, legByes: 2 } }), '2lb', 'extra', '2 leg-byes'],
      [ball(1, { batterRuns: 0, totalRuns: 0, wicket: { type: 'caught', playerOut: 'A Batter', newBatter: 'D Batter' } }), 'W', 'wicket', 'OUT, A Batter caught'],
    ] as const;
    for (const [b, chip, kind, text] of cases) {
      expect(outcomeOf(b)).toEqual({ chip, kind });
      expect(describeBall(b)).toContain(text);
    }
  });

  it('describes results and chases without inventing team names', () => {
    expect(resultText(score(150, 120, { status: 'match_complete', result: { kind: 'won_by_wickets', margin: 3 } }))).toBe('Side batting second won by 3 wickets.');
    expect(resultText(score(150, 120, { status: 'match_complete', result: { kind: 'tie', margin: null } }))).toBe('Match tied.');
    expect(chaseText(score(100, 100, { innings: 2, required: { runsNeeded: 23, ballsLeft: 14, rate: 9.86 } }))).toBe('Need 23 from 14 balls');
  });
});

describe('announcements', () => {
  it('stays silent for dots and singles', () => {
    expect(announcementFor([ball(2)])).toBeNull();
  });

  it('announces wickets, boundaries and the end of an over', () => {
    expect(announcementFor([ball(2, { batterRuns: 4, totalRuns: 4 })])).toContain('FOUR!');
    expect(announcementFor([ball(1, { wicket: { type: 'bowled', playerOut: 'A Batter', newBatter: null } })])).toContain('A Batter bowled');
    expect(announcementFor([ball(6, { score: score(12, 6, { wickets: 1 }) })])).toBe('End of over 1: 12/1.');
  });

  it('summarises a catch-up instead of reading every ball', () => {
    const balls = [1, 2, 3, 4, 5].map((s) => ball(s));
    expect(announcementFor(balls)).toBe('Caught up: 5 balls. Score 5/0 after 0.5 overs.');
  });
});

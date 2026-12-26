import { describe, expect, it } from 'vitest';
import { createMatch, nextState } from '@krikbuzz/shared';
import type { Delivery, MatchState } from '@krikbuzz/shared';
import { serializeBall } from '../../src/api/serializeBall.js';
import type { BallRow } from '../../src/db/queries/balls.js';

const NO_EXTRAS = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };

function row(partial: Omit<BallRow, 'match_id' | 'created_at' | 'script_index' | 'bowler_runs'> & { bowler_runs?: number }): BallRow {
  return { match_id: 'demo', script_index: 0, created_at: new Date(0), bowler_runs: 0, ...partial };
}

// a four off the first ball of the match
const start = createMatch({ maxOvers: 20, openers: { striker: 'A', nonStriker: 'B' } });
const four: Delivery = { kind: 'bat', runs: 4, bowler: 'X', wicket: null };
const fourRow = row({
  seq: 7, cycle: 2, innings: 1, over: 0, ball_in_over: 0, legal: true, striker: 'A', non_striker: 'B', bowler: 'X',
  batter_runs: 4, extra_type: null, extra_runs: 0, total_runs: 4, bowler_runs: 4, wicket_type: null, player_out: null,
  delivery: four, state: nextState(start, four),
});

// innings 2, chasing 151 at 140/0 after 16.4: a no-ball, 2 leg-byes, and B run out
const chasing: MatchState = {
  ...start,
  target: 151,
  firstInningsTotal: { runs: 150, wickets: 6, legalBalls: 120 },
  current: { ...start.current, innings: 2, runs: 140, legalBalls: 100, over: 16, ballInOver: 4, bowler: 'Y' },
};
const runOut: Delivery = {
  kind: 'noball', runs: 2, runsAs: 'legbye', bowler: 'Y', wicket: { kind: 'runout', playerOut: 'B', newBatter: 'C' },
};
const runOutRow = row({
  seq: 400, cycle: 2, innings: 2, over: 16, ball_in_over: 4, legal: false, striker: 'A', non_striker: 'B', bowler: 'Y',
  batter_runs: 0, extra_type: 'noball', extra_runs: 3, total_runs: 3, bowler_runs: 1, wicket_type: 'runout', player_out: 'B',
  delivery: runOut, state: nextState(chasing, runOut),
});

describe('serializeBall: the ball shape', () => {
  it('a four off the first ball', () => {
    expect(serializeBall(fourRow)).toEqual({
      seq: 7, cycle: 2, innings: 1, over: 0, ballInOver: 0, legal: true,
      striker: 'A', nonStriker: 'B', bowler: 'X',
      batterRuns: 4, extraType: null, extraRuns: 0, totalRuns: 4,
      extras: NO_EXTRAS,
      wicket: null,
      score: {
        innings: 1, runs: 4, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 24,
        target: null, required: null, status: 'in_progress', endReason: null, result: null,
        striker: 'A', nonStriker: 'B', freeHit: false,
      },
      commentary: null,
      committedAt: 0,
    });
  });

  it('a no-ball with leg-byes and a run-out, in a chase', () => {
    expect(serializeBall(runOutRow)).toEqual({
      seq: 400, cycle: 2, innings: 2, over: 16, ballInOver: 4, legal: false,
      striker: 'A', nonStriker: 'B', bowler: 'Y',
      batterRuns: 0, extraType: 'noball', extraRuns: 3, totalRuns: 3,
      extras: { wides: 0, noBalls: 1, byes: 0, legByes: 2 },
      wicket: { type: 'runout', playerOut: 'B', newBatter: 'C' },
      score: {
        innings: 2, runs: 143, wickets: 1, legalBalls: 100, overs: '16.4', runRate: 8.58,
        target: 151, required: { runsNeeded: 8, ballsLeft: 20, rate: 2.4 },
        status: 'in_progress', endReason: null, result: null,
        // 2 leg-byes: no crossing; C takes run-out B's place at the non-striker's end
        striker: 'A', nonStriker: 'C', freeHit: true,
      },
      commentary: null,
      committedAt: 0,
    });
  });

  it('applies OVER_BASE to over only', () => {
    const zero = serializeBall(runOutRow, 0);
    const one = serializeBall(runOutRow, 1);
    expect(one.over).toBe(17);
    expect({ ...one, over: zero.over }).toEqual(zero);
  });
});

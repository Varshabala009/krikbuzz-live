import { describe, expect, it } from 'vitest';
import { ballLabel, formatOvers, formatRate, nextState, requiredRunRate, runRate } from '../src/engine/index.js';
import { at, bat, chasing } from './helpers.js';

describe('formatOvers (scoreboard overs from legal balls)', () => {
  it.each([
    [0, '0.0'], [5, '0.5'], [6, '1.0'], [93, '15.3'], [90, '15.0'], [120, '20.0'],
  ])('%i legal balls is %s', (legalBalls, text) => {
    expect(formatOvers(legalBalls)).toBe(text);
  });
});

describe('ballLabel (a ball\'s own label: over and ballInOver + 1)', () => {
  it.each([
    [0, 0, '0.1'], [14, 2, '14.3'], [14, 5, '14.6'], [19, 5, '19.6'],
  ])('over %i ballInOver %i is %s', (over, ballInOver, text) => {
    expect(ballLabel(over, ballInOver)).toBe(text);
  });
});

describe('runRate', () => {
  it('is 0 before the first legal ball, even with extras scored', () => {
    expect(runRate(at({ runs: 2, legalBalls: 0 }))).toBe(0);
    expect(formatRate(runRate(at({ runs: 2, legalBalls: 0 })))).toBe('0.00');
  });

  it('is runs per 6 legal balls', () => {
    expect(runRate(at({ runs: 151, legalBalls: 100 }))).toBeCloseTo(9.06, 2);
    expect(formatRate(runRate(at({ runs: 151, legalBalls: 100 })))).toBe('9.06');
    expect(runRate(at({ runs: 45, legalBalls: 30 }))).toBe(9);
  });
});

describe('requiredRunRate', () => {
  it('is null in innings 1', () => {
    expect(requiredRunRate(at({ runs: 50, legalBalls: 30 }))).toBeNull();
  });

  it('gives runs needed, balls left and the rate in innings 2', () => {
    const chase = requiredRunRate(chasing({ runs: 147, legalBalls: 100 }));
    expect(chase).toMatchObject({ runsNeeded: 4, ballsLeft: 20 });
    // 4 / 20 * 6 is 1.2000000000000002 in floating point
    expect(chase?.rate).toBeCloseTo(1.2, 10);
  });

  it('has no rate when no legal balls are left', () => {
    // a state the engine never produces (it ends the innings first), but the helper must not divide by 0
    expect(requiredRunRate(chasing({ runs: 140, legalBalls: 120 }))).toEqual({
      runsNeeded: 11, ballsLeft: 0, rate: null,
    });
  });

  it('is null once the match is complete', () => {
    const finished = nextState(chasing({ runs: 147, legalBalls: 100 }), bat(4));
    expect(finished.status).toBe('match_complete');
    expect(requiredRunRate(finished)).toBeNull();
  });
});

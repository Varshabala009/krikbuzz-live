import { describe, expect, it } from 'vitest';
import { ballFacts, EngineError, nextState } from '../src/engine/index.js';
import type { Extras, MatchState } from '../src/engine/index.js';
import { errorFixtures, stateFixtures } from './fixtures/scoring.fixtures.js';
import { bat, bye, noball, s0, wide } from './helpers.js';

const NO_EXTRAS: Extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };

describe('nextState fixtures', () => {
  it.each(stateFixtures)('$name', ({ start, delivery, expected }) => {
    const next = nextState(start(), delivery);
    const facts = ballFacts(delivery);
    const c = next.current;

    expect({
      runs: c.runs, wickets: c.wickets, legalBalls: c.legalBalls,
      over: c.over, ballInOver: c.ballInOver,
      striker: c.striker, nonStriker: c.nonStriker,
      freeHit: c.freeHit, status: next.status,
    }).toEqual({
      runs: expected.runs, wickets: expected.wickets, legalBalls: expected.legalBalls,
      over: expected.over, ballInOver: expected.ballInOver,
      striker: expected.striker, nonStriker: expected.nonStriker,
      freeHit: expected.freeHit, status: expected.status,
    });
    // every start state has no extras, so the result must be exactly the listed ones
    expect(c.extras).toEqual({ ...NO_EXTRAS, ...expected.extras });

    if (expected.bowler !== undefined) expect(c.bowler).toBe(expected.bowler);
    if (expected.bowlerRuns !== undefined) expect(facts.bowlerRuns).toBe(expected.bowlerRuns);
    if (expected.batterRuns !== undefined) expect(facts.batterRuns).toBe(expected.batterRuns);
    if (expected.endReason !== undefined) expect(next.endReason).toBe(expected.endReason);
    if (expected.target !== undefined) expect(next.target).toBe(expected.target);
    if (expected.result !== undefined) expect(next.result).toEqual(expected.result);
  });
});

describe('nextState rejects invalid deliveries with a typed error', () => {
  it.each(errorFixtures)('$name', ({ start, delivery, error }) => {
    const state = start();
    expect(() => nextState(state, delivery)).toThrow(EngineError);
    try {
      nextState(state, delivery);
    } catch (e) {
      expect((e as EngineError).code).toBe(error);
    }
  });
});

describe('nextState is pure', () => {
  function deepFreeze<T>(value: T): T {
    if (value !== null && typeof value === 'object') {
      for (const inner of Object.values(value)) deepFreeze(inner);
      Object.freeze(value);
    }
    return value;
  }

  it('never mutates its input', () => {
    const start = deepFreeze(s0());
    const before = structuredClone(start);
    nextState(start, bat(1));
    nextState(start, wide(4));
    nextState(start, noball(2, 'bye'));
    expect(start).toEqual(before);
  });

  it('returns the same result for the same input', () => {
    const a = nextState(s0(), bat(3));
    const b = nextState(s0(), bat(3));
    expect(a).toEqual(b);
  });

  it('plays a full over with extras and ends on the 6th legal ball', () => {
    // 6 legal (bat 1, bat 0, bat 6, bye 2, bat 0, bat 0) plus a wide and a no-ball
    const over = [bat(1), wide(0), bat(0), noball(4, 'bat'), bat(6), bye(2), bat(0), bat(0)];
    let state: MatchState = s0();
    for (const d of over) state = nextState(state, d);
    const c = state.current;
    // 1 + 1 + 0 + 5 + 6 + 2 + 0 + 0
    expect(c.runs).toBe(15);
    expect(c.legalBalls).toBe(6);
    expect(c.over).toBe(1);
    expect(c.ballInOver).toBe(0);
    expect(c.extras).toEqual({ wides: 1, noBalls: 1, byes: 2, legByes: 0 });
  });
});

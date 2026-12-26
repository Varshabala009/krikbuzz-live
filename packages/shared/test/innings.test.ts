import { describe, expect, it } from 'vitest';
import { createMatch, EngineError, nextState, startInnings } from '../src/engine/index.js';
import type { EngineErrorCode, MatchState } from '../src/engine/index.js';
import { at, bat, chasing } from './helpers.js';

function codeOf(fn: () => unknown): EngineErrorCode | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof EngineError) return e.code;
    throw e;
  }
  return undefined;
}

describe('createMatch', () => {
  it('starts innings 1 at 0/0 with no target', () => {
    const m = createMatch({ maxOvers: 20, openers: { striker: 'A', nonStriker: 'B' } });
    expect(m.status).toBe('in_progress');
    expect(m.target).toBeNull();
    expect(m.current).toEqual({
      innings: 1, runs: 0, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0,
      striker: 'A', nonStriker: 'B', bowler: null,
      extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, freeHit: false,
    });
  });

  it('accepts a configurable number of overs', () => {
    expect(createMatch({ maxOvers: 5, openers: { striker: 'A', nonStriker: 'B' } }).maxOvers).toBe(5);
  });

  it.each([0, -1, 2.5])('rejects maxOvers %s', (maxOvers) => {
    expect(codeOf(() => createMatch({ maxOvers, openers: { striker: 'A', nonStriker: 'B' } }))).toBe('INVALID_STATE');
  });

  it('rejects the same player as both openers', () => {
    expect(codeOf(() => createMatch({ maxOvers: 20, openers: { striker: 'A', nonStriker: 'A' } }))).toBe('INVALID_PLAYER');
  });
});

describe('startInnings', () => {
  const endOfFirst = (): MatchState =>
    nextState(at({ runs: 150, wickets: 4, legalBalls: 119, freeHit: true, extras: { wides: 3, noBalls: 1, byes: 0, legByes: 2 } }), bat(0));

  it('starts innings 2 from scratch and keeps the target', () => {
    const second = startInnings(endOfFirst(), { striker: 'P', nonStriker: 'Q' });
    expect(second.status).toBe('in_progress');
    expect(second.endReason).toBeNull();
    expect(second.target).toBe(151);
    expect(second.firstInningsTotal).toEqual({ runs: 150, wickets: 4, legalBalls: 120 });
    expect(second.current).toEqual({
      innings: 2, runs: 0, wickets: 0, legalBalls: 0, over: 0, ballInOver: 0,
      striker: 'P', nonStriker: 'Q', bowler: null,
      extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, freeHit: false,
    });
  });

  it('can be followed straight away by a delivery', () => {
    const second = startInnings(endOfFirst(), { striker: 'P', nonStriker: 'Q' });
    expect(nextState(second, bat(4)).current.runs).toBe(4);
  });

  it('refuses to start while innings 1 is in progress', () => {
    expect(codeOf(() => startInnings(at({}), { striker: 'P', nonStriker: 'Q' }))).toBe('INVALID_STATE');
  });

  it('refuses to start after the match is complete', () => {
    const finished = nextState(chasing({ runs: 150, legalBalls: 50 }), bat(1));
    expect(finished.status).toBe('match_complete');
    expect(codeOf(() => startInnings(finished, { striker: 'P', nonStriker: 'Q' }))).toBe('INVALID_STATE');
  });

  it('rejects the same player as both openers', () => {
    expect(codeOf(() => startInnings(endOfFirst(), { striker: 'P', nonStriker: 'P' }))).toBe('INVALID_PLAYER');
  });
});

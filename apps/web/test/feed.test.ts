import { describe, expect, it } from 'vitest';
import { applyBall, applyBatch, emptyFeed, FEED_LIMIT } from '../src/lib/feed.js';
import { ball } from './helpers.js';

describe('applyBall', () => {
  it('applies only the next seq and takes the score from that ball', () => {
    const r = applyBall(emptyFeed(4, null, 1), ball(5));
    expect(r.outcome).toBe('applied');
    expect(r.state.lastSeq).toBe(5);
    expect(r.state.score?.runs).toBe(5);
  });

  it('drops a repeated or older seq without changing anything', () => {
    const state = applyBall(emptyFeed(4, null, 1), ball(5)).state;
    for (const seq of [5, 3]) {
      const r = applyBall(state, ball(seq));
      expect(r.outcome).toBe('duplicate');
      expect(r.state).toBe(state);
    }
  });

  it('reports a gap and applies nothing when a seq is skipped', () => {
    const state = emptyFeed(4, null, 1);
    const r = applyBall(state, ball(7));
    expect(r.outcome).toBe('gap');
    expect(r.state).toBe(state);
  });

  it(`keeps at most ${FEED_LIMIT} balls, dropping the oldest`, () => {
    let state = emptyFeed(0, null, 1);
    for (let seq = 1; seq <= FEED_LIMIT + 5; seq++) state = applyBall(state, ball(seq)).state;
    expect(state.balls).toHaveLength(FEED_LIMIT);
    expect(state.balls[0]?.seq).toBe(6);
    expect(state.balls.at(-1)?.seq).toBe(FEED_LIMIT + 5);
  });
});

describe('applyBatch', () => {
  it('applies a fetched range in seq order, skipping ones already applied', () => {
    const state = applyBall(emptyFeed(0, null, 1), ball(1)).state;
    const r = applyBatch(state, [ball(3), ball(1), ball(2), ball(2)]);
    expect(r.state.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(r.applied.map((b) => b.seq)).toEqual([2, 3]);
  });

  it('stops at a gap instead of applying out of order', () => {
    const r = applyBatch(emptyFeed(0, null, 1), [ball(1), ball(3)]);
    expect(r.state.lastSeq).toBe(1);
  });

  it('continues from oldestSeq when the balls after lastSeq were deleted', () => {
    const r = applyBatch(emptyFeed(2, null, 1), [ball(10), ball(11)], 10);
    expect(r.state.balls.map((b) => b.seq)).toEqual([10, 11]);
  });
});

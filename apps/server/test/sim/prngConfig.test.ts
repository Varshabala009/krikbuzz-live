import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSimConfig, MAX_SEED, mulberry32, randomSeed, weightedPick } from '../../src/sim/index.js';

describe('mulberry32', () => {
  it('repeats the same sequence for the same seed, in [0, 1)', () => {
    const a = mulberry32(99);
    const b = mulberry32(99);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('weightedPick', () => {
  it('follows the weights', () => {
    const rand = mulberry32(1);
    let heads = 0;
    for (let i = 0; i < 10_000; i++) if (weightedPick(rand, { heads: 3, tails: 1 }) === 'heads') heads += 1;
    expect(heads / 10_000).toBeCloseTo(0.75, 1);
  });
});

describe('randomSeed (seeds are stored in a Postgres INTEGER column)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('stays within 0 to 2147483647', () => {
    expect(MAX_SEED).toBe(2_147_483_647);
    for (let i = 0; i < 10_000; i++) {
      const s = randomSeed();
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(MAX_SEED);
    }
  });

  it('reaches both ends of the range', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(randomSeed()).toBe(0);
    vi.spyOn(Math, 'random').mockReturnValue(1 - Number.EPSILON);
    expect(randomSeed()).toBe(MAX_SEED);
  });
});

describe('loadSimConfig', () => {
  it('defaults to 2500 ms and dev controls off', () => {
    expect(loadSimConfig({})).toEqual({ intervalMs: 2500, devControls: false });
  });

  it('reads valid values', () => {
    expect(loadSimConfig({ SIM_INTERVAL_MS: '2800', SIM_DEV_CONTROLS: 'true' })).toEqual({ intervalMs: 2800, devControls: true });
  });

  it.each(['2801', '3000', '4000', '0', 'abc', '1.5', ''])('rejects SIM_INTERVAL_MS=%s', (value) => {
    expect(() => loadSimConfig({ SIM_INTERVAL_MS: value })).toThrow();
  });

  it('rejects SIM_DEV_CONTROLS values other than true or false', () => {
    expect(() => loadSimConfig({ SIM_DEV_CONTROLS: 'yes' })).toThrow();
  });
});

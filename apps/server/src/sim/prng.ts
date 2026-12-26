import { SimulatorError } from './errors.js';

/** Largest seed. Seeds are stored in a Postgres INTEGER column, so they must stay within 0..2^31-1. */
export const MAX_SEED = 2 ** 31 - 1;

export function checkSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new SimulatorError('INVALID_SEED', `seed must be a whole number from 0 to ${MAX_SEED}, got ${seed}`);
  }
}

/**
 * mulberry32: a small, well-known 32-bit PRNG. The same seed always gives the
 * same sequence of numbers in [0, 1), which makes a script a pure function of its seed.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Picks a key with probability proportional to its weight. Weights need not add up to 100. */
export function weightedPick<K extends string>(rand: () => number, weights: Readonly<Record<K, number>>): K {
  const keys = Object.keys(weights) as K[];
  const total = keys.reduce((sum, k) => sum + weights[k], 0);
  let r = rand() * total;
  for (const k of keys) {
    r -= weights[k];
    if (r < 0) return k;
  }
  // only reachable through floating-point rounding at the very top of the range
  const last = keys[keys.length - 1];
  if (last === undefined) throw new Error('weightedPick needs at least one weight');
  return last;
}

/** A fresh seed for a new cycle. The only impure function here; the simulator takes it as a dependency. */
export function randomSeed(): number {
  return Math.floor(Math.random() * (MAX_SEED + 1));
}

import { firstOverWindowStart, generateScript } from '../sim/index.js';
import type { Script } from '../sim/index.js';

/** An over fans can pick for. `over` is zero-based, as everywhere inside the system. */
export interface Target {
  cycle: number;
  innings: 1 | 2;
  over: number;
}

/** The parts of the latest stored ball the window needs. */
export interface LatestPosition {
  cycle: number;
  scriptIndex: number;
  innings: 1 | 2;
  over: number;
}

/**
 * The overs open for prediction right now (design-spec §6), from the latest stored ball and
 * its cycle's script. Pure: the script is a function of the cycle's seed.
 * - Mid-innings: the over after the one the latest ball was in, if the script bowls it.
 *   Between overs (the 6th legal ball just went), that is the over about to start.
 * - First overs: over 0 of innings 2 opens when the second-to-last over of innings 1 starts,
 *   and over 0 of innings 1 of the next cycle when the second-to-last over of innings 2
 *   starts, so each has at least a full over of window although no countdown exists.
 * With no ball stored yet there is no window: the very first over of a fresh database is the
 * one over that cannot be predicted (documented in the README).
 */
export function openTargets(latest: LatestPosition | null, script: Pick<Script, 'entries'>): Target[] {
  if (!latest) return [];
  const targets: Target[] = [];
  const nextOver = latest.over + 1;
  if (script.entries.some((e) => e.innings === latest.innings && e.over === nextOver)) {
    targets.push({ cycle: latest.cycle, innings: latest.innings, over: nextOver });
  }
  if (latest.scriptIndex >= firstOverWindowStart(script, latest.innings)) {
    targets.push(latest.innings === 1 ? { cycle: latest.cycle, innings: 2, over: 0 } : { cycle: latest.cycle + 1, innings: 1, over: 0 });
  }
  return targets;
}

/** The target matching a pick's innings and over, if that over is open. */
export function findTarget(targets: readonly Target[], innings: number, over: number): Target | null {
  return targets.find((t) => t.innings === innings && t.over === over) ?? null;
}

// generateScript is pure but not free (a few ms); scripts are cached by seed, a handful at most
const cache = new Map<number, Script>();
export function scriptForSeed(seed: number): Script {
  let script = cache.get(seed);
  if (!script) {
    script = generateScript(seed);
    if (cache.size >= 8) cache.delete(cache.keys().next().value as number);
    cache.set(seed, script);
  }
  return script;
}

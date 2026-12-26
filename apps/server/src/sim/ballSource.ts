import type { ScriptEntry } from './script.js';

/** Which loop of the demo match is playing, and the seeds behind it. */
export interface CycleInfo {
  cycle: number;
  seed: number;
  /** chosen in advance so the next cycle's first over can open for predictions */
  nextSeed: number;
}

/** One script entry, played. The sink assigns its `seq`. */
export interface PlayedEntry extends CycleInfo {
  entry: ScriptEntry;
}

/**
 * Where played balls are stored. In U4 this is the database: `append` stores the ball,
 * its overs row and sim_state in one transaction. The simulator keeps no position of its
 * own: the next entry to play is always countInCycle(cycle), so one script entry is
 * exactly one stored ball.
 */
export interface BallSink {
  /** the cycle of the last stored ball, or null when nothing is stored yet (a fresh deploy) */
  currentCycle(): Promise<CycleInfo | null>;
  countInCycle(cycle: number): Promise<number>;
  append(played: PlayedEntry): Promise<void>;
}

/** Anything that produces balls: the simulator now, a licensed data feed later. */
export interface BallSource {
  start(): Promise<void>;
  /** stops the timer and waits for any play in progress */
  stop(): Promise<void>;
  /** plays the next ball now */
  tick(): Promise<PlayedEntry>;
}

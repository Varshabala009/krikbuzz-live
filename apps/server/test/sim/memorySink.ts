import type { BallSink, CycleInfo, PlayedEntry } from '../../src/sim/index.js';

export interface StoredBall extends PlayedEntry {
  seq: number;
  /** fake-clock time when append started */
  appendedAt: number;
}

/**
 * An in-memory stand-in for the U4 database sink. Like the database it assigns seq, and it
 * rejects an entry that is not the next one for its cycle (the unique-key backstop).
 */
export class MemorySink implements BallSink {
  readonly balls: StoredBall[] = [];
  /** each append waits this long (fake timers), like a slow database */
  delayMs = 0;
  /** the next append fails once, before storing anything */
  failNext = false;

  async currentCycle(): Promise<CycleInfo | null> {
    const last = this.balls.at(-1);
    return last ? { cycle: last.cycle, seed: last.seed, nextSeed: last.nextSeed } : null;
  }

  async countInCycle(cycle: number): Promise<number> {
    return this.balls.filter((b) => b.cycle === cycle).length;
  }

  async append(played: PlayedEntry): Promise<void> {
    const appendedAt = Date.now();
    if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.failNext) {
      this.failNext = false;
      throw new Error('simulated database failure');
    }
    const expected = await this.countInCycle(played.cycle);
    if (played.entry.index !== expected) {
      throw new Error(`out of order: cycle ${played.cycle} expected index ${expected}, got ${played.entry.index}`);
    }
    this.balls.push({ ...played, seq: this.balls.length + 1, appendedAt });
  }
}

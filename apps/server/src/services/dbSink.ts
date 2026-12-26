import { serializeBall } from '../api/serializeBall.js';
import type { BallDto } from '../api/serializeBall.js';
import type { Pool } from '../db/pool.js';
import { countInCycle } from '../db/queries/balls.js';
import { readSimState } from '../db/queries/simState.js';
import { withTransaction } from '../db/tx.js';
import type { BallSink, CycleInfo, PlayedEntry } from '../sim/index.js';
import { ingestBall, NO_HOOKS } from './ingest.js';
import type { IngestHooks } from './ingest.js';

/** Called once per saved ball, after its transaction commits. Must not block (U5's hub only sends). */
/** `played` is the script entry the ball came from (its seed and index): server-side only, never sent. */
export type BallListener = (ball: BallDto, played: PlayedEntry) => void | Promise<void>;

export interface DbSinkOptions {
  matchId?: string;
  hooks?: IngestHooks;
  onListenerError?: (error: unknown) => void;
}

/** The simulator's sink backed by PostgreSQL: one transaction per ball, then listeners. */
export class DbSink implements BallSink {
  private readonly pool: Pool;
  private readonly matchId: string;
  private readonly hooks: IngestHooks;
  private readonly onListenerError: (error: unknown) => void;
  private readonly listeners = new Set<BallListener>();

  constructor(pool: Pool, options: DbSinkOptions = {}) {
    this.pool = pool;
    this.matchId = options.matchId ?? 'demo';
    this.hooks = options.hooks ?? NO_HOOKS;
    this.onListenerError = options.onListenerError ?? ((error) => console.error('ball listener failed:', error));
  }

  currentCycle(): Promise<CycleInfo | null> {
    return readSimState(this.pool, this.matchId);
  }

  countInCycle(cycle: number): Promise<number> {
    return countInCycle(this.pool, this.matchId, cycle);
  }

  async append(played: PlayedEntry): Promise<void> {
    const row = await withTransaction(this.pool, (client) => ingestBall(client, this.matchId, played, this.hooks));
    // committed: from here nothing can undo the ball
    this.notify(serializeBall(row), played);
  }

  /** Registers a listener; returns a function that removes it. */
  onBall(listener: BallListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // A failing listener is logged and skipped; it never stops the other listeners or the next ball.
  private notify(ball: BallDto, played: PlayedEntry): void {
    for (const listener of this.listeners) {
      try {
        const result = listener(ball, played);
        if (result instanceof Promise) result.catch(this.onListenerError);
      } catch (error) {
        this.onListenerError(error);
      }
    }
  }
}

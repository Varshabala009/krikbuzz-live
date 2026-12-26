import type { BallDto } from '@krikbuzz/shared';
import { serializeBall } from '../api/serializeBall.js';
import type { Pool } from '../db/pool.js';
import { ballsWithoutCommentary, insertCommentary } from '../db/queries/commentary.js';
import { simState } from '../db/queries/commentary.js';
import type { Ai } from './adapter.js';
import type { SavedLines } from './precomputed.js';
import { acceptAiLine, commentaryRequest, templateLine } from './commentary.js';
import type { CommentarySource } from './commentary.js';

export interface CommentaryLine {
  seq: number;
  text: string;
  source: CommentarySource;
}

export interface CommentaryWorkerOptions {
  pool: Pool;
  ai: Ai;
  matchId: string;
  /** after the line is stored: send it to the page (extras sockets) */
  onLine: (line: CommentaryLine) => void;
  log?: (message: string, error?: unknown) => void;
  /** the AI's whole budget per ball (design-spec §8: 2 s) */
  timeoutMs?: number;
  /** with more balls than this waiting, the oldest get the template at once */
  maxBacklog?: number;
  /** false when no one is connected: the line is still written, from the template, with no model call */
  hasAudience?: () => boolean;
  /** lines written in advance for some seeded matches; used first, when the ball's hash matches */
  saved?: SavedLines;
}

/** Which script entry a ball is: the cycle's seed and the entry's index. Server-side only. */
export interface BallKey {
  seed: number;
  index: number;
}

/**
 * Writes one line per ball, after the ball is stored and already sent. onBall() only queues
 * and returns: it never makes the ball path wait. Balls are handled one at a time; if the AI
 * is slow, the template line is used, so the queue cannot grow without limit.
 */
export class CommentaryWorker {
  private readonly queue: { ball: BallDto; key: BallKey | null }[] = [];
  private running: Promise<void> | null = null;
  private readonly timeoutMs: number;
  private readonly maxBacklog: number;

  constructor(private readonly opts: CommentaryWorkerOptions) {
    this.timeoutMs = opts.timeoutMs ?? 2000;
    this.maxBacklog = opts.maxBacklog ?? 3;
  }

  /** A DbSink listener: runs after the commit; returns at once. */
  onBall(ball: BallDto, key: BallKey | null = null): void {
    this.queue.push({ ball, key });
    this.running ??= this.drain().finally(() => { this.running = null; });
  }

  /** Resolves when the queue is empty (for tests and shutdown). */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  /** On startup: every recent ball without a line gets the template one (no AI quota spent). */
  async backfill(limit = 300): Promise<number> {
    const rows = await ballsWithoutCommentary(this.opts.pool, this.opts.matchId, limit);
    // the current cycle's seed is known, so its balls can still get their saved lines
    const current = await simState(this.opts.pool, this.opts.matchId);
    for (const row of rows) {
      const ball = serializeBall(row);
      const key = current && row.cycle === current.cycle ? { seed: current.seed, index: row.script_index } : null;
      const saved = this.savedLine(ball, key);
      await this.store(ball, saved ? { text: saved, source: 'ai' } : { text: templateLine(ball), source: 'template' });
    }
    return rows.length;
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const { ball, key } = this.queue.shift() as { ball: BallDto; key: BallKey | null };
      try {
        // a line written in advance for exactly this ball: no live model call
        const saved = this.savedLine(ball, key);
        if (saved) {
          await this.store(ball, { text: saved, source: 'ai' });
          continue;
        }
        // falling behind: skip the AI for this ball so the lines keep up with the feed
        const line = this.queue.length >= this.maxBacklog ? null : await this.aiLine(ball);
        await this.store(ball, line ? { text: line, source: 'ai' } : { text: templateLine(ball), source: 'template' });
      } catch (error) {
        this.opts.log?.(`commentary for seq ${ball.seq} failed`, error);
      }
    }
  }

  private savedLine(ball: BallDto, key: BallKey | null): string | null {
    return key && this.opts.saved ? this.opts.saved.lineFor(key.seed, key.index, ball) : null;
  }

  private async aiLine(ball: BallDto): Promise<string | null> {
    if (!this.opts.ai.enabled) return null;
    // nobody watching: no quota spent (the template line is stored, so /balls is still complete)
    if (this.opts.hasAudience && !this.opts.hasAudience()) return null;
    const reply = await this.opts.ai.complete('commentary', commentaryRequest(ball), { perProviderMs: this.timeoutMs, totalMs: this.timeoutMs });
    if (!reply) return null;
    const line = acceptAiLine(reply.text, ball);
    if (!line) this.opts.log?.(`commentary for seq ${ball.seq}: AI line rejected by the checks, template used`);
    return line;
  }

  private async store(ball: BallDto, line: { text: string; source: CommentarySource }): Promise<void> {
    if (await insertCommentary(this.opts.pool, this.opts.matchId, ball.seq, line.text, line.source)) {
      this.opts.onLine({ seq: ball.seq, ...line });
    }
  }
}

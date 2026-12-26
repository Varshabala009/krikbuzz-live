import type { BallDto } from '@krikbuzz/shared';
import { serializeBall } from '../api/serializeBall.js';
import type { Pool } from '../db/pool.js';
import { ballsWithoutCommentary, insertCommentary } from '../db/queries/commentary.js';
import { simState } from '../db/queries/commentary.js';
import { isEventBall } from './liveCommentary.js';
import type { LiveCommentary } from './liveCommentary.js';
import type { SavedLines } from './precomputed.js';
import { templateLine } from './commentary.js';
import type { CommentarySource } from './commentary.js';

export interface CommentaryLine {
  seq: number;
  text: string;
  source: CommentarySource;
  /** true only for a line a model wrote live for this ball ("Live AI" tag) */
  writtenLive?: true;
}

export interface CommentaryWorkerOptions {
  pool: Pool;
  /** live lines for wickets, fours and sixes (Gemini); absent: saved lines and templates only */
  live?: LiveCommentary;
  matchId: string;
  /** after the line is stored: send it to the page (extras sockets) */
  onLine: (line: CommentaryLine) => void;
  log?: (message: string, error?: unknown) => void;
  /** with more balls than this waiting, no live call: the saved line or template at once */
  maxBacklog?: number;
  /** false when no one is connected: the saved line or template is still written, with no model call */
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
  private readonly maxBacklog: number;

  constructor(private readonly opts: CommentaryWorkerOptions) {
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
        // the ball is already stored and sent; this only decides its one line
        const saved = this.savedLine(ball, key);
        const fallback = saved ? { text: saved, source: 'ai' as const } : { text: templateLine(ball), source: 'template' as const };
        const live = await this.liveLine(ball, saved ? 'saved' : 'template');
        await this.store(ball, live ? { text: live, source: 'ai', writtenLive: true } : fallback);
      } catch (error) {
        this.opts.log?.(`commentary for seq ${ball.seq} failed`, error);
      }
    }
  }

  private savedLine(ball: BallDto, key: BallKey | null): string | null {
    return key && this.opts.saved ? this.opts.saved.lineFor(key.seed, key.index, ball) : null;
  }

  /** A live line only for a wicket, four or six, while someone watches and the worker keeps up. */
  private async liveLine(ball: BallDto, fallback: 'saved' | 'template'): Promise<string | null> {
    const { live } = this.opts;
    if (!live || !isEventBall(ball)) return null;
    // nobody watching: no quota spent (the line is still stored, so /balls stays complete)
    if (this.opts.hasAudience && !this.opts.hasAudience()) return null;
    // falling behind: no live call, so the lines keep up with the feed
    if (this.queue.length >= this.maxBacklog) return null;
    const out = await live.write(ball, fallback);
    return out.line;
  }

  /** One final line per ball: the primary key drops a second one, and only a stored line is sent. */
  private async store(ball: BallDto, line: { text: string; source: CommentarySource; writtenLive?: true }): Promise<void> {
    if (await insertCommentary(this.opts.pool, this.opts.matchId, ball.seq, line.text, line.source, line.writtenLive === true)) {
      this.opts.onLine({ seq: ball.seq, ...line });
    }
  }
}

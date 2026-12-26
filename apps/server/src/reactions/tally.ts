import { REACTION_FLUSH_MS } from '@krikbuzz/shared';
import type { Reaction, ReactionsMessage } from '@krikbuzz/shared';

/**
 * Adds up live reactions per match in memory, and hands out one total per match at most once
 * a second, only when there were any. Nothing is stored, so nothing can be replayed; a restart
 * forgets the last second. The ball path never touches this.
 */
export class ReactionTally {
  private readonly pending = new Map<string, Map<Reaction, number>>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly send: (matchId: string, message: ReactionsMessage) => void, private readonly flushMs = REACTION_FLUSH_MS) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.flush(), this.flushMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.pending.clear();
  }

  add(matchId: string, counts: ReadonlyMap<Reaction, number>): void {
    let room = this.pending.get(matchId);
    if (!room) this.pending.set(matchId, (room = new Map()));
    for (const [emoji, n] of counts) room.set(emoji, (room.get(emoji) ?? 0) + n);
  }

  /** Sends and forgets each match's total; a match with no taps sends nothing. */
  flush(): void {
    for (const [matchId, room] of this.pending) {
      let total = 0;
      const counts: ReactionsMessage['counts'] = {};
      for (const [emoji, n] of room) { counts[emoji] = n; total += n; }
      if (total > 0) {
        try { this.send(matchId, { type: 'reactions', counts, total }); } catch { /* never let a send failure stop the timer */ }
      }
    }
    this.pending.clear();
  }
}

import { isReaction, MAX_TAPS_PER_REQUEST, REACTION_FLUSH_MS } from '@krikbuzz/shared';
import type { Reaction } from '@krikbuzz/shared';

/**
 * Live reactions on the page, kept free of React so they can be tested. Only real taps: the
 * page never makes up a reaction or a number. Nothing is stored; reactions are not chat.
 */

export interface SendResult { ok: boolean; status: number; retryAfterMs?: number }

/**
 * Collects taps and sends them at most once a second, at most MAX_TAPS_PER_REQUEST at a time.
 * `tap` says whether the tap was taken: beyond the cap it is not, so the page never floats a tap
 * that will not be sent. When the server refuses (429) or fails, it quietly slows down.
 */
export class TapBatcher {
  private pending = new Map<Reaction, number>();
  private pendingCount = 0;
  private cap = MAX_TAPS_PER_REQUEST;
  private pausedUntil = 0;
  private sending = false;

  constructor(
    private readonly send: (counts: Record<string, number>) => Promise<SendResult>,
    private readonly now: () => number = () => Date.now(),
    /** what was accepted, so the page can leave its own taps out of the shared totals */
    private readonly onAccepted: (counts: ReadonlyMap<Reaction, number>) => void = () => undefined,
  ) {}

  get limit(): number { return this.cap; }

  tap(emoji: Reaction): boolean {
    if (this.now() < this.pausedUntil || this.pendingCount >= this.cap) return false;
    this.pending.set(emoji, (this.pending.get(emoji) ?? 0) + 1);
    this.pendingCount += 1;
    return true;
  }

  /** Called every REACTION_FLUSH_MS by the page. */
  async flush(): Promise<void> {
    if (this.sending || this.pendingCount === 0) return;
    const batch = this.pending;
    this.pending = new Map();
    this.pendingCount = 0;
    this.sending = true;
    try {
      const result = await this.send(Object.fromEntries(batch));
      if (result.ok) {
        this.onAccepted(batch);
        this.cap = Math.min(MAX_TAPS_PER_REQUEST, this.cap + 1); // recover slowly
      } else {
        this.slowDown(result.retryAfterMs);
      }
    } catch {
      this.slowDown();
    } finally {
      this.sending = false;
    }
  }

  private slowDown(retryAfterMs?: number) {
    this.pausedUntil = this.now() + (retryAfterMs ?? 5000);
    this.cap = Math.max(1, Math.floor(this.cap / 2));
  }
}
export const FLUSH_MS = REACTION_FLUSH_MS;

/**
 * The server's total includes this fan's own accepted taps, which already floated when tapped.
 * Each accepted own tap cancels one of the same emoji in the next totals, so they never float
 * twice. It may show slightly fewer than everyone's, never more.
 */
export class OwnLedger {
  private own = new Map<Reaction, number>();

  add(counts: ReadonlyMap<Reaction, number>): void {
    for (const [e, n] of counts) this.own.set(e, (this.own.get(e) ?? 0) + n);
  }

  others(counts: Record<string, unknown>): Map<Reaction, number> {
    const out = new Map<Reaction, number>();
    for (const [e, raw] of Object.entries(counts)) {
      if (!isReaction(e) || typeof raw !== 'number' || !Number.isInteger(raw) || raw <= 0) continue;
      const mine = Math.min(this.own.get(e) ?? 0, raw);
      if (mine > 0) this.own.set(e, (this.own.get(e) ?? 0) - mine);
      if (raw - mine > 0) out.set(e, raw - mine);
    }
    return out;
  }
}

/** A reactions message from the extras socket, checked; null for anything else. */
export function parseReactions(message: { type: string } & Record<string, unknown>): Record<string, unknown> | null {
  if (message.type !== 'reactions' || typeof message.counts !== 'object' || message.counts === null) return null;
  return message.counts as Record<string, unknown>;
}

/**
 * Other fans' taps arrive as one total a second; they rise spread over that second, not all at
 * once. Returns each tap with its delay, in a shuffled order so emojis mix.
 */
export function spreadOver(counts: ReadonlyMap<Reaction, number>, windowMs: number, random: () => number = Math.random): { emoji: Reaction; delayMs: number }[] {
  const taps: Reaction[] = [];
  for (const [e, n] of counts) for (let i = 0; i < n; i++) taps.push(e);
  for (let i = taps.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [taps[i], taps[j]] = [taps[j]!, taps[i]!]; }
  return taps.map((emoji, i) => ({ emoji, delayMs: Math.round(((i + random() * 0.8) / Math.max(1, taps.length)) * windowMs) }));
}

// ---- what floats: Instagram Live style ----
export const MAX_FLOATING = 20;
export const SIZE_PX = { min: 28, max: 44 } as const;
export const RISE_MS = { min: 2000, max: 3000 } as const;

export interface Floater {
  id: number;
  emoji: Reaction;
  /** px */
  size: number;
  /** ms to rise and fade */
  ms: number;
  /** px left and right of the path */
  sway: number;
  /** ms for one sway */
  swayMs: number;
  /** px from the button's centre where it starts */
  offset: number;
}

/**
 * Up to MAX_FLOATING on screen; the rest only add to a count, so nothing piles up. Sizes 28 to
 * 44 px, 2 to 3 s each, a small sway. The random source is injected so tests are exact.
 */
export class FloatQueue {
  items: Floater[] = [];
  /** taps not floated because the screen was full, shown as "+N" */
  overflow = 0;
  private nextId = 1;
  constructor(private readonly random: () => number = Math.random) {}

  add(emoji: Reaction): boolean {
    if (this.items.length >= MAX_FLOATING) { this.overflow += 1; return false; }
    const r = this.random;
    this.items.push({
      id: this.nextId++, emoji,
      size: Math.round(SIZE_PX.min + r() * (SIZE_PX.max - SIZE_PX.min)),
      ms: Math.round(RISE_MS.min + r() * (RISE_MS.max - RISE_MS.min)),
      sway: Math.round(8 + r() * 14),
      swayMs: Math.round(700 + r() * 500),
      offset: Math.round((r() - 0.5) * 16),
    });
    return true;
  }

  done(id: number): void {
    this.items = this.items.filter((f) => f.id !== id);
  }

  clearOverflow(): void { this.overflow = 0; }
}

/** Reduced motion: no floating, just the counts of the last moment, e.g. "❤️ 12 · 👏 3". */
export function countsText(counts: ReadonlyMap<Reaction, number>): string {
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([e, n]) => `${e} ${n}`).join(' · ');
}

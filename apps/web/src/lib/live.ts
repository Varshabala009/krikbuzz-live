import type { BallDto, LiveDto } from '@krikbuzz/shared';

/** The `live` totals on a commentary message, checked; null when absent or malformed. */
export function parseLive(message: { type: string } & Record<string, unknown>): LiveDto | null {
  if (message.type !== 'commentary' || typeof message.live !== 'object' || message.live === null) return null;
  const l = message.live as Partial<LiveDto>;
  const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!n(l.seq) || (l.innings !== 1 && l.innings !== 2) || !l.over || !l.partnership) return null;
  if (!n(l.over.over) || !n(l.over.runs) || !n(l.over.legalBalls) || !n(l.partnership.runs) || !n(l.partnership.balls)) return null;
  return l as LiveDto;
}

/** The server's totals, only if they are after the ball now shown; otherwise nothing (never stale). */
export function liveFor(latest: BallDto | undefined, live: LiveDto | null): LiveDto | null {
  return latest && live && live.seq === latest.seq ? live : null;
}

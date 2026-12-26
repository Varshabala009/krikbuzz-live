import type { BallDto, LiveDto } from '@krikbuzz/shared';
import { endsOver } from './overView.js';

type OverRef = { cycle: number; innings: 1 | 2; over: number };

/**
 * When the open over locks, in words, from server state only: the latest stored ball and the
 * server's count of legal balls in its over. "Locks when over 5 starts, 3 balls left".
 */
export function lockText(target: OverRef, latest: BallDto | undefined, live: LiveDto | null): string {
  const name = `over ${target.over + 1}`;
  if (!latest || latest.cycle !== target.cycle) return `Locks when ${name} starts`;
  if (latest.innings !== target.innings) return `Locks when innings ${target.innings} starts`;
  if (endsOver(latest)) return `Locks with the next ball, the first of ${name}`;
  if (latest.over + 1 === target.over && live && live.seq === latest.seq) {
    const left = Math.max(0, 6 - live.over.legalBalls);
    return `Locks when ${name} starts, ${left} ball${left === 1 ? '' : 's'} left`;
  }
  return `Locks when ${name} starts`;
}

/** The server's runs and legal balls for a locked over, only if they are for that over now. */
export function lockedProgress(pick: OverRef, latest: BallDto | undefined, live: LiveDto | null): { runs: number; legalBalls: number } | null {
  if (!latest || !live || live.seq !== latest.seq) return null;
  if (latest.cycle !== pick.cycle || live.innings !== pick.innings || live.over.over !== pick.over) return null;
  return { runs: live.over.runs, legalBalls: live.over.legalBalls };
}

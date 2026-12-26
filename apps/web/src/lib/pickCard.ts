import { ADJACENT_POINTS, EXACT_POINTS } from '@krikbuzz/shared';
import type { BallDto, LiveDto, MyPredictionDto } from '@krikbuzz/shared';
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

export type FormResult = 'exact' | 'near' | 'miss' | 'void';

/**
 * The fan's recent form, from their real saved picks as the server returned them (its latest
 * 20, newest first). Only finished picks count; void overs show but are left out of accuracy.
 */
export function recentForm(picks: readonly MyPredictionDto[]): {
  last5: { id: number; label: string; bucket: string; overRuns: number | null; points: number | null; result: FormResult }[];
  scored: number;
  exact: number;
  accuracy: number | null;
} {
  const finished = picks.filter((p) => p.status === 'scored' || p.status === 'void');
  const resultOf = (p: MyPredictionDto): FormResult => p.status === 'void' ? 'void' : p.points === EXACT_POINTS ? 'exact' : p.points === ADJACENT_POINTS ? 'near' : 'miss';
  const scored = finished.filter((p) => p.status === 'scored');
  const exact = scored.filter((p) => p.points === EXACT_POINTS).length;
  return {
    last5: finished.slice(0, 5).map((p) => ({ id: p.id, label: `Inn ${p.innings}, over ${p.over + 1}`, bucket: p.bucket, overRuns: p.overRuns, points: p.points, result: resultOf(p) })),
    scored: scored.length,
    exact,
    accuracy: scored.length === 0 ? null : Math.round((exact / scored.length) * 100),
  };
}

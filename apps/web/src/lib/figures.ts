import type { BallDto } from '@krikbuzz/shared';
import { formatOvers } from '@krikbuzz/shared';

/**
 * Batter and bowler figures for the innings of the latest ball, added up from the balls the page
 * holds, but only when they are exactly known: every ball of this innings from its first one is
 * held, with no gap. Otherwise null, and the page shows no figures at all (never a partial sum).
 * The rules match the engine's: a batter faces every delivery but a wide; a bowler is charged
 * every run but byes and leg-byes, and credited every wicket but a run-out.
 */
export interface BatterLine { runs: number; balls: number; fours: number; sixes: number }
export interface BowlerLine { legalBalls: number; overs: string; runs: number; wickets: number }
export interface InningsFigures { batters: Map<string, BatterLine>; bowlers: Map<string, BowlerLine> }

const next = (a: BallDto, b: BallDto) => a.cycle === b.cycle && a.innings === b.innings && a.seq === b.seq - 1;
/** the innings' (or loop's) first ball: its own figures are the whole score */
const opens = (b: BallDto) => b.score.innings === b.innings && b.score.runs === b.totalRuns
  && b.score.wickets === (b.wicket ? 1 : 0) && b.score.legalBalls === (b.legal ? 1 : 0);

export function inningsFigures(held: readonly BallDto[]): InningsFigures | null {
  if (held.length === 0) return null;
  let start = held.length - 1;
  while (start > 0 && next(held[start - 1]!, held[start]!)) start--;
  if (!opens(held[start]!)) return null;
  const batters = new Map<string, BatterLine>();
  const bowlers = new Map<string, BowlerLine>();
  for (const b of held.slice(start)) {
    const bat = batters.get(b.striker) ?? { runs: 0, balls: 0, fours: 0, sixes: 0 };
    bat.runs += b.batterRuns;
    if (b.extraType !== 'wide') bat.balls += 1;
    if (b.batterRuns === 4) bat.fours += 1;
    if (b.batterRuns === 6) bat.sixes += 1;
    batters.set(b.striker, bat);
    if (!batters.has(b.nonStriker)) batters.set(b.nonStriker, { runs: 0, balls: 0, fours: 0, sixes: 0 });
    const bowl = bowlers.get(b.bowler) ?? { legalBalls: 0, overs: '0.0', runs: 0, wickets: 0 };
    if (b.legal) bowl.legalBalls += 1;
    bowl.overs = formatOvers(bowl.legalBalls);
    bowl.runs += b.totalRuns - b.extras.byes - b.extras.legByes;
    if (b.wicket && b.wicket.type !== 'runout') bowl.wickets += 1;
    bowlers.set(b.bowler, bowl);
  }
  return { batters, bowlers };
}

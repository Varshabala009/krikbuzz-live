import type { BallDto, ScoreDto } from '@krikbuzz/shared';

export function score(runs: number, legalBalls = runs, extra: Partial<ScoreDto> = {}): ScoreDto {
  return {
    innings: 1, runs, wickets: 0, legalBalls, overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`, runRate: 0,
    target: null, required: null, status: 'in_progress', endReason: null, result: null,
    striker: 'A Batter', nonStriker: 'B Batter', freeHit: false, ...extra,
  };
}

/** A legal single by default: seq n leaves the score at n runs from n legal balls. */
export function ball(seq: number, extra: Partial<BallDto> = {}): BallDto {
  const legalBefore = seq - 1;
  return {
    seq, cycle: 1, innings: 1, over: Math.floor(legalBefore / 6), ballInOver: legalBefore % 6, legal: true,
    striker: 'A Batter', nonStriker: 'B Batter', bowler: 'C Bowler', batterRuns: 1, extraType: null, extraRuns: 0, totalRuns: 1,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, wicket: null, score: score(seq), commentary: null, committedAt: 0,
    ...extra,
  };
}

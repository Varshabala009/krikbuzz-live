import { scoreOf, serializeBall } from '../api/serializeBall.js';
import type { BallDto, ScoreDto } from '../api/serializeBall.js';
import type { Pool } from '../db/pool.js';
import { ballsSince, latestBall, oldestSeq } from '../db/queries/balls.js';
import * as matches from '../db/queries/matches.js';
import type { MatchRow } from '../db/queries/matches.js';

export interface MatchDto {
  id: string;
  title: string;
  simulated: boolean;
  maxOvers: number;
  /** 0 when no ball is stored yet */
  latestSeq: number;
  cycle: number | null;
}

export interface SnapshotDto extends MatchDto {
  oldestSeq: number | null;
  score: ScoreDto | null;
}

export interface BallsPage {
  balls: BallDto[];
  /** present only when balls after `since` were deleted by retention */
  oldestSeq?: number;
}

function toMatchDto(m: MatchRow): MatchDto {
  return { id: m.id, title: m.title, simulated: m.simulated, maxOvers: m.max_overs, latestSeq: m.latest_seq ?? 0, cycle: m.cycle };
}

export async function listMatches(pool: Pool): Promise<MatchDto[]> {
  return (await matches.listMatches(pool)).map(toMatchDto);
}

/** null when the match does not exist. */
export async function getSnapshot(pool: Pool, id: string): Promise<SnapshotDto | null> {
  const match = await matches.findMatch(pool, id);
  if (!match) return null;
  const [latest, oldest] = await Promise.all([latestBall(pool, id), oldestSeq(pool, id)]);
  return {
    ...toMatchDto(match),
    latestSeq: latest?.seq ?? 0,
    cycle: latest?.cycle ?? match.cycle,
    oldestSeq: oldest,
    score: latest ? scoreOf(latest.state) : null,
  };
}

/** Every stored ball with seq > since, in order. null when the match does not exist. */
export async function getBallsSince(pool: Pool, id: string, since: number): Promise<BallsPage | null> {
  if (!(await matches.findMatch(pool, id))) return null;
  const [rows, oldest] = await Promise.all([ballsSince(pool, id, since), oldestSeq(pool, id)]);
  const page: BallsPage = { balls: rows.map((r) => serializeBall(r)) };
  // seq since+1 .. oldest-1 were deleted: tell the client its replay is partial
  if (oldest !== null && oldest > since + 1) page.oldestSeq = oldest;
  return page;
}

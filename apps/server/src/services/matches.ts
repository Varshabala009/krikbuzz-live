import { scoreOf, serializeBall } from '../api/serializeBall.js';
import type { BallsPage, MatchDto, SnapshotDto } from '@krikbuzz/shared';
import type { Pool } from '../db/pool.js';
import { ballsSince, latestBall, oldestSeq } from '../db/queries/balls.js';
import * as matches from '../db/queries/matches.js';
import { liveAt } from './live.js';
import type { MatchRow } from '../db/queries/matches.js';

export type { BallsPage, MatchDto, SnapshotDto } from '@krikbuzz/shared';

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
  const live = latest ? await liveAt(pool, id, latest.seq) : null;
  return {
    ...toMatchDto(match),
    latestSeq: latest?.seq ?? 0,
    cycle: latest?.cycle ?? match.cycle,
    oldestSeq: oldest,
    score: latest ? scoreOf(latest.state) : null,
    live,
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

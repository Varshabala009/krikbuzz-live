import { pointsFor } from '@krikbuzz/shared';
import type { Bucket } from '@krikbuzz/shared';
import type { Pool, PoolClient } from '../db/pool.js';
import { latestBall } from '../db/queries/balls.js';
import { findMatch } from '../db/queries/matches.js';
import { lockOver } from '../db/queries/overs.js';
import type { OverKey, OverStatus } from '../db/queries/overs.js';
import * as q from '../db/queries/predictions.js';
import { readSimState } from '../db/queries/simState.js';
import { withTransaction } from '../db/tx.js';
import { findTarget, openTargets, scriptForSeed } from './predictionWindow.js';
import type { Target } from './predictionWindow.js';

/** The overs open for prediction now, read from the latest stored ball and its cycle's seed. */
export async function currentTargets(db: Pool | PoolClient, matchId: string): Promise<Target[]> {
  const [latest, sim] = await Promise.all([latestBall(db, matchId), readSimState(db, matchId)]);
  // sim_state is written in the same transaction as each ball, so the cycles always agree;
  // if they ever did not, refusing every pick is the safe answer
  if (!latest || !sim || sim.cycle !== latest.cycle) return [];
  return openTargets({ cycle: latest.cycle, scriptIndex: latest.script_index, innings: latest.innings, over: latest.over }, scriptForSeed(sim.seed));
}

export type SubmitOutcome =
  | { kind: 'ok'; prediction: q.PredictionRow }
  | { kind: 'match_not_found' }
  | { kind: 'closed'; reason: string }
  | { kind: 'duplicate' };

/** Thrown inside the transaction so it rolls back, including the over row lockOver may create. */
class Rejected extends Error {
  constructor(readonly outcome: Extract<SubmitOutcome, { kind: 'closed' | 'duplicate' }>) {
    super(outcome.kind);
  }
}

const describeTarget = (t: Target) => `innings ${t.innings} over ${t.over}`;

function closedReason(targets: readonly Target[]): string {
  if (targets.length === 0) return 'no over is open for predictions right now';
  return `predictions are open only for ${targets.map(describeTarget).join(' and ')} (the next over)`;
}

/**
 * Submitting a pick (design-spec §6 step 2), in one transaction:
 * find the target among the open overs → lock its overs row (the same lock the ball
 * transaction takes) → re-check after the lock → refuse unless the row is still open →
 * insert (the unique key refuses a second pick).
 * A pick committed before the over's first ball counts; after it, the row is locked: 409.
 */
export async function submitPrediction(pool: Pool, input: { userId: number; matchId: string; innings: number; over: number; bucket: Bucket }): Promise<SubmitOutcome> {
  if (!(await findMatch(pool, input.matchId))) return { kind: 'match_not_found' };
  try {
    const prediction = await withTransaction(pool, async (client) => {
      const open = await currentTargets(client, input.matchId);
      const target = findTarget(open, input.innings, input.over);
      if (!target) throw new Rejected({ kind: 'closed', reason: closedReason(open) });

      const key: OverKey = { matchId: input.matchId, ...target };
      const row = await lockOver(client, key);
      // after the lock: a ball may have committed while we waited, so check again
      const stillOpen = findTarget(await currentTargets(client, input.matchId), target.innings, target.over);
      if (row.status !== 'open' || !stillOpen || stillOpen.cycle !== target.cycle) {
        throw new Rejected({ kind: 'closed', reason: `${describeTarget(target)} has already started` });
      }
      const inserted = await q.insertPrediction(client, input.userId, key, input.bucket);
      if (!inserted) throw new Rejected({ kind: 'duplicate' });
      return inserted;
    });
    return { kind: 'ok', prediction };
  } catch (error) {
    if (error instanceof Rejected) return error.outcome;
    throw error;
  }
}

/**
 * The ingest hook for a completed over (design-spec §6 step 4), inside the ball's transaction:
 * one score row per pick (ON CONFLICT DO NOTHING), and points added only for rows actually
 * inserted, so a retry or a crash can never award points twice. A zero still adds the fan
 * to the leaderboard.
 */
export async function scoreOverPredictions(client: PoolClient, key: OverKey): Promise<void> {
  const runs = await q.overRuns(client, key);
  for (const pick of await q.picksForOver(client, key)) {
    const points = pointsFor(pick.bucket, runs);
    if (await q.insertScore(client, pick.id, points)) await q.addPoints(client, key.matchId, pick.user_id, points);
  }
}

export const LEADERBOARD_SIZE = 50;

export async function getLeaderboard(pool: Pool, matchId: string): Promise<q.LeaderboardRow[] | null> {
  if (!(await findMatch(pool, matchId))) return null;
  return q.leaderboard(pool, matchId, LEADERBOARD_SIZE);
}

/** What a fan sees about their own pick. */
export type PickStatus = 'pending' | 'live' | 'scored' | 'void';

export function pickStatus(overStatus: OverStatus): PickStatus {
  switch (overStatus) {
    case 'open':
      return 'pending';
    case 'locked':
      return 'live';
    case 'scored':
      return 'scored';
    case 'void':
      return 'void';
  }
}

export async function getMyPredictions(pool: Pool, matchId: string, userId: number) {
  const [rows, total] = await Promise.all([q.myPredictions(pool, matchId, userId, 20), q.totalPoints(pool, matchId, userId)]);
  return { rows, total };
}

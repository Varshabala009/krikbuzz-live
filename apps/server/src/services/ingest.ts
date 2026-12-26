import type { PoolClient } from '../db/pool.js';
import { ballColumns, countInCycle, insertBall, nextSeq } from '../db/queries/balls.js';
import type { BallRow } from '../db/queries/balls.js';
import {
  addToOver, lockOver, markLocked, markScored, voidCutShortOver, voidEarlierCycles,
  voidOpenRowsOfCycle, voidRestOfInnings,
} from '../db/queries/overs.js';
import type { OverKey } from '../db/queries/overs.js';
import { upsertSimState } from '../db/queries/simState.js';
import type { PlayedEntry } from '../sim/index.js';

export type IngestErrorCode = 'OUT_OF_ORDER' | 'OVER_CLOSED';

export class IngestError extends Error {
  readonly code: IngestErrorCode;

  constructor(code: IngestErrorCode, message: string) {
    super(message);
    this.name = 'IngestError';
    this.code = code;
  }
}

export interface IngestHooks {
  /** U7: score the completed over's predictions inside this same transaction. */
  scoreOverPredictions(client: PoolClient, over: OverKey): Promise<void>;
}

/** For tests and tools that store balls without predictions; startServer passes the real hook. */
export const NO_HOOKS: IngestHooks = {
  scoreOverPredictions: async () => undefined,
};

const BALLS_PER_OVER = 6;

/**
 * Saves one ball. Must run inside a transaction (the caller commits). Steps follow
 * design-spec §6 "Saving a ball"; the overs row is locked first and is the single lock
 * shared with prediction submits, so a pick is either committed before this ball or refused.
 */
export async function ingestBall(
  client: PoolClient,
  matchId: string,
  played: PlayedEntry,
  hooks: IngestHooks = NO_HOOKS,
): Promise<BallRow> {
  const cols = ballColumns(played);
  const key: OverKey = { matchId, cycle: cols.cycle, innings: cols.innings, over: cols.over };

  // a. create and lock this ball's over row
  const over = await lockOver(client, key);

  // one script entry is exactly one stored ball: the entry must be the next one of its cycle
  const stored = await countInCycle(client, matchId, cols.cycle);
  if (stored !== cols.scriptIndex) {
    throw new IngestError('OUT_OF_ORDER', `cycle ${cols.cycle} has ${stored} balls; refusing script entry ${cols.scriptIndex}`);
  }

  // b. the first delivery of the over, legal or not, locks it
  if (over.status === 'scored' || over.status === 'void') {
    throw new IngestError('OVER_CLOSED', `over ${cols.over} of innings ${cols.innings} (cycle ${cols.cycle}) is already ${over.status}`);
  }
  if (over.status === 'open') await markLocked(client, key);

  // a new cycle: earlier cycles will never continue (rows of this cycle are not touched)
  if (cols.scriptIndex === 0) await voidEarlierCycles(client, matchId, cols.cycle);

  // c. the ball, with the next seq; the primary key (match_id, seq) is the backstop
  const row = await insertBall(client, matchId, await nextSeq(client, matchId), cols);

  // d. the over's counters
  const legalBalls = await addToOver(client, key, cols.totalRuns, cols.legal);

  // e. sim_state, in the same transaction, so a restart resumes exactly here
  await upsertSimState(client, matchId, { cycle: played.cycle, seed: played.seed, nextSeed: played.nextSeed });

  // f. the 6th legal delivery completes the over
  if (cols.legal && legalBalls === BALLS_PER_OVER) {
    await markScored(client, key);
    await hooks.scoreOverPredictions(client, key);
  }

  // g. the innings ended (all out, target reached, overs used)
  const { status } = cols.state;
  if (status !== 'in_progress') {
    await voidCutShortOver(client, key);
    await voidRestOfInnings(client, key);
    if (status === 'match_complete') await voidOpenRowsOfCycle(client, matchId, cols.cycle);
  }

  return row;
}

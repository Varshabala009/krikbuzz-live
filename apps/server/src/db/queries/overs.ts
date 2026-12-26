import type { PoolClient } from '../pool.js';

export interface OverKey {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
}

export type OverStatus = 'open' | 'locked' | 'scored' | 'void';

const KEY = 'match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4';
const keyParams = (k: OverKey) => [k.matchId, k.cycle, k.innings, k.over];

/**
 * Creates the row if needed, then locks it (design-spec §6 step 0). Two transactions that
 * both create it cannot fail or duplicate it: one inserts, both then queue on the lock.
 */
export async function lockOver(client: PoolClient, key: OverKey): Promise<{ status: OverStatus; legalBalls: number }> {
  await client.query(`INSERT INTO overs (match_id, cycle, innings, over) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, keyParams(key));
  const { rows } = await client.query<{ status: OverStatus; legal_balls: number }>(
    `SELECT status, legal_balls FROM overs WHERE ${KEY} FOR UPDATE`, keyParams(key),
  );
  const row = rows[0];
  if (!row) throw new Error('the overs row vanished inside its own transaction');
  return { status: row.status, legalBalls: row.legal_balls };
}

/** The first delivery of an over (legal or not) locks it against new predictions. */
export async function markLocked(client: PoolClient, key: OverKey): Promise<void> {
  await client.query(`UPDATE overs SET status = 'locked', updated_at = now() WHERE ${KEY} AND status = 'open'`, keyParams(key));
}

/** Adds a ball to the over's counters; returns the over's legal balls afterwards. */
export async function addToOver(client: PoolClient, key: OverKey, runs: number, legal: boolean): Promise<number> {
  const { rows } = await client.query<{ legal_balls: number }>(
    `UPDATE overs SET runs = runs + $5, legal_balls = legal_balls + $6, updated_at = now()
     WHERE ${KEY} RETURNING legal_balls`,
    [...keyParams(key), runs, legal ? 1 : 0],
  );
  return rows[0]?.legal_balls ?? 0;
}

export async function markScored(client: PoolClient, key: OverKey): Promise<void> {
  await client.query(`UPDATE overs SET status = 'scored', updated_at = now() WHERE ${KEY}`, keyParams(key));
}

/** Innings over: the current over is void if it was cut short (an over with 6 legal balls is already scored). */
export async function voidCutShortOver(client: PoolClient, key: OverKey): Promise<void> {
  await client.query(
    `UPDATE overs SET status = 'void', updated_at = now()
     WHERE ${KEY} AND legal_balls < 6 AND status IN ('open', 'locked')`,
    keyParams(key),
  );
}

/** Innings over: every other open or locked over of that innings will never be bowled. */
export async function voidRestOfInnings(client: PoolClient, key: OverKey): Promise<void> {
  await client.query(
    `UPDATE overs SET status = 'void', updated_at = now()
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over <> $4 AND status IN ('open', 'locked')`,
    keyParams(key),
  );
}

/** Match over: any open row left in the finished cycle. The next cycle's rows have a higher cycle and are untouched. */
export async function voidOpenRowsOfCycle(client: PoolClient, matchId: string, cycle: number): Promise<void> {
  await client.query(
    `UPDATE overs SET status = 'void', updated_at = now() WHERE match_id = $1 AND cycle = $2 AND status = 'open'`,
    [matchId, cycle],
  );
}

/**
 * A new cycle started: earlier cycles will never continue (a dev reset abandons one mid-over).
 * Without this their open or locked rows would stay forever and retention could never delete
 * those cycles. Rows of the new cycle are never touched.
 */
export async function voidEarlierCycles(client: PoolClient, matchId: string, cycle: number): Promise<void> {
  await client.query(
    `UPDATE overs SET status = 'void', updated_at = now()
     WHERE match_id = $1 AND cycle < $2 AND status IN ('open', 'locked')`,
    [matchId, cycle],
  );
}

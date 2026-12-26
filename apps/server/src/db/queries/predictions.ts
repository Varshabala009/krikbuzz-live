import type { Bucket } from '@krikbuzz/shared';
import type { Pool, PoolClient } from '../pool.js';
import type { OverKey, OverStatus } from './overs.js';

export interface PredictionRow {
  id: number;
  user_id: number;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: Bucket;
  created_at: Date;
}

/** null when this fan already has a pick for the over (the unique key decides, not a pre-check). */
export async function insertPrediction(client: PoolClient, userId: number, key: OverKey, bucket: Bucket): Promise<PredictionRow | null> {
  const { rows } = await client.query<PredictionRow>(
    `INSERT INTO predictions (user_id, match_id, cycle, innings, over, bucket) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, match_id, cycle, innings, over) DO NOTHING
     RETURNING id, user_id, cycle, innings, over, bucket, created_at`,
    [userId, key.matchId, key.cycle, key.innings, key.over, bucket],
  );
  return rows[0] ?? null;
}

/** The over's total, read inside the ball transaction that completed it. */
export async function overRuns(client: PoolClient, key: OverKey): Promise<number> {
  const { rows } = await client.query<{ runs: number }>(
    'SELECT runs FROM overs WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4',
    [key.matchId, key.cycle, key.innings, key.over],
  );
  return rows[0]?.runs ?? 0;
}

export async function picksForOver(client: PoolClient, key: OverKey): Promise<Pick<PredictionRow, 'id' | 'user_id' | 'bucket'>[]> {
  const { rows } = await client.query<Pick<PredictionRow, 'id' | 'user_id' | 'bucket'>>(
    'SELECT id, user_id, bucket FROM predictions WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4 ORDER BY id',
    [key.matchId, key.cycle, key.innings, key.over],
  );
  return rows;
}

/** true only if this call inserted the score: a retry inserts nothing and so adds no points. */
export async function insertScore(client: PoolClient, predictionId: number, points: number): Promise<boolean> {
  const { rowCount } = await client.query(
    'INSERT INTO prediction_scores (prediction_id, points) VALUES ($1, $2) ON CONFLICT (prediction_id) DO NOTHING',
    [predictionId, points],
  );
  return rowCount === 1;
}

export async function addPoints(client: PoolClient, matchId: string, userId: number, points: number): Promise<void> {
  await client.query(
    `INSERT INTO user_points (match_id, user_id, points) VALUES ($1, $2, $3)
     ON CONFLICT (match_id, user_id) DO UPDATE SET points = user_points.points + excluded.points, updated_at = now()`,
    [matchId, userId, points],
  );
}

export interface LeaderboardRow {
  rank: number;
  user_id: number;
  name: string;
  points: number;
}

/** Highest points first; ties share a rank (RANK, so 1, 1, 3). */
export async function leaderboard(db: Pool, matchId: string, limit: number): Promise<LeaderboardRow[]> {
  const { rows } = await db.query<LeaderboardRow>(
    `SELECT rank() OVER (ORDER BY p.points DESC)::int AS rank, p.user_id, u.name, p.points
     FROM user_points p JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1
     ORDER BY p.points DESC, u.name, p.user_id
     LIMIT $2`,
    [matchId, limit],
  );
  return rows;
}

export interface MyPredictionRow extends PredictionRow {
  over_status: OverStatus;
  over_runs: number;
  points: number | null;
}

/** A fan's latest picks with their over's state and score, newest first. */
export async function myPredictions(db: Pool, matchId: string, userId: number, limit: number): Promise<MyPredictionRow[]> {
  const { rows } = await db.query<MyPredictionRow>(
    `SELECT p.id, p.user_id, p.cycle, p.innings, p.over, p.bucket, p.created_at,
            o.status AS over_status, o.runs AS over_runs, s.points
     FROM predictions p
     JOIN overs o ON o.match_id = p.match_id AND o.cycle = p.cycle AND o.innings = p.innings AND o.over = p.over
     LEFT JOIN prediction_scores s ON s.prediction_id = p.id
     WHERE p.match_id = $1 AND p.user_id = $2
     ORDER BY p.id DESC
     LIMIT $3`,
    [matchId, userId, limit],
  );
  return rows;
}

export async function totalPoints(db: Pool, matchId: string, userId: number): Promise<number> {
  const { rows } = await db.query<{ points: number }>('SELECT points FROM user_points WHERE match_id = $1 AND user_id = $2', [matchId, userId]);
  return rows[0]?.points ?? 0;
}

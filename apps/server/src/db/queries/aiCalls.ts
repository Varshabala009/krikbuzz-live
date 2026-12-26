import type { Pool } from '../pool.js';

export type AiFeature = 'commentary' | 'moderation' | 'ask';

/** Starts a call record (before the call, so a crash mid-call still counts it); returns its id. */
export async function startAiCall(db: Pool, feature: AiFeature, provider: string, model: string): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO ai_calls (feature, provider, model) VALUES ($1, $2, $3) RETURNING id', [feature, provider, model],
  );
  return Number(rows[0]?.id);
}

export async function finishAiCall(db: Pool, id: number, ms: number, result: string, fallback: string | null): Promise<void> {
  await db.query('UPDATE ai_calls SET ms = $2, result = $3, fallback = $4 WHERE id = $1', [id, Math.max(0, Math.round(ms)), result, fallback]);
}

/**
 * Attempts of one feature in the last minute, the last hour, and since midnight Pacific
 * (Google's daily quota resets then), from the database, so a restart does not reset them.
 */
export async function aiCallCounts(db: Pool, feature: AiFeature): Promise<{ minute: number; hour: number; day: number }> {
  const { rows } = await db.query<{ minute: number; hour: number; day: number }>(
    `SELECT count(*) FILTER (WHERE at > now() - interval '1 minute')::int AS minute,
            count(*) FILTER (WHERE at > now() - interval '1 hour')::int   AS hour,
            count(*)::int AS day
       FROM ai_calls
      WHERE feature = $1
        AND at >= (date_trunc('day', now() AT TIME ZONE 'America/Los_Angeles') AT TIME ZONE 'America/Los_Angeles')`,
    [feature],
  );
  return rows[0] ?? { minute: 0, hour: 0, day: 0 };
}

/** Rows older than 3 days are not needed for any limit. */
export async function pruneAiCalls(db: Pool): Promise<void> {
  await db.query("DELETE FROM ai_calls WHERE at < now() - interval '3 days'");
}

/** A finished call in one statement (chat checks and Ask, which are not capped from this table). */
export async function recordAiCall(db: Pool, e: { feature: AiFeature; provider: string; model: string; ms: number; result: string; fallback: string | null }): Promise<void> {
  await db.query(
    'INSERT INTO ai_calls (feature, provider, model, ms, result, fallback) VALUES ($1, $2, $3, $4, $5, $6)',
    [e.feature, e.provider, e.model, Math.max(0, Math.round(e.ms)), e.result, e.fallback],
  );
}

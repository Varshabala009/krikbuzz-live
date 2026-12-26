import type { Pool } from '../pool.js';

/** +1 for this UTC hour and kind; returns the count after the increment. */
export async function incrementAiUsage(db: Pool, kind: 'commentary' | 'moderation' | 'ask'): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    `INSERT INTO ai_usage (hour, kind, count) VALUES (date_trunc('hour', now() AT TIME ZONE 'UTC'), $1, 1)
     ON CONFLICT (hour, kind) DO UPDATE SET count = ai_usage.count + 1
     RETURNING count`,
    [kind],
  );
  return rows[0]?.count ?? 0;
}

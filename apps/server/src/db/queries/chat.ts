import type { ChatMessageDto } from '@krikbuzz/shared';
import type { Pool } from '../pool.js';

interface ChatRow {
  id: number;
  user_id: number;
  name: string;
  text: string;
  created_at: Date;
}

const toDto = (r: ChatRow): ChatMessageDto => ({ id: r.id, userId: r.user_id, name: r.name, text: r.text, createdAt: r.created_at.toISOString() });

/**
 * Stores a moderated message in the match's current cycle (retention deletes chat by cycle):
 * the cycle of the latest ball, else the simulator's, else 1 before anything has run.
 */
export async function insertChat(db: Pool, matchId: string, userId: number, text: string): Promise<ChatMessageDto> {
  const { rows } = await db.query<ChatRow>(
    `WITH c AS (
       SELECT COALESCE(
         (SELECT cycle FROM balls WHERE match_id = $1 ORDER BY seq DESC LIMIT 1),
         (SELECT cycle FROM sim_state WHERE match_id = $1),
         1) AS cycle
     ), ins AS (
       INSERT INTO chat (match_id, user_id, cycle, text) SELECT $1, $2, c.cycle, $3 FROM c
       RETURNING id, user_id, text, created_at
     )
     SELECT ins.*, u.name FROM ins JOIN users u ON u.id = ins.user_id`,
    [matchId, userId, text],
  );
  return toDto(rows[0] as ChatRow);
}

/** The last `limit` messages, oldest first. */
export async function recentChat(db: Pool, matchId: string, limit = 50): Promise<ChatMessageDto[]> {
  const { rows } = await db.query<ChatRow>(
    `SELECT * FROM (
       SELECT c.id, c.user_id, u.name, c.text, c.created_at FROM chat c JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1 ORDER BY c.id DESC LIMIT $2
     ) t ORDER BY id`,
    [matchId, limit],
  );
  return rows.map(toDto);
}

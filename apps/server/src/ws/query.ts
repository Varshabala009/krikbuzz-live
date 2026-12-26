import { z } from 'zod';
import { matchIdParam, sinceParam } from '../api/params.js';

const WsQuery = z.object({
  matchId: matchIdParam,
  // missing: live only, no history. Given (0 included): replay, then live.
  since: sinceParam.optional(),
  extras: z.enum(['0', '1']).optional(),
});

export interface WsParams {
  matchId: string;
  since: number | null;
  extras: boolean;
}

/** null when the query is invalid (the socket is then closed with 1008). */
export function parseWsQuery(params: URLSearchParams): WsParams | null {
  const result = WsQuery.safeParse(Object.fromEntries(params));
  if (!result.success) return null;
  return { matchId: result.data.matchId, since: result.data.since ?? null, extras: result.data.extras === '1' };
}

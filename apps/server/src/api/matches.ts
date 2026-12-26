import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Pool } from '../db/pool.js';
import { getBallsSince, getSnapshot, listMatches } from '../services/matches.js';
import type { MatchDto } from '../services/matches.js';
import { sendError } from './errors.js';
import { matchIdParam, sinceParam } from './params.js';

/**
 * The shape of GET /api/matches. The contract does not fix it; if the organisers want a
 * bare array, this is the one line to change.
 */
export const matchesResponse = (matches: MatchDto[]) => ({ matches });

const IdParams = z.object({ id: matchIdParam });

// since: a non-negative whole number; missing means 0
const BallsQuery = z.object({ since: sinceParam.optional() });

export async function matchRoutes(app: FastifyInstance, opts: { pool: Pool; watching?: (matchId: string) => number | null }): Promise<void> {
  const { pool } = opts;

  app.get('/api/matches', async () => matchesResponse(await listMatches(pool)));

  app.get('/api/matches/:id', async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const snapshot = await getSnapshot(pool, params.data.id);
    if (!snapshot) return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);
    // a real count of open connections, read now; left out when the hub is not running
    const watching = opts.watching?.(params.data.id) ?? null;
    return watching === null ? snapshot : { ...snapshot, watching };
  });

  app.get('/api/matches/:id/balls', async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const query = BallsQuery.safeParse(request.query);
    if (!query.success) return sendError(reply, 400, 'INVALID_SINCE', 'since must be a whole number of 0 or more');
    const page = await getBallsSince(pool, params.data.id, query.data.since ?? 0);
    if (!page) return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);
    return page;
  });
}

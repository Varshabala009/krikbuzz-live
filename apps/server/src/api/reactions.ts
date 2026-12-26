import { isReaction, MAX_TAPS_PER_REQUEST, REACTION_REQUESTS_PER_MINUTE } from '@krikbuzz/shared';
import type { Reaction } from '@krikbuzz/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { verifyToken } from '../auth/tokens.js';
import { sendError } from './errors.js';
import { matchIdParam } from './params.js';
import { MINUTE_MS } from './rateLimits.js';

const IdParams = z.object({ id: matchIdParam });
// at most 48 keys; each count a whole number from 1 to the per-request cap
const Body = z.object({ reactions: z.record(z.string().max(16), z.number().int().min(1).max(MAX_TAPS_PER_REQUEST)) }).strict();

export interface ReactionRouteOptions {
  secret: string;
  /** a match that is live here; no database read per tap */
  isLiveMatch: (matchId: string) => boolean;
  onReactions: (matchId: string, counts: ReadonlyMap<Reaction, number>) => void;
  now?: () => Date;
}

/**
 * POST /api/matches/:id/reactions {reactions: {"🔥": 3}} → 202 {accepted}. No sign-in needed:
 * a valid token only gives the fan their own limit bucket instead of their IP's. Only emojis
 * from the shared list, at most MAX_TAPS_PER_REQUEST taps a request. Never stored.
 */
export async function reactionRoutes(app: FastifyInstance, opts: ReactionRouteOptions): Promise<void> {
  // the token is only read for the bucket key (no database lookup); an invalid one is anonymous
  const bucket = async (request: FastifyRequest) => {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const claims = token ? await verifyToken(token, opts.secret, opts.now?.()) : null;
    (request as FastifyRequest & { reactionKey?: string }).reactionKey = claims ? `react-user:${claims.userId}` : `react-ip:${request.ip}`;
  };

  app.post('/api/matches/:id/reactions', {
    bodyLimit: 1024,
    preHandler: [
      bucket,
      app.rateLimit({
        timeWindow: MINUTE_MS,
        max: REACTION_REQUESTS_PER_MINUTE,
        keyGenerator: (r) => (r as FastifyRequest & { reactionKey?: string }).reactionKey ?? `react-ip:${r.ip}`,
      }),
    ],
  }, async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success || !opts.isLiveMatch(params.data.id)) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const body = Body.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, 'INVALID_REACTIONS', `body must be {reactions: {emoji: count}}, counts 1 to ${MAX_TAPS_PER_REQUEST}`);
    const entries = Object.entries(body.data.reactions);
    if (entries.length === 0) return sendError(reply, 400, 'INVALID_REACTIONS', 'no reactions');
    if (!entries.every(([emoji]) => isReaction(emoji))) return sendError(reply, 400, 'UNKNOWN_REACTION', 'only the listed reactions are accepted');
    const taps = entries.reduce((sum, [, n]) => sum + n, 0);
    if (taps > MAX_TAPS_PER_REQUEST) return sendError(reply, 400, 'TOO_MANY_TAPS', `at most ${MAX_TAPS_PER_REQUEST} taps a request`);
    opts.onReactions(params.data.id, new Map(entries as [Reaction, number][]));
    return reply.code(202).send({ accepted: taps });
  });
}

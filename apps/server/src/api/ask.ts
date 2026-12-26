import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ai } from '../ai/adapter.js';
import { ask } from '../ai/ask/ask.js';
import { verifyToken } from '../auth/tokens.js';
import type { Pool } from '../db/pool.js';
import { findMatch } from '../db/queries/matches.js';
import { findUserById } from '../db/queries/users.js';
import { sendError } from './errors.js';
import { matchIdParam } from './params.js';
import { MINUTE_MS } from './rateLimits.js';

const IdParams = z.object({ id: matchIdParam });
export const MAX_QUESTION = 300;
const AskBody = z.object({ question: z.string().trim().min(1).max(MAX_QUESTION) });

/** design-spec §8: anonymous callers get their own, stricter per-IP limit. */
export const ASK_PER_IP_PER_MINUTE = 10;
export const ASK_PER_USER_PER_MINUTE = 30;

export interface AskRouteOptions {
  pool: Pool;
  secret: string;
  ai: Ai;
  now?: () => Date;
}

/**
 * POST /api/matches/:id/ask {question} → 200 {answer, ...}. Public (a test call without a
 * token must work); a valid token only moves the caller to the per-user limit.
 */
export async function askRoutes(app: FastifyInstance, opts: AskRouteOptions): Promise<void> {
  // an invalid or missing token is simply "anonymous" here, never a 401
  const optionalUser = async (request: FastifyRequest) => {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const claims = token ? await verifyToken(token, opts.secret, opts.now?.()) : null;
    const user = claims ? await findUserById(opts.pool, claims.userId) : null;
    request.authUser = user ? { id: user.id, email: user.email, name: user.name, role: user.role } : null;
  };

  app.post('/api/matches/:id/ask', {
    bodyLimit: 2048,
    preHandler: [
      optionalUser,
      app.rateLimit({
        timeWindow: MINUTE_MS,
        keyGenerator: (r) => (r.authUser ? `ask-user:${r.authUser.id}` : `ask-ip:${r.ip}`),
        max: async (_r, key) => (key.startsWith('ask-user:') ? ASK_PER_USER_PER_MINUTE : ASK_PER_IP_PER_MINUTE),
      }),
    ],
  }, async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const body = AskBody.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, 'INVALID_QUESTION', `body must be {question}, 1 to ${MAX_QUESTION} characters`);
    if (!(await findMatch(opts.pool, params.data.id))) return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);
    return ask({ pool: opts.pool, ai: opts.ai }, params.data.id, body.data.question);
  });
}

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requireRole } from '../auth/guard.js';
import type { Pool } from '../db/pool.js';
import { simulate, SIMULATE_ACTIONS } from '../services/simulate.js';
import type { SimulatorFor } from '../services/simulate.js';
import { sendError } from './errors.js';
import { matchIdParam } from './params.js';
import { MINUTE_MS } from './rateLimits.js';
import type { Limits } from './rateLimits.js';

const IdParams = z.object({ id: matchIdParam });

// No body, `{}` and `{"action":"tick"}` all mean tick (design-spec §4: the default action).
const SimulateBody = z
  .object({ action: z.enum(SIMULATE_ACTIONS).default('tick') })
  .nullish()
  .transform((body) => body?.action ?? 'tick');

export interface SimulateRouteOptions {
  pool: Pool;
  secret: string;
  limits: Limits;
  simulatorFor: SimulatorFor;
  now?: () => Date;
}

/**
 * POST /api/matches/:id/simulate, admin only. Checks run in this order: token (401), role
 * (403), body (400), match (404), simulator state (409). The role comes before the match, so
 * a fan cannot use this route to find out which match ids exist.
 */
export async function simulateRoutes(app: FastifyInstance, opts: SimulateRouteOptions): Promise<void> {
  const auth = { pool: opts.pool, secret: opts.secret, ...(opts.now ? { now: opts.now } : {}) };

  app.post('/api/matches/:id/simulate', {
    bodyLimit: 1024,
    // one limit, per admin, after auth: @fastify/rate-limit runs at most one limiter per
    // request, so a per-IP limit in onRequest would silently switch this one off
    preHandler: [
      authenticate(auth),
      requireRole('admin'),
      app.rateLimit({ max: opts.limits.simulatePerUserPerMinute, timeWindow: MINUTE_MS, keyGenerator: (r) => `simulate-user:${r.authUser?.id ?? r.ip}` }),
    ],
  }, async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const body = SimulateBody.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, 'INVALID_ACTION', `action must be one of ${SIMULATE_ACTIONS.join(', ')}`);

    const action = body.data;
    const outcome = await simulate({ pool: opts.pool, simulatorFor: opts.simulatorFor }, params.data.id, action);
    switch (outcome) {
      case 'OK':
        return { action, ok: true };
      case 'MATCH_NOT_FOUND':
        return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);
      case 'SIMULATOR_OFF':
        return sendError(reply, 409, 'SIMULATOR_OFF', 'this match has no running simulator');
      case 'DEV_CONTROLS_DISABLED':
        return sendError(reply, 409, 'DEV_CONTROLS_DISABLED', `${action} is disabled in this deployment`);
    }
  });
}

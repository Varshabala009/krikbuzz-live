import { BUCKETS } from '@krikbuzz/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../auth/guard.js';
import type { Pool } from '../db/pool.js';
import { currentTargets, getLeaderboard, getMyPredictions, pickStatus, submitPrediction } from '../services/predictions.js';
import { sendError } from './errors.js';
import { fromApiOver, toApiOver } from './overBase.js';
import { matchIdParam } from './params.js';
import { MINUTE_MS } from './rateLimits.js';

const IdParams = z.object({ id: matchIdParam });

// The contract's body: {innings, over, bucket}. `over` is in API numbering (OVER_BASE).
const PredictionBody = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(0).max(99),
  bucket: z.enum(BUCKETS),
});

export const PREDICTIONS_PER_USER_PER_MINUTE = 30;

export interface PredictionRouteOptions {
  pool: Pool;
  secret: string;
  now?: () => Date;
}

/**
 * POST /api/matches/:id/predictions (fan token): 201, 400, 401, 404, 409.
 * GET /api/matches/:id/leaderboard (public).
 * GET /api/matches/:id/predictions (token): the caller's own picks and total.
 * GET /api/matches/:id/predictions/open (public): the overs open for picks now.
 */
export async function predictionRoutes(app: FastifyInstance, opts: PredictionRouteOptions): Promise<void> {
  const { pool } = opts;
  const auth = authenticate({ pool, secret: opts.secret, ...(opts.now ? { now: opts.now } : {}) });

  app.post('/api/matches/:id/predictions', {
    bodyLimit: 1024,
    preHandler: [auth, app.rateLimit({ max: PREDICTIONS_PER_USER_PER_MINUTE, timeWindow: MINUTE_MS, keyGenerator: (r) => `predict-user:${r.authUser?.id ?? r.ip}` })],
  }, async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const body = PredictionBody.safeParse(request.body);
    if (!body.success) {
      const bucketBad = body.error.issues.some((i) => i.path[0] === 'bucket');
      return sendError(reply, 400, bucketBad ? 'INVALID_BUCKET' : 'INVALID_PREDICTION', bucketBad ? `bucket must be one of ${BUCKETS.join(', ')}` : 'body must be {innings: 1 or 2, over: a whole number, bucket}');
    }
    const user = request.authUser;
    if (!user) return sendError(reply, 401, 'UNAUTHORIZED', 'a valid Bearer token is required');

    const outcome = await submitPrediction(pool, { userId: user.id, matchId: params.data.id, innings: body.data.innings, over: fromApiOver(body.data.over), bucket: body.data.bucket });
    switch (outcome.kind) {
      case 'match_not_found':
        return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);
      case 'closed':
        return sendError(reply, 409, 'PREDICTION_CLOSED', outcome.reason);
      case 'duplicate':
        return sendError(reply, 409, 'ALREADY_PREDICTED', 'you already have a prediction for this over');
      case 'ok': {
        const p = outcome.prediction;
        return reply.status(201).send({ prediction: { id: p.id, cycle: p.cycle, innings: p.innings, over: toApiOver(p.over), bucket: p.bucket, status: 'pending' } });
      }
    }
  });

  app.get('/api/matches/:id/leaderboard', async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const rows = await getLeaderboard(pool, params.data.id);
    if (!rows) return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);
    return { leaderboard: rows.map((r) => ({ rank: r.rank, userId: r.user_id, name: r.name, points: r.points })) };
  });

  app.get('/api/matches/:id/predictions/open', async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const targets = await currentTargets(pool, params.data.id);
    return { open: targets.map((t) => ({ cycle: t.cycle, innings: t.innings, over: toApiOver(t.over) })) };
  });

  app.get('/api/matches/:id/predictions', { preHandler: auth }, async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const user = request.authUser;
    if (!user) return sendError(reply, 401, 'UNAUTHORIZED', 'a valid Bearer token is required');
    const { rows, total } = await getMyPredictions(pool, params.data.id, user.id);
    return {
      totalPoints: total,
      predictions: rows.map((r) => ({
        id: r.id, cycle: r.cycle, innings: r.innings, over: toApiOver(r.over), bucket: r.bucket,
        status: pickStatus(r.over_status), overRuns: r.over_status === 'open' ? null : r.over_runs, points: r.points,
      })),
    };
  });
}

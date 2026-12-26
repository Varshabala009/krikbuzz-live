import { CHAT_MAX_LENGTH, CHAT_PER_WINDOW, CHAT_WINDOW_MS } from '@krikbuzz/shared';
import type { ChatMessageDto } from '@krikbuzz/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ai } from '../ai/adapter.js';
import { moderate, MODERATION_TIMING } from '../ai/moderation.js';
import { authenticate } from '../auth/guard.js';
import type { Pool } from '../db/pool.js';
import { insertChat, recentChat } from '../db/queries/chat.js';
import { findMatch } from '../db/queries/matches.js';
import { sendError } from './errors.js';
import { matchIdParam } from './params.js';

const IdParams = z.object({ id: matchIdParam });
const ChatBody = z.object({ text: z.string().trim().min(1).max(CHAT_MAX_LENGTH) });

export interface ChatRouteOptions {
  pool: Pool;
  secret: string;
  ai: Ai;
  /** after a message is stored: send it to the match's sockets */
  onChat: (matchId: string, message: ChatMessageDto) => void;
  moderationTiming?: { perProviderMs: number; totalMs: number };
  now?: () => Date;
}

/**
 * POST /api/matches/:id/chat {text} (fan token): 201 {message}; 400; 401; 404; 422 blocked;
 * 429 over 5 per 10 s; 503 when no check can run and the text is not a preset or emoji.
 * GET /api/matches/:id/chat (public): the last 50, oldest first.
 * The message text is never logged.
 */
export async function chatRoutes(app: FastifyInstance, opts: ChatRouteOptions): Promise<void> {
  const { pool } = opts;
  const auth = authenticate({ pool, secret: opts.secret, ...(opts.now ? { now: opts.now } : {}) });

  app.post('/api/matches/:id/chat', {
    bodyLimit: 2048,
    // the limit runs before moderation, so every attempt counts: blocked, refused and sent
    preHandler: [auth, app.rateLimit({ max: CHAT_PER_WINDOW, timeWindow: CHAT_WINDOW_MS, keyGenerator: (r) => `chat-user:${r.authUser?.id ?? r.ip}` })],
  }, async (request, reply) => {
    const user = request.authUser;
    if (!user) return sendError(reply, 401, 'UNAUTHORIZED', 'a valid Bearer token is required');
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    const body = ChatBody.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, 'INVALID_MESSAGE', `body must be {text}, 1 to ${CHAT_MAX_LENGTH} characters`);
    if (!(await findMatch(pool, params.data.id))) return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);

    const verdict = await moderate(opts.ai, body.data.text, opts.moderationTiming ?? MODERATION_TIMING);
    request.log.info({ userId: user.id, length: body.data.text.length, verdict: verdict.verdict, by: 'by' in verdict ? verdict.by : null }, 'chat moderated');
    if (verdict.verdict === 'block') return sendError(reply, 422, 'MESSAGE_BLOCKED', 'this message breaks the chat rules and was not sent');
    if (verdict.verdict === 'unavailable') {
      return sendError(reply, 503, 'MODERATION_UNAVAILABLE', 'moderation is unavailable: only preset phrases and emoji can be sent right now');
    }

    const message = await insertChat(pool, params.data.id, user.id, body.data.text);
    opts.onChat(params.data.id, message);
    return reply.status(201).send({ message });
  });

  app.get('/api/matches/:id/chat', async (request, reply) => {
    const params = IdParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 404, 'MATCH_NOT_FOUND', 'no such match');
    if (!(await findMatch(pool, params.data.id))) return sendError(reply, 404, 'MATCH_NOT_FOUND', `no match with id ${params.data.id}`);
    return { messages: await recentChat(pool, params.data.id) };
  });
}

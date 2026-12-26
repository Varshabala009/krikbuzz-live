import type { FastifyInstance, FastifyReply } from 'fastify';
import { isAppPage } from '../webApp.js';

/** The one error shape for every non-contract response (code-standards.md). */
export interface ErrorBody {
  error: { code: string; message: string };
}

export function sendError(reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  const body: ErrorBody = { error: { code, message } };
  return reply.status(status).send(body);
}

/** Unknown routes and unexpected failures use the same shape and never leak a stack trace. */
export function registerErrorHandlers(app: FastifyInstance, opts: { webApp?: boolean } = {}): void {
  app.setNotFoundHandler((request, reply) => {
    // a browser opening /anything gets the web app, which decides what to show; API callers
    // and scripts still get the JSON 404
    if (opts.webApp && isAppPage(request.method, request.url, request.headers.accept)) return reply.sendFile('index.html');
    return sendError(reply, 404, 'NOT_FOUND', `no route for ${request.method} ${request.url}`);
  });

  app.setErrorHandler((error: { statusCode?: number; message?: string }, request, reply) => {
    const status = error.statusCode ?? 500;
    // @fastify/rate-limit throws its 429 (Retry-After already set) and it arrives here
    if (status === 429) return sendError(reply, 429, 'RATE_LIMITED', error.message ?? 'too many requests');
    if (status < 500) return sendError(reply, status, 'BAD_REQUEST', error.message ?? 'bad request');
    request.log.error(error);
    return sendError(reply, 500, 'INTERNAL', 'internal server error');
  });
}

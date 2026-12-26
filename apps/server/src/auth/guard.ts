import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendError } from '../api/errors.js';
import type { Pool } from '../db/pool.js';
import { findUserById } from '../db/queries/users.js';
import type { Role } from '../db/queries/users.js';
import { toUserDto } from '../services/auth.js';
import type { UserDto } from '../services/auth.js';
import { verifyToken } from './tokens.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** set by authenticate(); null on routes that do not authenticate */
    authUser: UserDto | null;
  }
}

const BEARER = /^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i;

/**
 * preHandler: a valid Bearer token for a user who still exists, or 401. The user (and so the
 * role) is read from the database, never from the token.
 */
export function authenticate(deps: { pool: Pool; secret: string; now?: () => Date }) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
    const match = BEARER.exec(request.headers.authorization ?? '');
    const claims = match?.[1] ? await verifyToken(match[1], deps.secret, deps.now?.()) : null;
    const user = claims ? await findUserById(deps.pool, claims.userId) : null;
    // returning the reply tells Fastify the response is sent and the handler must not run
    if (!user) return sendError(reply, 401, 'UNAUTHORIZED', 'a valid Bearer token is required');
    request.authUser = toUserDto(user);
    return undefined;
  };
}

/** preHandler, after authenticate(): 403 unless the user has this role. */
export function requireRole(role: Role) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
    if (request.authUser?.role !== role) return sendError(reply, 403, 'FORBIDDEN', `this action needs the ${role} role`);
    return undefined;
  };
}

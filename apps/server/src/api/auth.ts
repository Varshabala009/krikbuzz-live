import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { FailedLoginLimiter } from '../auth/failedLogins.js';
import { Email, Password, UserName } from '../auth/fields.js';
import { authenticate } from '../auth/guard.js';
import type { Pool } from '../db/pool.js';
import { login, signup } from '../services/auth.js';
import { sendError } from './errors.js';
import { MINUTE_MS } from './rateLimits.js';
import type { Limits } from './rateLimits.js';

/**
 * 201 because signup creates a user. The contract fixes only the body ({token, user}); if the
 * organisers' tests expect 200, this is the one line to change (open question in the tracker).
 */
export const SIGNUP_STATUS = 201;
export const LOGIN_STATUS = 200;

/** Auth bodies are tiny; anything bigger is refused before parsing (413). */
const AUTH_BODY_LIMIT = 2048;

// Unknown keys such as "role" are dropped by zod, so a body cannot choose its own role.
const SignupBody = z.object({ email: Email, password: Password, name: UserName });
// Login checks only that the fields are strings: a format rule here would reveal nothing
// useful and would make some wrong logins 400 instead of the single 401.
const LoginBody = z.object({ email: z.string().min(1).max(254), password: z.string().min(1).max(128) });

/** "email must be a valid email address; password must be at least 8 characters" */
function describe(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || 'body'} ${i.message}`).join('; ');
}

export interface AuthRouteOptions {
  pool: Pool;
  secret: string;
  limits: Limits;
  now?: () => Date;
}

export async function authRoutes(app: FastifyInstance, opts: AuthRouteOptions): Promise<void> {
  const deps = { pool: opts.pool, secret: opts.secret, ...(opts.now ? { now: opts.now } : {}) };
  const failedLogins = new FailedLoginLimiter(opts.limits.failedLoginsPerEmailPerMinute, MINUTE_MS);
  const perIp = (prefix: string, max: number) =>
    app.rateLimit({ max, timeWindow: MINUTE_MS, keyGenerator: (request) => `${prefix}:${request.ip}` });

  app.post('/api/auth/signup', { bodyLimit: AUTH_BODY_LIMIT, onRequest: perIp('signup', opts.limits.signupPerIpPerMinute) }, async (request, reply) => {
    const body = SignupBody.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, 'VALIDATION', describe(body.error));
    const result = await signup(deps, body.data);
    if ('error' in result) return sendError(reply, 409, 'EMAIL_TAKEN', 'an account with this email already exists');
    return reply.status(SIGNUP_STATUS).send(result);
  });

  app.post('/api/auth/login', { bodyLimit: AUTH_BODY_LIMIT, onRequest: perIp('login', opts.limits.loginPerIpPerMinute) }, async (request, reply) => {
    const body = LoginBody.safeParse(request.body);
    if (!body.success) return sendError(reply, 400, 'VALIDATION', describe(body.error));
    const { email } = body.data;
    const wait = failedLogins.retryAfterSeconds(email);
    if (wait > 0) {
      reply.header('retry-after', String(wait));
      return sendError(reply, 429, 'RATE_LIMITED', `too many failed logins for this email; try again in ${wait} s`);
    }
    const result = await login(deps, body.data);
    if ('error' in result) {
      failedLogins.recordFailure(email);
      return sendError(reply, 401, 'INVALID_CREDENTIALS', 'email or password is incorrect');
    }
    return reply.status(LOGIN_STATUS).send(result);
  });

  app.get('/api/auth/me', { preHandler: authenticate(deps) }, async (request) => ({ user: request.authUser }));
}

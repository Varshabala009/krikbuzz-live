/**
 * Request limits. Per client IP unless noted; request.ip honours TRUST_PROXY, so behind a
 * host's proxy each fan gets their own bucket. Signup and login allow 300 a minute because
 * the organisers' tests may all come from one IP and need at least 100 signups a minute.
 * @fastify/rate-limit applies at most one of its limiters to a request, so each route has one.
 */
export interface Limits {
  signupPerIpPerMinute: number;
  loginPerIpPerMinute: number;
  /** failed logins only: correct logins are never counted */
  failedLoginsPerEmailPerMinute: number;
  /** per admin user, checked after the token and role, so unauthenticated calls never reach it */
  simulatePerUserPerMinute: number;
}

export const DEFAULT_LIMITS: Limits = {
  signupPerIpPerMinute: 300,
  loginPerIpPerMinute: 300,
  failedLoginsPerEmailPerMinute: 20,
  simulatePerUserPerMinute: 120,
};

export const MINUTE_MS = 60_000;

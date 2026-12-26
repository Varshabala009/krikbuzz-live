import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { Ai } from "./ai/adapter.js";
import { Ai as AiClient } from "./ai/adapter.js";
import { askRoutes } from "./api/ask.js";
import { reactionRoutes } from "./api/reactions.js";
import type { Reaction } from "@krikbuzz/shared";
import { authRoutes } from "./api/auth.js";
import { chatRoutes } from "./api/chat.js";
import type { ChatMessageDto } from "@krikbuzz/shared";
import { registerErrorHandlers } from "./api/errors.js";
import { healthRoutes } from "./api/health.js";
import { matchRoutes } from "./api/matches.js";
import { predictionRoutes } from "./api/predictions.js";
import { DEFAULT_LIMITS } from "./api/rateLimits.js";
import type { Limits } from "./api/rateLimits.js";
import { simulateRoutes } from "./api/simulate.js";
import type { Pool } from "./db/pool.js";
import type { SimulatorFor } from "./services/simulate.js";
import { webAppRoutes } from "./webApp.js";

export interface AppOptions {
  /** true for the default logger; tests may pass { stream } to read the log lines */
  logger?: FastifyServerOptions["logger"];
  /** routes that need the database are registered only when a pool is given */
  pool?: Pool;
  /** auth and simulate routes are registered only when a pool and a JWT secret are given */
  auth?: { secret: string; limits?: Partial<Limits>; now?: () => Date };
  simulatorFor?: SimulatorFor;
  /** TRUST_PROXY: false, or the number of proxy hops in front of the server */
  trustProxy?: false | number;
  /** the built web app's folder (apps/web/dist), or null/absent to serve the API only */
  webRoot?: string | null;
  /** the LLM adapter for Ask (and later moderation); default: none, so code-only answers */
  ai?: Ai;
  /** called after a chat message is stored, to send it to the sockets; default: nobody */
  onChat?: (matchId: string, message: ChatMessageDto) => void;
  /** tests shorten the moderation timeouts; default 3 s per provider, 5 s in all */
  moderationTiming?: { perProviderMs: number; totalMs: number };
  /** open WebSocket connections to a match, for the snapshot's optional `watching`; absent: not sent */
  watching?: (matchId: string) => number | null;
  /** live reactions: which matches take them, and where each accepted batch goes; absent: no route */
  reactions?: { isLiveMatch: (matchId: string) => boolean; onReactions: (matchId: string, counts: ReadonlyMap<Reaction, number>) => void };
}

// Building the app is separate from listening so tests can use inject() without a port.
export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false, trustProxy: trustProxyOption(options.trustProxy ?? false) });
  const webRoot = options.webRoot ?? null;
  registerErrorHandlers(app, { webApp: webRoot !== null });
  acceptEmptyJsonBody(app);
  app.decorateRequest("authUser", null);
  // global: false, so only routes that ask for a limit get one (health and the feed never do)
  await app.register(rateLimit, { global: false });
  // health never touches the database, so it answers even when the database is down
  await app.register(healthRoutes);
  const { pool, auth } = options;
  if (pool) await app.register(matchRoutes, { pool, ...(options.watching ? { watching: options.watching } : {}) });
  if (pool && auth) {
    const limits = { ...DEFAULT_LIMITS, ...auth.limits };
    const now = auth.now ? { now: auth.now } : {};
    await app.register(authRoutes, { pool, secret: auth.secret, limits, ...now });
    await app.register(predictionRoutes, { pool, secret: auth.secret, ...now });
    const ai = options.ai ?? new AiClient({ providers: [], usage: async () => 0, hourlyCap: { commentary: 0, ask: 0, moderation: 0 } });
    await app.register(askRoutes, { pool, secret: auth.secret, ai, ...now });
    if (options.reactions) await app.register(reactionRoutes, { secret: auth.secret, ...options.reactions, ...now });
    await app.register(chatRoutes, {
      pool, secret: auth.secret, ai, onChat: options.onChat ?? (() => undefined),
      ...(options.moderationTiming ? { moderationTiming: options.moderationTiming } : {}), ...now,
    });
    await app.register(simulateRoutes, { pool, secret: auth.secret, limits, simulatorFor: options.simulatorFor ?? (() => null), ...now });
  }
  if (webRoot) await app.register(webAppRoutes, { root: webRoot });
  return app;
}

/**
 * n hops means: trust the n proxies nearest the server, so request.ip is the address the
 * outermost trusted proxy saw (proxy-addr's meaning of a number, written out because
 * Fastify's types accept only the function form).
 */
function trustProxyOption(hops: false | number): false | ((address: string, hop: number) => boolean) {
  return hops === false ? false : (_address, hop) => hop < hops;
}

/**
 * A POST with Content-Type: application/json and no body means "no body" (so a bare
 * POST /simulate is a tick) instead of Fastify's 400. Everything else goes to Fastify's own
 * JSON parser, which keeps its prototype-poisoning protection.
 */
function acceptEmptyJsonBody(app: FastifyInstance): void {
  const parseJson = app.getDefaultJsonParser("error", "error");
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (request, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    if (text === "") done(null, undefined);
    else parseJson(request, text, done);
  });
}

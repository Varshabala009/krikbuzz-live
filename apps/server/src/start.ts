import type { FastifyInstance, FastifyServerOptions } from "fastify";
import { Ai } from "./ai/adapter.js";
import type { LlmProvider } from "./ai/adapter.js";
import { CommentaryWorker } from "./ai/commentaryWorker.js";
import { providersFromEnv } from "./ai/providers.js";
import { dbUsageCounter } from "./ai/usage.js";
import { buildApp } from "./app.js";
import { RetentionJob } from "./jobs/retention.js";
import type { ChatMessageDto } from "@krikbuzz/shared";
import { loadMigrations, migrate } from "./db/migrate.js";
import { createPoolFromConfig, pgConfigFromEnv } from "./db/pool.js";
import type { Pool } from "./db/pool.js";
import { adminFromEnv, loadEnv } from "./env.js";
import type { Env } from "./env.js";
import { seedAdmin } from "./services/auth.js";
import type { SeedOutcome } from "./services/auth.js";
import { DbSink } from "./services/dbSink.js";
import { scoreOverPredictions } from "./services/predictions.js";
import { loadSimConfig, randomSeed, Simulator } from "./sim/index.js";
import { attachWebSocket } from "./ws/attach.js";
import { Hub } from "./ws/hub.js";
import type { HubOptions } from "./ws/hub.js";
import { pgReplayStore } from "./ws/store.js";
import { webRootIfBuilt } from "./webApp.js";

/** The one simulated match: its sink feeds the hub's room of the same id. */
export const DEMO_MATCH_ID = "demo";

export interface Started {
  env: Env;
  app: FastifyInstance;
  pool: Pool;
  sink: DbSink;
  hub: Hub;
  simulator: Simulator | null;
  ai: Ai;
  commentary: CommentaryWorker;
  retention: RetentionJob;
  /** what the admin seed did; "skipped" when ADMIN_EMAIL and ADMIN_PASSWORD are not set */
  adminSeed: SeedOutcome | "skipped";
  /** stops the simulator (waiting for a ball in progress), then the sockets, the app and the pool */
  stop(): Promise<void>;
}

/**
 * Everything the server needs, without listening on a port (server.ts does that), so tests
 * can start it in-process. Throws (and the server refuses to start) if the environment is
 * invalid, migrations fail or the admin cannot be seeded. All of that happens before
 * server.ts listens, so no request is ever served without the admin in place.
 */
export async function startServer(
  source: Record<string, string | undefined> = process.env,
  options: {
    logger?: FastifyServerOptions["logger"];
    hub?: Partial<Omit<HubOptions, "store">>;
    webRoot?: string | null;
    /** tests pass fake providers (a stalled one, a failing one); default: from the keys in env */
    aiProviders?: LlmProvider[];
  } = {},
): Promise<Started> {
  const env = loadEnv(source);
  const simConfig = loadSimConfig(source);
  const pool = createPoolFromConfig(pgConfigFromEnv(env));
  const admin = adminFromEnv(env);

  let adminSeed: Started["adminSeed"] = "skipped";
  try {
    if (env.MIGRATE_ON_START) {
      const client = await pool.connect();
      try {
        await migrate(client, await loadMigrations());
      } finally {
        client.release();
      }
    }
    if (admin) adminSeed = await seedAdmin(pool, admin);
  } catch (error) {
    await pool.end();
    throw error;
  }

  // the simulator is created below; the route asks for it at request time
  let simulator: Simulator | null = null;
  // one adapter for commentary, Ask and moderation; with no key set it is off and every
  // feature uses its fallback. It logs through the app, which exists by the time it calls.
  let log: ((message: string) => void) | null = null;
  const ai = new Ai({
    providers: options.aiProviders ?? providersFromEnv(env),
    usage: dbUsageCounter(pool),
    hourlyCap: { commentary: env.AI_COMMENTARY_PER_HOUR, ask: env.AI_ASK_PER_HOUR, moderation: env.AI_MODERATION_PER_HOUR },
    log: (message) => log?.(message),
  });
  // the hub is created after the app; chat reaches it through this once it exists
  let publishChat: ((matchId: string, message: ChatMessageDto) => void) | null = null;
  const app = await buildApp({
    logger: options.logger ?? false,
    pool,
    auth: { secret: env.JWT_SECRET },
    simulatorFor: (matchId) => (matchId === DEMO_MATCH_ID ? simulator : null),
    trustProxy: env.TRUST_PROXY,
    ai,
    onChat: (matchId, message) => publishChat?.(matchId, message),
    webRoot: options.webRoot === undefined ? webRootIfBuilt() : options.webRoot,
  });
  log = (message) => app.log.warn(message);
  // the email and password are never logged
  if (admin) app.log.info(`admin account ${adminSeed}`);
  else app.log.warn("ADMIN_EMAIL and ADMIN_PASSWORD are not set: no admin account, so POST /simulate cannot be used");

  const sink = new DbSink(pool, { matchId: DEMO_MATCH_ID, hooks: { scoreOverPredictions }, onListenerError: (error) => app.log.error({ err: error }, "ball listener failed") });
  const hub = new Hub({
    log: (message, error) => app.log.warn({ err: error }, message),
    ...options.hub,
    store: pgReplayStore(pool),
  });
  // a DbSink listener runs after each commit, so a ball is never broadcast before it is stored
  sink.onBall((ball) => hub.publish(DEMO_MATCH_ID, ball));
  publishChat = (matchId, message) => hub.publishExtra(matchId, { type: "chat", ...message });

  // commentary is written after the ball is stored and sent: this listener only queues it
  const commentary = new CommentaryWorker({
    pool, ai, matchId: DEMO_MATCH_ID,
    onLine: (line) => hub.publishExtra(DEMO_MATCH_ID, { type: "commentary", ...line }),
    log: (message, error) => app.log.warn({ err: error }, message),
  });
  sink.onBall((ball) => commentary.onBall(ball));
  // balls stored while the server was down get a template line; this never delays the start
  void commentary.backfill().catch((error: unknown) => app.log.warn({ err: error }, "commentary backfill failed"));

  // deletes old cycles in small batches, outside the ball path: once now, then every 10 minutes
  const retention = new RetentionJob({ pool, log: (message, detail) => app.log.info({ detail }, message) });
  retention.start();
  attachWebSocket(app.server, hub);

  if (env.SIM_ENABLED) {
    simulator = new Simulator({
      sink,
      intervalMs: simConfig.intervalMs,
      devControls: simConfig.devControls,
      randomSeed,
      onError: (error) => app.log.error({ err: error }, "simulator play failed; retrying on the next tick"),
    });
    // resumes from the stored balls: the next entry is always the cycle's stored ball count
    await simulator.start();
  }

  return {
    env, app, pool, sink, hub, simulator, adminSeed, ai, commentary, retention,
    async stop() {
      await simulator?.stop();
      await retention.stop();
      await commentary.idle();
      await hub.close();
      await app.close();
      await pool.end();
    },
  };
}

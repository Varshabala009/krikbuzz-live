import type { FastifyInstance, FastifyServerOptions } from "fastify";
import { Ai } from "./ai/adapter.js";
import type { LlmProvider } from "./ai/adapter.js";
import { CommentaryWorker } from "./ai/commentaryWorker.js";
import { providersFromEnv } from "./ai/providers.js";
import { LiveCommentary } from "./ai/liveCommentary.js";
import { recordAiCall } from "./db/queries/aiCalls.js";
import { dbUsageCounter } from "./ai/usage.js";
import { buildApp } from "./app.js";
import { RetentionJob } from "./jobs/retention.js";
import { SavedLines, SeedDeck } from "./ai/precomputed.js";
import { simState } from "./db/queries/commentary.js";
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
import { ReactionTally } from "./reactions/tally.js";

/** a socket with more than this queued gets no reaction totals (balls still go up to the hub's 1 MB) */
const REACTION_DROP_ABOVE_BYTES = 16_384;
import { liveAt } from "./services/live.js";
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
    /** tests pass their own; default: apps/server/data/commentary-lines.json (empty if missing) */
    savedLines?: SavedLines;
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
  let callLog: ((entry: object) => void) | null = null;
  const providers = options.aiProviders ?? providersFromEnv(env);
  const ai = new Ai({
    // chat checks and Ask: Gemini first, Groq as the backup
    providers,
    usage: dbUsageCounter(pool),
    hourlyCap: { commentary: env.AI_COMMENTARY_PER_HOUR, ask: env.AI_ASK_PER_HOUR, moderation: env.AI_MODERATION_PER_HOUR },
    perMinute: env.AI_CALLS_PER_MINUTE,
    log: (message) => log?.(message),
    // every chat-check and Ask attempt: logged and recorded (no message or question text)
    onCall: (entry) => {
      callLog?.(entry);
      void recordAiCall(pool, entry).catch(() => undefined);
    },
  });
  // the hub is created after the app; chat reaches it through this once it exists
  let publishChat: ((matchId: string, message: ChatMessageDto) => void) | null = null;
  // and the snapshot's "watching" count reads the hub's open connections the same way
  let countWatching: ((matchId: string) => number) | null = null;
  // reactions are added up in memory and sent once a second to extras sockets only
  let reactions: ReactionTally | null = null;
  const app = await buildApp({
    logger: options.logger ?? false,
    pool,
    auth: { secret: env.JWT_SECRET },
    simulatorFor: (matchId) => (matchId === DEMO_MATCH_ID ? simulator : null),
    trustProxy: env.TRUST_PROXY,
    ai,
    onChat: (matchId, message) => publishChat?.(matchId, message),
    watching: (matchId) => countWatching?.(matchId) ?? null,
    reactions: { isLiveMatch: (matchId) => matchId === DEMO_MATCH_ID, onReactions: (matchId, counts) => reactions?.add(matchId, counts) },
    webRoot: options.webRoot === undefined ? webRootIfBuilt() : options.webRoot,
  });
  log = (message) => app.log.warn(message);
  callLog = (entry) => app.log.info({ ai: entry }, "ai call");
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
  countWatching = (matchId) => hub.clientCount(matchId);
  reactions = new ReactionTally((matchId, message) => hub.publishExtra(matchId, { ...message }, { dropAboveBytes: REACTION_DROP_ABOVE_BYTES }));
  reactions.start();

  // commentary is written after the ball is stored and sent: this listener only queues it
  // lines written in advance (npm run commentary:precompute); with none, everything works as before
  const savedLines = options.savedLines ?? SavedLines.load();
  const covered = savedLines.coveredSeeds();
  const commentary = new CommentaryWorker({
    saved: savedLines,
    pool, matchId: DEMO_MATCH_ID,
    // live lines for wickets, fours and sixes: Gemini only, never Groq
    live: new LiveCommentary({
      pool,
      provider: providers.find((p) => p.name === "gemini") ?? null,
      limits: { perMinute: env.AI_COMMENTARY_PER_MINUTE, perHour: env.AI_COMMENTARY_PER_HOUR, perDay: env.AI_COMMENTARY_PER_DAY },
      // feature, provider, model, time, result and fallback only: never keys, prompts or chat text
      log: (entry) => app.log.info({ ai: entry }, "ai commentary"),
    }),
    // extras only: the line, with the over and partnership totals after its ball when they can
    // be read (the plain /ws is untouched). A failed read still sends the line.
    onLine: (line) => {
      liveAt(pool, DEMO_MATCH_ID, line.seq)
        .then((live) => hub.publishExtra(DEMO_MATCH_ID, { type: "commentary", ...line, ...(live ? { live } : {}) }))
        .catch((error: unknown) => {
          app.log.warn({ err: error instanceof Error ? error.message : String(error) }, "live totals read failed");
          hub.publishExtra(DEMO_MATCH_ID, { type: "commentary", ...line });
        });
    },
    hasAudience: () => hub.clientCount(DEMO_MATCH_ID) > 0,
    log: (message, error) => app.log.warn({ err: error }, message),
  });
  sink.onBall((ball, played) => commentary.onBall(ball, { seed: played.seed, index: played.entry.index }));
  // balls stored while the server was down get a template line; this never delays the start
  void commentary.backfill().catch((error: unknown) => app.log.warn({ err: error }, "commentary backfill failed"));

  // deletes old cycles in small batches, outside the ball path: once now, then every 10 minutes
  const retention = new RetentionJob({ pool, log: (message, detail) => app.log.info({ detail }, message) });
  retention.start();
  attachWebSocket(app.server, hub);

  if (env.SIM_ENABLED) {
    // cycles play only matches with a saved line for every ball, shuffled, no repeat until all are
    // used. A cycle in progress with a covered seed resumes; one with an uncovered seed (left from
    // before the lines existed) is ended at the next play, like a reset, and seq goes on.
    let seedSource = randomSeed;
    let isPlayable: ((seed: number) => boolean) | undefined;
    if (covered.length > 0) {
      const coveredSet = new Set(covered);
      isPlayable = (seed) => coveredSet.has(seed);
      const state = await simState(pool, DEMO_MATCH_ID);
      const deck = new SeedDeck(covered, Math.random, state ? [state.seed, state.nextSeed] : []);
      seedSource = () => deck.next();
      app.log.info(`commentary: ${covered.length} matches have AI lines written in advance`);
    }
    simulator = new Simulator({
      sink,
      intervalMs: simConfig.intervalMs,
      devControls: simConfig.devControls,
      randomSeed: seedSource,
      ...(isPlayable ? { isPlayable } : {}),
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
      reactions?.stop();
      await hub.close();
      await app.close();
      await pool.end();
    },
  };
}

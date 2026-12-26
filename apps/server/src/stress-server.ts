import { randomSeed, Simulator } from "./sim/index.js";
import { startServer } from "./start.js";

/**
 * Script-only entry (scripts/loadtest --interval): the same server, but its simulator plays
 * every STRESS_INTERVAL_MS, which may be below the 500 ms minimum SIM_INTERVAL_MS allows.
 * Production uses server.js, whose limits are unchanged. Never deployed.
 */
const intervalMs = Number(process.env.STRESS_INTERVAL_MS);
if (!Number.isInteger(intervalMs) || intervalMs < 50) {
  console.error("refusing to start: STRESS_INTERVAL_MS must be a whole number of at least 50");
  process.exit(1);
}

const started = await startServer({ ...process.env, SIM_ENABLED: "false" });
const simulator = new Simulator({
  sink: started.sink,
  intervalMs,
  devControls: false,
  randomSeed,
  onError: (error) => started.app.log.error({ err: error }, "simulator play failed"),
});
await started.app.listen({ port: started.env.PORT, host: started.env.HOST });
await simulator.start();
console.log(`stress server listening on ${started.env.PORT}, a ball every ${intervalMs} ms`);

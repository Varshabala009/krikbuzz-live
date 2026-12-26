import { startServer } from "./start.js";
import type { Started } from "./start.js";

let started: Started;
try {
  started = await startServer(process.env, { logger: true });
} catch (err) {
  // bad environment or a failed migration: refuse to start rather than serve a broken schema
  console.error("refusing to start:", err instanceof Error ? err.message : err);
  process.exit(1);
}

const { app, env } = started;
try {
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (err) {
  app.log.error(err);
  await started.stop();
  process.exit(1);
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    app.log.info(`${signal}: stopping`);
    void started.stop().then(() => process.exit(0));
  });
}

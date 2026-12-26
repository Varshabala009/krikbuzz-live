# Progress Tracker

Update this file after every meaningful implementation change.

## Current Phase

- Building. Design frozen (`design-spec.md`). Build window: Tue 22 Dec to Sat 26 Dec 2026, 11:59 PM IST (the submit form says 27 Dec; treat 26 Dec as the deadline).

## Current Goal

- U1 to U5 done (Fri 25 Dec), and the U6 server step done. Nothing is committed (the author handles git). Next, in the author's order: the U11 web shell, then the U12 sign-up sheet.
- **Sat 26 Dec 2026: `npm test` is green again** (shared 111 passed; server 230 passed, 0 failed, 0 skipped; two full runs in a row). The app is **ready for a free host with no `.env`** (see the "Deploy prep" entry under Completed). Still not deployed: the host is not chosen.
- `npm run migrate` and `npm start` **verified locally** (Fri 25 Dec 2026), against Postgres 17.5 on localhost:5432, database `krikbuzz`:
  - `.env` fixed by the AI with the author's approval: the duplicated key on line 1 (`DATABASE_URL=DATABASE_URL=`) was removed, and the `@` inside the password was encoded as `%40` on both URL lines. The password was not changed.
  - The `krikbuzz` database still held an older schema, applied on 23 Dec by an earlier runner: a `schema_migrations(version, applied_at)` row `001_initial`, and 97 simulator rows with no users. With the author's approval, the `public` schema of `krikbuzz` only was dropped and recreated, with the Postgres 17 defaults (owner `pg_database_owner`, `USAGE` to `PUBLIC`). `krikbuzz_test` was not touched.
  - `npm run migrate` run 1 applied 6 files (0001 to 0006). Run 2 applied 0, already applied 6. After migrating, `matches` held `demo`, "Coastal Comets vs Highland Hawks", and `balls` held 0 rows.
  - `npm start` ran for about 12 s with SIM_INTERVAL_MS 2500:
    - `GET /api/health` returned `{"status":"ok"}`.
    - `GET /api/matches` returned the demo match, `latestSeq` 2, `cycle` 1.
    - `GET /api/matches/demo/balls?since=0` returned the balls in order, from seq 1.
    - A live-only WebSocket client on `/ws?matchId=demo` received a new `ball` message (seq 3) 1,045 ms after connecting.
    - The server was then stopped and port 3000 was free again.
- U0a merged in from `C:\Users\Varshabala\krikbuzz-live` (Fri 25 Dec): `env.ts` (PORT default 3000, HOST default 0.0.0.0), `app.ts`, `server.ts`, `api/health.ts`, `test/health.test.ts`, `tsconfig.base.json` (both packages now extend it), `.env.example`, and the `start` scripts. Versions kept from this folder: TypeScript 5.9.3 and `@types/node` 22 (U0a had TypeScript 7.1.2 and `@types/node` 26.6.12; Node here is 22.14). Fastify 5.12.10 taken from U0a. Built server checked by hand: `GET /api/health` returned `{"status":"ok"}`, listening on all interfaces. Not copied: U0a's `README.md` and its extra `.gitignore` lines (author to decide).
- U0 is still open: no repository of its own yet (`Project2` currently sits inside a git repository rooted at the user's home folder), no deploy (U0b skipped by the author until a host is chosen). The root `package.json` workspace and `.gitignore` were created during U1 because the engine tests needed them.

## Completed

- **U1 scoring engine** (`packages/shared/src/engine`), Fri 25 Dec 2026.
  - `nextState(state, delivery)` pure, never mutates its input, typed `EngineError` for every rejected delivery.
  - `ballFacts(delivery)`: the single definition of `legal`, `totalRuns`, `bowlerRuns`; called by `nextState` and (later) the ball ingest.
  - `createMatch`, `startInnings`; derived `runRate`, `requiredRunRate`, `formatOvers`, `ballLabel`, `formatRate`; `batterFigures`, `bowlerFigures`.
  - Rules: `docs/scoring-rules.md`. Fixtures: `packages/shared/test/fixtures/scoring.fixtures.ts` (protected once the author approves them).
  - Checks run: `npm test` 111 passed (4 files), `npm run typecheck` exit 0, `npm run build` exit 0.
  - Not committed: there is no project repository yet (U0). Proposed message: see `docs/AI_USAGE.md` U1 entry.
- **U3 script generator and simulator** (`apps/server/src/sim`), Fri 25 Dec 2026. No database.
  - `generateScript(seed)`: pure, mulberry32 PRNG, both innings, every delivery scored by the engine as it is generated, `startInnings` called at once for innings 2. Fictional teams "Coastal Comets" and "Highland Hawks", 22 unique names; the seed decides who bats first.
  - Bowler rules (5 per side, never two overs in a row, at most 4 each) via `chooseBowler` (most overs left, random tie-break). Batter rules: next in the order after each wicket.
  - Rule 4: `avoidWinOnLastWicket` removes the wicket (keeps the runs) when a delivery would reach the target and take the 10th wicket. This closes the U1 "won by 0 wickets" question.
  - Innings 1 always has a wicket and a boundary (deterministic regeneration). At most 30 wides and no-balls per innings, so a script is never over 300 deliveries. Measured over seeds 1 to 200: 169 to 268 deliveries, median 251 (about 10.5 minutes at 2.5 s).
  - `firstOverWindowStart(script, innings)`; a one-over innings opens at its first delivery (commented and tested).
  - `BallSink` (async `currentCycle`, `countInCycle(cycle)`, `append`), `BallSource`, `Simulator`: position always read from the sink; promise queue so plays never overlap; gap measured from the start of the previous play; `tick()` restarts the timer; `reset()` plays index 0 of the next cycle in the same queue job; `stop()` clears the timer and waits; dev controls throw `DEV_CONTROLS_DISABLED` unless `SIM_DEV_CONTROLS=true`; `randomSeed` injected.
  - `loadSimConfig`: `SIM_INTERVAL_MS` 500 to 2800 (default 2500), `SIM_DEV_CONTROLS` `true`/`false` (default false), parsed with zod.
  - Checks run: `npm test` shared 111 passed (4 files), server 44 passed (3 files); `npm run typecheck` exit 0; `npm run build` exit 0.

- **U2 SQL migrations and runner** (`apps/server/src/db`), Fri 25 Dec 2026. Verified once `.env` existed: `npx vitest run test/db` gave 2 files and 32 tests passed (6 checksum + 26 migrations), 0 skipped.
  - Six numbered files: `0001_users_and_matches`, `0002_balls_and_overs`, `0003_predictions`, `0004_chat_and_commentary`, `0005_sim_state_and_ai_usage`, `0006_seed_demo_match` ('demo', "Coastal Comets vs Highland Hawks", simulated, 20 overs).
  - Author-approved additions: `balls.delivery` (jsonb), `balls.script_index` with unique `(match_id, cycle, script_index)`, `schema_migrations.checksum` (sha256 after CRLF becomes LF), `chat.cycle` with no default (every chat insert must supply the current cycle; retention goes by cycle). Limits: email 254, names 80, chat 280, commentary 300. No Postgres extensions; case-insensitive email through a `lower(email)` unique index.
  - Runner `migrate.ts`: advisory lock, one transaction per file together with its `schema_migrations` row, skips applied files, refuses a changed (`CHECKSUM_MISMATCH`) or missing (`MISSING_FILE`) applied file. `npm run migrate` builds and then runs `migrate-cli.ts` with `node --env-file-if-exists=../../.env` (no dotenv). Without `DATABASE_URL` it exits 1 with "Invalid environment: DATABASE_URL" (checked).
  - Checks run: first without `.env` (server 59 passed, 26 skipped), then with it: all 26 database tests ran and passed. `npm run typecheck` exit 0; `npm run build` exit 0.
- **U4 ball ingest, DbSink, serializeBall, REST reads, startup** (`apps/server`), Fri 25 Dec 2026.
  - `src/db/pool.ts`, `src/db/tx.ts` (`withTransaction`), `src/db/queries/{balls,overs,simState,matches}.ts`. `ballColumns(played)` in `queries/balls.ts` is now the only Delivery-to-columns mapping (the U2 test uses it too).
  - `src/services/ingest.ts` `ingestBall`, one transaction per ball, in this order: create and lock the overs row (`INSERT ... ON CONFLICT DO NOTHING`, then `SELECT ... FOR UPDATE`); index guard (the cycle's stored count must equal `entry.index`, else `OUT_OF_ORDER`); `scored` or `void` over gives `OVER_CLOSED`; `open` becomes `locked`; on `script_index` 0, void `open`/`locked` rows of earlier cycles (never the new cycle's rows); insert with `MAX(seq)+1` (primary key as backstop); over counters; `sim_state` upsert; 6th legal ball marks `scored` and calls the `scoreOverPredictions` hook (a no-op until U7); innings end voids the current over if cut short plus the innings' other `open`/`locked` rows; match end voids the cycle's remaining `open` rows.
  - `src/services/dbSink.ts` `DbSink` implements the U3 `BallSink`. `onBall(listener)` returns an unsubscribe function; listeners run after COMMIT; a throwing or rejecting listener is logged and skipped. The U3 `Simulator` was not changed.
  - `src/api/serializeBall.ts`: the one ball shape (for replay now, for U5's WebSocket `ball` message later), including `totalRuns`, `extras{wides,noBalls,byes,legByes}`, `wicket{type,playerOut,newBatter}`, and `score{innings,runs,wickets,legalBalls,overs:"14.3",runRate,target,required,status,endReason,result,striker,nonStriker,freeHit}`, with `commentary: null`. `src/api/overBase.ts`: `OVER_BASE = 0` applied only here.
  - Routes (`src/api/matches.ts`): `GET /api/matches` gives `{"matches":[...]}` from one function (`matchesResponse`), so a bare array is a one-line change if the organisers want one. `GET /api/matches/:id` returns the snapshot (`latestSeq` 0, `cycle`/`oldestSeq`/`score` null when there are no balls). `GET /api/matches/:id/balls?since=` returns `{"balls":[...]}`: a missing `since` means 0; `since` must match `^\d+$` and be at most 2147483647, else 400 `INVALID_SINCE`; an unknown match is 404 `MATCH_NOT_FOUND`; `oldestSeq` appears only when `oldestSeq > since + 1`. Unknown routes and 500s use the `{error:{code,message}}` shape with no stack trace.
  - `src/env.ts` adds `DATABASE_URL` (required, `postgres://`), `SIM_ENABLED` and `MIGRATE_ON_START` (`true`/`false`, both default true). `src/start.ts` `startServer`: env, pool, migrations under the advisory lock (any failure ends the pool and throws, so the server refuses to start), app, `DbSink`, simulator if `SIM_ENABLED`. `stop()` stops the simulator, then the app, then the pool. `server.ts` exits 1 with the error message on a refused start and stops cleanly on SIGTERM and SIGINT. `GET /api/health` never touches the database (tested against an unreachable database).
  - Checks run: `npm test` shared 111 passed (4 files); server 127 passed, **0 skipped** (11 files, database tests included); `npm run typecheck` exit 0; `npm run build` exit 0.

- **U5 WebSocket hub, replay then live, load and reconnect scripts** (`apps/server/src/ws`, `scripts/`), Fri 25 Dec 2026.
  - `ws/hub.ts` `Hub`: a room per match; `publish(matchId, ball)` (a `DbSink` listener, so only after commit) stringifies each ball once and sends the same string to every socket. The protocol is design-spec §5: subscribe and buffer, then `ws/store.ts` `readReplay` (one `REPEATABLE READ READ ONLY` transaction: H, `oldestSeq`, `cycle` and the balls with `since < seq <= H`), then send them in order waiting for each send, then flush the buffered balls with `seq > H`; every send is guarded by `seq > lastSent`, so nothing is sent twice or backwards.
  - `/ws?matchId=&since=&extras=` (`ws/query.ts`, the same `since` rule as REST via `api/params.ts`): unknown or missing match, bad `since` or bad `extras` close with 1008. `since` given (0 too): replay then live; `since` missing: live only.
  - Plain URL: only `ball` messages (`{"type":"ball", ...serializeBall(row)}`, which now has `committedAt` = `balls.created_at` in epoch ms). `extras=1`: `hello {latestSeq, oldestSeq, cycle}` on connect, `gap {oldestSeq}` when `since < oldestSeq - 1`, and `hb {seq}` every 15 s.
  - Safety: ping every 15 s, terminate after **two** missed pongs in a row (about 30 s); live sends drop a socket over 1 MB `bufferedAmount`; replay waits for each send instead, and a replaying socket's live buffer is capped at 1,000 balls (close 1013); inbound messages are ignored, more than 20 in one second closes with 1008, over 1024 bytes is closed by `ws` with 1009; no Origin check, no per-IP cap; every send checks `readyState` and takes an error callback.
  - `ws/attach.ts` serves `/ws` on the Fastify HTTP server (`noServer`, no compression); `start.ts` wires sink, hub and server, and `stop()` now closes the sockets with 1001 before the app and pool.
  - `src/stress-server.ts`: script-only entry for the 200 ms stress run (the production `SIM_INTERVAL_MS` minimum of 500 is unchanged). Never deployed.
  - `scripts/` (compiled by `tsc -p scripts` into `scripts/dist`, part of `npm run build` and `npm run typecheck`, run with plain node; clients use Node's built-in `WebSocket`): `loadtest.ts`, `reconnect-test.ts` (`--mode reconnect`, `--mode kill`), `lib/spawnServer.ts` (child server on a temporary schema in `TEST_DATABASE_URL`, dropped afterwards; checked: 0 schemas left over).
  - Checks run: `npm test` shared 111 passed (4 files); server 153 passed, **0 skipped** (13 files, database tests included); `npm run typecheck` exit 0; `npm run build` exit 0.
  - Scripts run (local, one laptop): load test 50 clients, 60 s, 2.5 s: 23 balls, 1,150 deliveries, 0 missing / duplicate / out of order, latency p95 36 ms, spread p95 8 ms. Stress 200 ms: 290 balls, 14,450 deliveries, 0 / 0 / 0, p95 30 ms, spread p95 3 ms. Reconnect mode: seq 1..10 continuous, matches `GET /balls`. Kill mode: server hard-killed after seq 5 and restarted, client reconnected 4 times, seq 1..11 continuous, no duplicates, matches `GET /balls`. Results are in `README.md`; the live-link run waits for the deploy (U0).

- **U6 auth, roles, admin seed and `POST /simulate`** (server step), Fri 25 Dec 2026. The web sign-up sheet waits for U11.
  - **Routes:**
    - `POST /api/auth/signup {email, password, name}` returns 201 `{token, user}`. The status lives in one constant, `SIGNUP_STATUS` in `api/auth.ts`.
    - `POST /api/auth/login {email, password}` returns 200 `{token, user}`.
    - `GET /api/auth/me` returns `{user}` (not in the contract; for the web app).
    - `user` is `{id, email, name, role}` and is built field by field, so the hash cannot appear in it.
  - **Signup:**
    - Always creates a fan: zod drops unknown keys such as `role`.
    - Duplicate email gives 409 `EMAIL_TAKEN`, ignoring case (`ON CONFLICT ((lower(email)))`).
    - Field rules: email trimmed, valid, at most 254 characters; password 8 to 128 characters; name trimmed, 1 to 80. A bad field gives 400 `VALIDATION`. Bodies over 2 KB give 413.
  - **Login:**
    - A wrong password and an unknown email give the same 401 `INVALID_CREDENTIALS` body.
    - For an unknown email the server checks the password against a dummy hash, so the time taken doesn't reveal which emails exist.
  - **Passwords:** argon2id, 19 MiB, 2 passes, 1 lane (`auth/password.ts`). The `argon2` package installed from prebuilt binaries on Windows (one hash took 31 ms), so the `bcryptjs` fallback was not needed. Linux install to be checked on deploy.
  - **Tokens** (`auth/tokens.ts`, `jose`):
    - HS256 only; expire after 7 days; carry only `sub` (the user id).
    - `auth/guard.ts` `authenticate` loads the user, and so the role, from the database on every request. A deleted user gets 401 at once; a role change applies at once.
    - `requireRole('admin')` gives 403.
  - **Environment** (`env.ts`):
    - `JWT_SECRET` is required, at least 32 characters, or the server refuses to start.
    - `ADMIN_EMAIL` and `ADMIN_PASSWORD` go together: set both or neither. They are required when `NODE_ENV=production`; elsewhere they are optional and a warning is logged.
    - `ADMIN_PASSWORD` must be at least 12 characters. `ADMIN_NAME` defaults to Admin.
    - `TRUST_PROXY` is `false` or a hop count; `true` is refused.
    - Error messages give the variable names and rules, never the values.
  - **Admin seed** (`services/auth.ts` `seedAdmin`):
    - Runs in `startServer` after migrations, before `server.ts` listens.
    - The environment wins for the name and the password. The password is re-hashed only when it changed (checked with verify); a name-only change keeps the hash.
    - A fan who already owns `ADMIN_EMAIL` is never promoted. The server refuses to start with "ADMIN_EMAIL belongs to an existing fan account; refusing to promote it".
    - `upsertAdmin` was replaced by `insertAdmin` and `updateAdmin`. `updateAdmin` matches `role = 'admin'` rows only, so it can never promote anyone.
  - **`POST /api/matches/:id/simulate`:**
    - Checks run in this order: 401, 403, 400 `INVALID_ACTION`, 404 `MATCH_NOT_FOUND`, then 409 (`SIMULATOR_OFF`, or `DEV_CONTROLS_DISABLED` "… is disabled in this deployment").
    - No body, an empty JSON body and `{}` all mean `tick`. The app now treats an empty JSON body as "no body".
    - Success is 200 `{action, ok: true}`.
  - **Rate limits** (`api/rateLimits.ts`):
    - signup 300 a minute per IP; login 300 a minute per IP.
    - 20 **failed** logins a minute per email (`auth/failedLogins.ts`, in memory; correct logins are never counted).
    - simulate 120 a minute per admin, checked after auth.
    - 429 `RATE_LIMITED` with `Retry-After`. `request.ip` follows `TRUST_PROXY`.
  - **Startup and scripts:** `start.ts` creates the routes before the simulator exists; the route looks the simulator up when a request arrives. `scripts/lib/spawnServer.ts` passes a random `JWT_SECRET` to its child server.
  - **Checks run:**
    - `npm test`:
      - shared: 111 passed;
      - server: 223 passed and 2 failed out of 225 (the 2 `start.test.ts` timeouts above). Of those, the 72 new auth tests in 9 files all passed.
    - `npm run typecheck` exit 0; `npm run build` exit 0.
    - curl check against the built server, on a temporary schema in `krikbuzz_test` (dropped afterwards), with throwaway secrets: every case answered as specified, and 0 secrets or tokens were in the server log.

- **Test timeouts and deploy prep** (no unit number; between U6 and U11), Sat 26 Dec 2026.
  - **Test timeouts.** `apps/server/test/timeouts.ts` holds two constants:
    - `REAL_TIME_TEST_TIMEOUT_MS` = 15 s, for tests that wait on the real clock: `start.test.ts`, `ws/hub.test.ts`, and both suites in `ws/protocol.test.ts`. `sim/simulator.test.ts` uses fake timers, so it was left alone.
    - `CPU_HEAVY_TEST_TIMEOUT_MS` = 30 s, for `sim/script.test.ts` (generateScript, bowler rules, batter rules, rule 4, outcome mix) and the 300-ball `ingest` test. They don't wait on the clock, but in the first full run after the 15 s change they took 10 to 19 s while sharing the CPU (1 to 2 s each alone). This closes the earlier "Flaky test timeouts under load" item and the open question on the two `start.test.ts` timeouts, using option (a). The migration lock is unchanged.
  - **Environment.** `DatabaseEnv` in `env.ts` (shared with `migrate-cli.ts`) adds `DATABASE_SSL` (`true`/`false`, default false) and `DB_POOL_MAX` (1 to 100, default 5; was a fixed 10). `PORT` (default 3000) and `HOST` (default `0.0.0.0`) now treat an empty value as unset. In `db/pool.ts`, `pgConfig` sets `ssl: { rejectUnauthorized: true }` when `DATABASE_SSL=true`. `withoutSslParams` removes `sslmode`/`ssl` from `DATABASE_URL` (pg would let them override `ssl`) and keeps the other parameters. `npm run migrate` now honours `DATABASE_SSL` too.
  - **Start scripts.** `npm start` is now `node dist/server.js`: environment variables only, no `.env`. The new `npm run start:local` loads `.env` first (the old behaviour).
  - **Scripts.** `baseUrlArg` in `scripts/lib/common.ts`: `--url` accepts `http://`, `https://`, `ws://` and `wss://`. ws becomes http and wss becomes https for REST calls, the socket uses ws(s), and any trailing path is dropped. Any other scheme exits 1 with a clear message.
  - **Docs.** `README.md` merges U0a's stub with the realtime measurement section, and adds an environment variable table (example values, no secrets) and deploy steps. `.env.example` adds `DATABASE_SSL` and `DB_POOL_MAX`.
  - **Tests.** New file `test/deployEnv.test.ts` (5 tests): defaults, empty values, bad values, `pgConfig`, `withoutSslParams`. `health.test.ts` defaults updated.
  - **Checks run:**
    - `npm test` twice in a row: shared 111 passed (4 files); server 230 passed (23 files), 0 failed, 0 skipped.
    - `npm run typecheck` exit 0; `npm run build` exit 0.
    - **Clean checkout** (a copy without `node_modules`, `dist` or `.env`, in the scratchpad):
      - `npm ci` and `npm run build` exit 0.
      - Also `NODE_ENV=production npm ci --include=dev` and `npm run build` exit 0.
    - **`npm start` from that copy with environment variables only.** The setup: `NODE_ENV=production`, a throwaway admin and secret, and a temporary schema in `krikbuzz_test` (dropped afterwards). Results:
      - health returned `{"status":"ok"}`;
      - `loadtest --url ws://127.0.0.1:3917/ --clients 10 --seconds 10` passed: 10 balls, 100 deliveries, 0 missing, duplicate or out of order;
      - `--url ftp://x` was refused;
      - the server log held 0 secrets.
    - **URL conversion:** `https://`, `wss://…/ws`, `http://…/`, `ws://` and `https://…/api/health` were checked by hand against the compiled `baseUrlArg`.
  - **Not verified:** `DATABASE_SSL=true` against a real TLS database (none is available yet), and https/wss against a real TLS server.

- **U11 web shell and the U12 sign-in sheet** (`apps/web`), Sat 26 Dec 2026.
  - React 19 + Vite 8 + Tailwind 4, served by the server from `apps/web/dist` (`src/webApp.ts`, `@fastify/static`): same origin, so no CORS. A browser GET for HTML outside `/api` and `/ws` gets `index.html`; API callers still get the JSON 404. Hashed assets are cached for a year; `index.html` is sent with `no-cache`.
  - Ball, score, snapshot and auth shapes moved to `packages/shared/src/api.ts`, so the server and the client share one definition.
  - `lib/feedClient.ts` `FeedClient` holds the whole recovery protocol, without React:
    - snapshot first (loading and error states with Retry), then `/ws?since=<last applied>&extras=1`;
    - a ball is applied only if its seq is last + 1, duplicates are dropped, and the score always comes from the highest-seq ball;
    - a gap, or a heartbeat ahead of us, buffers live balls, fetches `GET /balls?since=`, applies the result and then the buffer;
    - reconnects with backoff and jitter (75% of 1, 2, 4 ... s, capped at 15 s);
    - stale after 10 s without a confirmed update, or at once when the browser is offline;
    - starts over when a hello reports fewer balls than seen (database reset).
  - **Screens and components:**
    - sticky `ScoreHeader`: score, overs, RR, target or chase, a "Simulated match" tag, and a `StatusBadge` showing the state in words and an icon;
    - newest-first `Feed`;
    - `Skeleton`, `EmptyState` and `ErrorState`;
    - `BottomSheet`: focus trap, Escape, focus returned to the opener;
    - `AuthSheet`: signup and login, labelled fields with errors tied by `aria-describedby`, server errors in words, 429 with its wait time;
    - a skip link, and a polite live region for wickets, boundaries, over ends, innings ends and connection changes only.
  - **Tests (`apps/web/test`, 38):** `feed` (7), `feedClient` (15), `ballText` (6) and `components` (10, rendered to HTML). Server `test/webApp.test.ts` (5).
  - **Checks run:**
    - `npm test`: shared 111, server 245 (24 files), web 38 (4 files), all passed;
    - `npm run typecheck` and `npm run build` exit 0;
    - smoke test of the built server on a temporary schema: `/` 200 `no-cache`, the assets 200 with year-long caching, `/anything` 200, `/api/nope` the JSON 404, and the extras socket sent `hello`, then ball 1 and ball 2.
  - **Not checked by the AI:** how it looks and behaves in a real browser and on a phone, and screen-reader output. That is for the author.
  - **Limitation:** the score carries no team names, so the result reads "Side batting first/second won by …".

- **U7 predictions and leaderboard, with the U12 predict and leaderboard panels**, Sat 26 Dec 2026.
  - `packages/shared/src/predictions.ts`: `BUCKETS`, `bucketOf` (extras count), and `pointsFor` (10 exact, 3 for either neighbour, else 0).
  - `services/predictionWindow.ts` `openTargets(latest ball, script)` is pure:
    - mid-innings, the over after the one the latest ball was in, if the script bowls it;
    - over 0 of innings 2 opens from the second-to-last over of innings 1;
    - over 0 of innings 1 of the next cycle opens from the second-to-last over of innings 2;
    - nothing opens before the first ball of a fresh database.
  - `services/predictions.ts` `submitPrediction`, in one transaction:
    - find the target among the open overs;
    - `lockOver` (the ball transaction's lock);
    - re-check the window after the lock, then refuse unless the row is still `open`;
    - insert, with the unique key as the duplicate guard.
    A rejection throws inside the transaction, so a row `lockOver` created is rolled back too.
  - `scoreOverPredictions` is plugged into the ingest hook (`start.ts`): one `prediction_scores` row per pick (`ON CONFLICT DO NOTHING`), and `user_points` is updated only for rows actually inserted. A zero still adds the fan to the board. Void overs are handled by the existing U4 void steps; their picks get no score row.
  - **Routes** (`api/predictions.ts`):
    - `POST /api/matches/:id/predictions` with `{innings, over, bucket}` (signed-in user; 30 a minute per user): 201 `{prediction}`, 400 `INVALID_BUCKET` / `INVALID_PREDICTION`, 401, 404, 409 `PREDICTION_CLOSED` (with the open over in the message) / `ALREADY_PREDICTED`;
    - `GET /api/matches/:id/leaderboard` returns `{leaderboard: [{rank, userId, name, points}]}`, the top 50, with ties sharing a rank;
    - also `GET /api/matches/:id/predictions/open` (public) and `GET /api/matches/:id/predictions` (the caller's picks and total).
  - **Web:**
    - tabs (ARIA pattern, arrow keys) in a bottom bar on a phone, and in the right column at 1024 px and up;
    - `PredictPanel`: sign-in prompt for guests; a radio-group pick form, then the server's answer in words; a call tracker for a live pick (`lib/tracker.ts`, "Scored 4, need 2 to 6 from 3 balls."); your picks with status and points;
    - `LeaderboardPanel`: a table with you highlighted.
    Both reload when the over changes or ends (`overKeyOf`), not on every ball.
  - **Tests:**
    - shared `predictions.test.ts` (4);
    - server `test/predictions/window.test.ts` (7) and `predictions.test.ts` (12): 201, 409 for wrong overs and duplicates, validation order, the lock after the first ball, a held-lock race that waits and gets 409, 12 concurrent picks against the first ball (every 201 stored, every 409 not), scoring 10/3/0 with the board, no double scoring, ties, void, and the first over of innings 2;
    - web `tracker.test.ts` (2) and 2 more component tests.
  - **Checks run:**
    - `npm test`: shared 115, server 264, web 42, all passed;
    - typecheck and build exit 0;
    - smoke test of the built server at 500 ms a ball: the open over was listed, the pick got 201, a second pick 409, the over was scored (8 runs, `0-5` gave 3 points), and the leaderboard showed the fan with 3.
  - **Not done:** `prediction_result` WebSocket messages; the panels reload over REST at each over end instead.

- **U9 AI commentary and U10 Ask the match, with their UI (Sat 26 Dec 2026).**
  - **AI adapter** (`apps/server/src/ai/adapter.ts`, `providers.ts`, `usage.ts`):
    - one `Ai.complete(kind, request, timing)` for every model call: each provider tried once, each with its own timeout, inside a total budget; Gemini first, then Groq;
    - an hourly cap per kind counted atomically in `ai_usage`; null on any failure, so every caller has a fallback;
    - keys only in env (`GEMINI_API_KEY`, `GROQ_API_KEY`), sent in headers, never logged. **No key is set in `.env` yet**, so locally everything runs on the fallbacks.
  - **Commentary** (`ai/commentary.ts`, `ai/commentaryWorker.ts`, `db/queries/commentary.ts`):
    - a DbSink listener that only queues: the ball is stored and sent first, and the line follows;
    - 2 s budget, then the template line, stored with `source = template`; if more than 3 balls are waiting, the waiting ones get the template at once;
    - an AI line must be JSON `{line}`, every number must come from the ball, every player name must belong to the ball, and it may not claim a wicket or a boundary that did not happen;
    - `commentary(match_id, seq)` PK with `ON CONFLICT DO NOTHING`: one final line per ball, and a late one is discarded;
    - startup backfill writes template lines for balls stored while the server was down;
    - sent as `{type: "commentary", seq, text, source}` to `extras=1` sockets only (the plain URL stays ball-only); `/balls` and replay carry the stored line in `ball.commentary`.
  - **Ask** (`ai/ask/intents.ts`, `answers.ts`, `ask.ts`, `db/queries/ask.ts`, `api/ask.ts`):
    - `POST /api/matches/:id/ask {question}` returns `{answer, kind, intent, scope, computation, evidence, classifiedBy}`;
    - code-first matching for the score, a batter, the top scorer, a bowler, the best bowler, an over, a range of overs, the last over, wickets and the run rate;
    - refusals for predictions ("who will win?") and for things outside the match; one clarifying question for missing or ambiguous names;
    - the model is used only to pick one of those intents when code cannot, and its choice is schema-checked (unknown players are refused). Every number comes from a fixed function over the current cycle's stored balls, using the shared `batterFigures` and `bowlerFigures`;
    - public; 10 a minute per IP anonymous, 30 a minute per signed-in user; question 1 to 300 characters; body 2 KB (413).
  - **Web:** the commentary line under each ball with an `AI` or `template` tag; an Ask tab (bottom bar on a phone, right column on desktop) with example questions, answers newest first, and a "How this was worked out" section listing scope, method and the balls used.
  - **Tests:**
    - server `test/ai/commentary.test.ts` (14: templates pass the same checks, rejected AI lines, the adapter's fallback, the cap and the timeout), `commentaryWorker.test.ts` (7, including the **30 s LLM stall**: balls stored and sent on time, every line a labelled template), `intents.test.ts` and `ask.test.ts` (top scorer against a separate SQL sum, "who will win?" refused with no model call, the limits);
    - web `commentary.test.tsx` (6).
  - **Checks run:**
    - `npm test`: shared 115, server 320, web 48, all passed;
    - typecheck and build exit 0;
    - smoke test of the built server with no AI key at 500 ms a ball: the plain socket got only `ball` (11); the extras socket got `hello`, 11 `ball` and 11 `commentary`; `/balls` had a line on 11 of 11; Ask answered the score, the top scorer and the last over, and refused "Who will win?" and "tell me a joke".
  - **Not done or not verified:** AI lines against a real provider (no key); innings summary; a `/status` page showing AI usage.

- **U8 fan chat with moderation, and its panel (Sat 26 Dec 2026).**
  - **API** (`apps/server/src/api/chat.ts`, `db/queries/chat.ts`):
    - `POST /api/matches/:id/chat {text}` with a fan token returns 201 `{message: {id, userId, name, text, createdAt}}`;
    - errors: 400 `INVALID_MESSAGE` (1 to 280 characters after trimming); 401; 404; 422 `MESSAGE_BLOCKED`; 429 `RATE_LIMITED`; 503 `MODERATION_UNAVAILABLE`;
    - `GET /api/matches/:id/chat` (public) returns the last 50, oldest first;
    - stored in the current cycle (latest ball, else `sim_state`, else 1); sent as `{type: "chat", ...message}` to `extras=1` sockets only;
    - the text is never logged: only the user id, the length and the verdict.
  - **Limit:** 5 per 10 s per user. The limiter runs before moderation, so every attempt counts, including blocked ones and 503s.
  - **Moderation** (`ai/wordlist.ts`, `ai/moderation.ts`):
    - the word list covers English and Hindi and Tamil in English letters. Matching happens after lower-casing, mapping look-alikes (`0` to o, `@` to a, `!` to i inside a word), collapsing repeated letters and joining spaced letters. Threat patterns are matched before collapsing;
    - then the model, then the backup (the AI adapter's provider order), 3 s each and 5 s in all;
    - preset phrases and emoji (shared `chat.ts`) need no model call;
    - no usable verdict (no key, timeouts, a malformed reply) means 503, unless the text is a preset or emoji. Nothing unchecked is ever stored or sent;
    - clean-word checks are in the tests ("assess", "Scunthorpe", "laudable", "chhod do", "killing it").
  - **Web:** a Chat tab with history plus live messages (merged by id; history reloads after each reconnect, since live chat is not replayed); a guest can read; the box keeps the draft on 422, 429 and 503 and says why; preset phrase and emoji buttons; `role="log"` with `aria-live="off"`, so a busy chat does not drown out score announcements. The send result goes to a status line.
  - **Tests:** shared `chat.test.ts` (3); server `test/ai/moderation.test.ts` (31: English, disguised, Hindi, Tamil, mixed, threats, clean text, the provider order, the outage, malformed verdicts) and `chat.test.ts` (12: 201 and broadcast, 401, four 422 languages, 422 from the model, `[201, 201, 422, 422, 201, 429]`, the outage 503 with presets still passing, no AI, 400, history); web `chat.test.tsx` (5).
  - **Also:** the ingest test that plays a whole match got the CPU-heavy timeout. It hit the 5 s default once, after the suite grew. The code it tests did not change.
  - **Checks run:**
    - `npm test` twice: shared 118, server 362, web 53, all passed;
    - typecheck and build exit 0;
    - smoke test of the built server with no AI key:
      - "What a shot!" and the emoji were 201;
      - "nice batting" was 503;
      - "abe chutiya" was 422;
      - "Howzat!" was 201;
      - the 6th attempt was 429;
      - the extras socket got exactly the three sent messages and the plain socket none;
      - the history matched.
  - **Not verified:** moderation by a real model (no key is set). **Without a key, only presets and emoji can be sent**, as design-spec §7 requires.

- **Docs: `ARCHITECTURE.md` and the README (Sat 26 Dec 2026).**
  - `ARCHITECTURE.md` at the repo root, written from the code. It covers:
    - a diagram of the parts and the invariants;
    - the reconnect algorithm, server and client;
    - the simulator rules and prediction locking;
    - the AI guardrails;
    - what breaks first at 100,000 fans;
    - what is not built.
  - README: a status line, a feature table with where to see each feature, an API table, the AI variables, and a "What is missing" section.
  - **Gap found while writing:** there is **no retention job**, so the tables grow by about 34,000 balls a day. This must be built or watched before deploying to a small free-tier database.

- **Retention job (Sat 26 Dec 2026).**
  - What it does: `apps/server/src/jobs/retention.ts` and `db/queries/retention.ts`; ARCHITECTURE.md describes the rules.
  - **Tests:** `test/jobs/retention.test.ts` (13), with 6 pure rule tests and 7 database tests:
    - every table is cleared for deleted cycles, and kept cycles are unchanged;
    - `users` and `user_points` are untouched;
    - under the harshest rules only the current cycle stays, and the next `seq` is max + 1;
    - recent cycles are kept;
    - a batch size of 1 gives the same result;
    - an open over keeps its cycle;
    - the statements themselves refuse the current cycle;
    - the job runs a pass at start.
  - **DATABASE_CA_CERT:** confirmed already present (env, app pool and migrator through `pgConfigFromEnv`, tests in `deployEnv.test.ts`); no change.
  - **Checks run:**
    - `npm test`: shared 118, server 375, web 53;
    - typecheck and build exit 0.
    The first full run had one failure, the hub's "two missed pongs" test, which uses 200 ms timers and expected 1 socket but saw 0 at 500 ms. It passed alone and in the next two full runs, so it is a timing flake under load. It was not changed.

- **AI providers fixed, and quota protection (Sat 26 Dec 2026).**
  - **Cause of the 404s:** both default model IDs were dead, not the URLs.
    - Gemini answered "`gemini-2.5-flash` is no longer available to new users", although the list still shows it.
    - Groq's list no longer has `llama-3.1-8b-instant`.
  - Both lists include the new defaults: `GEMINI_MODEL=gemini-3.5-flash-lite` and `GROQ_MODEL=openai/gpt-oss-20b`.
  - **gpt-oss:** with a 20-token limit, Groq returned 400 `json_validate_failed` with empty output, because the reasoning used up the tokens. Reasoning models now get `reasoning_effort: low`, `include_reasoning: false` and `max_completion_tokens` = limit + 512.
  - **Quota:**
    - `AI_CALLS_PER_MINUTE` (default 10) across all kinds, with commentary at low priority, limited to half;
    - the commentary hourly cap dropped from 300 to 30;
    - no commentary model call while no socket is connected;
    - after a 429, the provider is skipped for its Retry-After, or 30 s doubling to 10 min, and the backup is used meanwhile.
  - **Real calls**, one per provider per task, all HTTP 200:
    - commentary lines passed the checks;
    - clean chat was `allow`, and an abusive message the word list misses was `block`;
    - the Ask question was classified as `run_rate`.

    Gemini commentary took 1.6 s against the 2 s budget.
  - **Tests:** `test/ai/quota.test.ts` (9, new), and an audience test in `commentaryWorker.test.ts`.

- **Commentary written in advance, and vitest workers capped at 2 (Sat 26 Dec 2026).**
  - **Saved:** 6 matches fully covered (seeds 11, 23, 37, 41, 59, 73) and 2,015 lines in `apps/server/data/commentary-lines.json`, all from `gemini-3.5-flash-lite`.
  - **Not covered yet:**
    - seeds 67 and 89 are 8 lines short each; those batches hit repeated 503s;
    - seed 97 was not reached;
    - seeds 103, 113 and 127 were not started.

    Rerunning the same command resumes from the missing lines.
  - **Lines rejected by the checks:** 12 in all (7 on the first 3 matches, then 5). At least 2 of the 7 were wrong rejections (a six off a no-ball, four leg-byes); the boundary rule is fixed. Every rejected line was retried.
  - **Gemini 503s:** 24 retries in the 12-match run alone. No daily-quota 429 was hit.
  - **Runtime:**
    - new cycles draw only covered seeds (shuffled, no repeat until all are used);
    - the saved line is sent after the commit if the hash matches; otherwise live AI, then the template;
    - with no file, everything behaves as before.
  - **Tests:** `test/ai/precomputed.test.ts` (12), including a full covered match with 0 live calls, a hash mismatch, and a restart with backfill. There are also 2 new check tests.
  - **Checks run:** `npm test` twice, both runs shared 118, server 398, web 53, all passed (server about 108 s with 2 workers). Typecheck and build exit 0.

- **Commentary seed fix (Sat 26 Dec 2026, commit 78d5510).** A loop started before the lines file existed kept its uncovered seed, so every ball got a template line. With saved lines present, the simulator now ends such a loop at its next play (like a reset; seq goes on). 2 tests.

- **Match screen redesign, stages 1 and 2 (Sat 26 Dec 2026, not committed).**
  - **Contrast, the real cause:** the colour token for the page background was named `base`, so Tailwind compiled every `text-base` (16 px) as page-coloured text. It is renamed `page`. New palette in `apps/web/src/index.css`; every ratio is listed there (text 17.48 on page, secondary text 6.59 on cards, borders 3.55). A second bug of the same family: an unlayered `button { color: inherit }` beat utility classes. It is now in `@layer base`. A browser audit (headless Edge) of every tab at 360 px and the wide layout found 0 text below 4.5:1.
  - **Scoreboard:** four rows. Row 1: teams, innings, simulated tag, status. Row 2: score, overs, CRR, plus target, RRR and "Need X from Y balls" in a chase. Row 3: batters, bowler, partnership. Row 4: this over as chips. 187 px at 360 (was 246), 150 px at 1280 (was 162).
  - **New optional server field `live`:** the over's runs and legal balls, and the partnership, worked out on the server from stored balls (`apps/server/src/services/live.ts`). It goes on `GET /api/matches/:id` and on extras `commentary` messages only; the plain `/ws` still sends only `ball` (tested in `start.test.ts`). The browser's old over-run summing in `lib/tracker.ts` was removed.
  - **Prediction card:** open, saved, locked, scored and void states. Three large choices with icon and text. Points from `EXACT_POINTS` and `ADJACENT_POINTS`. "Locks when over N starts, K balls left" from server state. The real leaderboard position is shown, with no movement, because no history is kept. The server-side lock is proved by `apps/server/test/predictions/predictions.test.ts:102`.
  - **Feed:** over.ball, a chip, bowler to batter once (left out when the saved line already names both), one line, an "Auto" tag only on template lines, one "AI commentary" label, and an end-of-over summary instead of the score on every ball.
  - **Layout:** on a phone, the sticky scoreboard and tabs sit at the top with no bottom bar. When wide, the feed is on the left; the prediction card, then Chat / Ask / Leaders, on the right. No sideways scroll at 360, 768 or 1280.
  - **Stage 2:**
    - highlights: a wicket under 1 s, boundaries smaller, a soft change on other balls; never on replayed balls (`animateSeqFor`), and off with reduced motion;
    - the "Caught up: N balls recovered, none missing" notice, set only after the replay reaches the server's latest seq in order, with balls deleted by retention counted as missing;
    - Ask shows "How this was worked out" with tappable source balls that jump to the feed, plus 3 checked example questions;
    - actionable empty states for the leaderboard, picks and chat.
  - **Tests:** web 71 (was 60), server 405 (was 400), shared 118. Typecheck and build pass.
  - **Not checked:** the signed-in prediction states in a browser (the database is hosted, so no test account was made); a real screen reader; real phones.

- **Crash on a dropped database connection, fixed (Sat 26 Dec 2026, not committed).** The local server died with an unhandled `ECONNRESET` from the hosted database: the pool's `error` listener covers only idle connections, and a connection that drops while checked out emits `error` on its client. `createPoolFromConfig` now adds the same listener to every client on `connect`. `test/db/pool.test.ts` terminates a checked-out connection with `pg_terminate_backend`; it fails without the fix (an unhandled error) and passes with it. Server tests: 406.

- **Live AI commentary for wickets, fours and sixes (Sat 26 Dec 2026, not committed).** See `docs/AI_USAGE.md`. It adds migration 0007 (`ai_calls`, `commentary.written_live`) and `src/ai/liveCommentary.ts`. Limits: 5 a minute, 40 an hour and 200 a Pacific day, counted in the database. It pauses for 60 s after a 429 or 3 failures, then probes once. Gemini only, and the "Live AI" tag is shown only on live lines. Tests: shared 118, server 412, web 73. With a 4 s model limit (after counting) and minimal thinking, a 5-minute local watch gave 13 live, 106 saved, 0 template lines; 2 of 15 Gemini calls timed out, and 3 events hit the per-minute cap.
- **Voice Ask, smarter Ask, atmosphere (Sat 26 Dec 2026, evening, not committed).** Voice Ask covers mic input with every failure state, and read-aloud with play, pause and stop. Ask adds momentum, since the last wicket and which batter is under pressure: code computes every number and sentence, and says plainly when there are too few balls. The scoreboard gets SIX, FOUR and OUT moments, and the prediction card shows the last 5 results and accuracy. New tests cover one fan's simultaneous picks and 30 fans' scoring. Tests: shared 118, server 439, web 88. Not checked in a real browser with a microphone (see `docs/AI_USAGE.md`).
- **Voice Ask, smarter Ask and live moments: committed and pushed as 8e215a9 (Sat 26 Dec 2026, 8:18 PM IST).**
- **Hover, focus and pressed states; over-end line; "N watching"; empty states (Sat 26 Dec 2026, evening, not committed).**
  - **Hover:** each feed row has its own hover and a 1 px lift (transform only, off under reduced motion); four, six and wicket rows use their own event colours, with tints capped so every text colour keeps 4.5:1 on page and surface (measured). The side panels hover per item: pick choices (a selected pick stays filled; a hovered one gets only a border and tint), recent-pick chips, chat messages, Ask buttons, evidence and answer cards, and Board rows. Tailwind 4 puts `hover:` inside `@media (hover: hover)` (checked in the built CSS). Every button also gets a pressed state.
  - **Over-end line:** e.g. "11 runs, 1 wicket. Up from 4 last over." Made by code from the server's scores (after the over minus after the over before), not labelled AI. The comparison is left out unless the last over is fully loaded.
  - **"N watching":** an optional `watching` field on `GET /api/matches/:id`, the hub's open connections for the match. The page reads it every 15 s, only while the tab is visible. No WebSocket message was added or changed.
  - **Empty states:** Chat says "Be the first to talk about this over"; Board says "Share the link to challenge friends" when only one fan is listed.
  - **Tests:** shared 118, server 440, web 99. The existing commentary tests already covered saving by seq, order and AI failure; a reconnect-duplicate test for lines in the browser was added.

## In Progress

- Nothing.

## Next Up

Build in this order. Each unit must pass its check before the next begins.

| Unit | Work | Done when |
| --- | --- | --- |
| U0 | Repo, workspace layout, CI-free scripts, empty deploy, `/api/health` | Live URL returns `{"status":"ok"}` |
| U1 | `packages/shared` scoring engine `nextState` with all fixtures | Engine tests pass for every delivery type and innings end |
| U2 | SQL migrations: users, matches, balls, overs, predictions, prediction_scores, user_points, chat, commentary, sim_state, ai_usage | Migrations apply to a clean database |
| U3 | `generateScript(seed)`, `BallSource` interface, simulator, tick every 2.5 s, restart resume | Script replays through the engine to a valid match; restart test keeps `seq` continuous |
| U4 | Ball ingest transaction, `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls?since=` | Balls stored with `seq`; replay endpoint returns exact range |
| U5 | WebSocket hub: replay-then-live, plain `ball` messages, `&extras=1`, heartbeat | 50-client script: every ball within 1 s; reconnect test has no gaps or duplicates |
| U6 | Signup, login, roles, admin seed, `POST /simulate` (tick only in production) | Fan gets 403 on simulate; contract tests pass |
| U7 | `overs` locking, predictions, scoring, voiding, leaderboard | Concurrent submit-versus-first-ball test passes; no double points |
| U8 | Chat, rate limit (429), moderation (422), outage behaviour (503) | Chat tests pass including provider failure |
| U9 | AI adapter, commentary worker, templates, backfill on startup | 30 s LLM stall test: balls still on time; fallback labelled |
| U10 | Ask: intents, query functions, evidence, refusals, cost protection | Top-scorer answer matches stored balls; "who will win?" refused |
| U11 | Web shell: score header, status badge, feed, recovery hook | Works on a phone; airplane-mode test recovers all balls |
| U12 | Web: predict card and tracker, leaderboard, chat, Ask panels, auth sheet | Full journey usable by keyboard and screen reader |
| U13 | Catch-up card from stored balls; optional moment replay animation | Card appears only when notable events were missed |
| U14 | `/status` page, retention job, README load-test report | Measured numbers published; retention keeps data bounded |
| U15 | PWA offline scorecard, accessibility pass | Lighthouse accessibility check reviewed; offline scorecard loads |
| U16 | README.md, ARCHITECTURE.md, AI_USAGE.md final | A newcomer can run and understand the project |
| U17 | Final load test, restart test, live-link check from another device, submit | Submitted before the deadline; link verified |

**Actual build order (vertical slices, not "all frontend then all backend"):** U0, U1, U2, U3, U4, U5, then U11 (see live balls on a phone), then U6, U7, U8, U9, U10. After each of U7, U8 and U10, build that feature's panel from U12 straight away (predict card and tracker after U7, chat after U8, Ask after U10, auth sheet after U6). Then U13, U14, U15, U16, U17. Reason: the realtime path is worth the most points and the UI depends on its message shapes, so it is built first and shown on screen early; each later feature is then finished end to end before the next starts.

Optional, only after U17 prerequisites are green: Redis two-instance fan-out, AI innings summary, wicket push notifications, voice Ask.

## Confirmed Working Assumptions (author, Fri 25 Dec 2026)

- `over` and `ballInOver` are zero-based inside the system; `OVER_BASE=0` at the API edge.
- `POST /api/matches/:id/simulate` default action is `tick` (play the next scripted ball now).
- "3 for the next one" means either neighbouring bucket.
- The admin account is seeded from environment variables.
- LLM providers: Gemini and Groq behind the single AI adapter. The author adds the keys.
- Host and database: still undecided. The author said to skip "U0b" for now.
- U5: on `/ws`, `since` missing means live only (no history); `since` given, 0 included, means replay then live.
- U5: inbound WebSocket messages are ignored (unknown test clients may send keepalives or subscribe messages); only more than 20 in one second closes the socket (1008).

## Open Questions

- Is a seeded scripted demo match with no idle gap between innings acceptable? Working assumption: yes.
- Which host and which PostgreSQL provider? Must support WebSockets, no sleeping, and run until 31 Jan. Undecided; deploy deferred.
- "U0b" is not defined in the unit table. Assumed to mean the deploy half of U0 (live URL), so U0's "Done when" is checked locally until a host is chosen. Author to confirm.
- What are the current Gemini and Groq free-tier limits? Check in the provider consoles before U9.
- Resolved in U3: the engine would report "won by 0 wickets" if the target and the 10th wicket fell on the same delivery; `generateScript` never produces that (rule 4, tested on 200 seeds).
- Done in U2: `sim_state.seed` and `sim_state.next_seed` are `integer` with `CHECK (>= 0)`, matching `MAX_SEED` = 2147483647 (database test ran and passed).
- Done in U4: the Delivery-to-columns mapping lives once in `ballColumns`; `DbSink.append` refuses an out-of-order entry inside the transaction (`OUT_OF_ORDER`, tested to change nothing).
- **Signup status:** 201 (current) or 200? The contract fixes only the body `{token, user}`. If the organisers' tests expect 200, change `SIGNUP_STATUS` in `apps/server/src/api/auth.ts`. Author to ask the organisers.
- **Resolved Sat 26 Dec 2026, option (a), by the author's instruction: the two `start.test.ts` timeouts.** Migrating takes `pg_advisory_lock(727001)`, which covers the whole database, not one schema. So every test that migrates a fresh schema waits in one queue. One fresh schema takes about 250 ms alone. The auth tests now share one schema per file, which brought their run from 17 s to 9 s. Even so, the startup tests (fixed sleeps of 1.2 to 2.6 s, plus a migration) go over 5 s in a full run. Options:
  - (a) Give `start.test.ts` a longer per-test timeout. This changes only the test.
  - (b) Make the migration lock per schema (for example `pg_advisory_lock(727001, hashtext(current_schema()))`). Production has one schema, so its behaviour is the same, but this changes the U2 runner.
- Author to ask the organisers: the shape of `GET /api/matches/:id/leaderboard` (now `{"leaderboard":[...]}`), and whether the admin may predict (now any signed-in user may).
- Author to ask the organisers: should `GET /api/matches` return `{"matches":[...]}` (current) or a bare array? Change `matchesResponse` in `apps/server/src/api/matches.ts` only.
- For U7: plug prediction scoring into the `scoreOverPredictions` hook in `ingestBall` (same transaction, after the over is marked `scored`). Prediction submits must take the same overs row lock (`lockOver`).
- Done in U5: the hub subscribes with `sink.onBall` and only sends, never awaits.
- Done Sat 26 Dec 2026: U0a's README merged with the realtime measurement section, by the author's instruction. U0a's extra `.gitignore` lines are still not merged.
- For U11 and later message types (`commentary`, `match_state`, `chat`, `prediction_result`): send them to `extras` sockets only; the plain URL must stay ball-only.
- Proposed edit to `design-spec.md` §4 (author to make): the line "Penalty runs: no delivery." should read "Penalty runs: not modelled in v1; the simulator never produces them and the engine has no event for them."

## Deploy Checklist

- [ ] Choose a host and a PostgreSQL provider (WebSockets, no sleeping, up until 31 Jan).
- [ ] Build command `npm ci --include=dev && npm run build`; start command `npm start`; health check `/api/health`. Don't upload a `.env` file.
- [ ] Set `DATABASE_URL`, `DATABASE_SSL=true`, and `DB_POOL_MAX` under the provider's connection limit. See the README environment table.
- [ ] Confirm the first start connects with `DATABASE_SSL=true`. If the provider signs with its own CA, the certificate check fails, and that needs a decision (it is untested so far).
- [ ] Run `loadtest` and `reconnect-test` with `--url https://<host>` and add the live results to the README.

- [ ] Set `NODE_ENV=production`, `JWT_SECRET` (at least 32 random characters), `ADMIN_EMAIL` and `ADMIN_PASSWORD` on the host. The server refuses to start without them.
- [ ] **Check the real client IP on the live link** before trusting `TRUST_PROXY`. Don't assume `1` is right for the host. Find how many proxies sit in front of the app, set `TRUST_PROXY` to that number, then confirm from two different networks (for example Wi-Fi and mobile data) that the rate-limit buckets differ. With the wrong number, everyone shares one bucket (too low) or anyone can fake their IP (too high).
- [ ] Confirm `argon2` installs from its prebuilt binary on the host's Linux. If it doesn't, switch to the agreed fallback, `bcryptjs`.

## Known Limitations

- Some saved AI lines repeat the score ("…, score 70/1"). The lines are saved data and were not edited, so the feed can still show a score inside a line, even though rows no longer print it.
- The partnership shows "…" for about half a second after each ball, until the server's totals for that ball arrive with its commentary message. An old value is never shown.
- The scoreboard cannot say which team is batting: the score carries no team.

- Penalty runs are not modelled in v1. The simulator never produces them and the engine has no event for them.
- Overthrows, retired hurt or out, obstructing the field, timed out, handled the ball and hit the ball twice are out of scope.
- The engine does not check that a `newBatter` has not already been dismissed earlier in the innings (it keeps no per-player state). `generateScript` must guarantee it.
- JWTs cannot be revoked before they expire (7 days). Logging out only deletes the browser's copy. A deleted user is refused at once, because every request looks the user up.
- Rate-limit counters are in memory, so they reset on restart and are per instance. That is fine for the single-instance design.
- Resolved Sat 26 Dec 2026 (longer per-test timeouts, see Completed): flaky test timeouts under load (seen Fri 25 Dec 2026). The first full `npm test` after the database reset had 4 server tests hit vitest's 5 s default timeout:
  - `sim/script`: the 200-seed replay test and the bowler rules test;
  - `ingest`: the 300-ball test;
  - `start`: the startup-migrations test.

  An immediate rerun passed 153/153 in 28 s. The code was not changed. Author to decide whether to give these tests a longer per-test timeout.

## Dependencies

| Package | Where | Reason |
|---|---|---|
| `typescript` 5.9 | root dev | Required by the stack (`strict: true` everywhere) |
| `vitest` 5.1 | root dev | Test runner named in `architecture.md`. Version 5 chosen because `npm audit` reported critical advisories (tinypool, `@vitest/mocker`) for vitest 3; 5.1.2 audits clean |
| `zod` 4.6 | `apps/server` | `code-standards.md` requires environment variables to be validated with zod; first used for `SIM_INTERVAL_MS` and `SIM_DEV_CONTROLS` |
| `@types/node` 22 | `apps/server` dev | Types for Node globals (`setTimeout`, `console`) in the server; the shared package stays without Node types |
| `fastify` 5.12 | `apps/server` | The HTTP server from `architecture.md`; version taken from U0a |
| `pg` 8.23 | `apps/server` | PostgreSQL driver from `architecture.md` (plain SQL, no ORM) |
| `@types/pg` 8.23 | `apps/server` dev | Types for `pg` under `strict: true` |
| (no `dotenv`) | | Node 22.14 reads `.env` itself (`--env-file-if-exists`, `process.loadEnvFile`), so the root `engines` is `>=22.14` |
| `ws` 8.23 | `apps/server` | The WebSocket server named in `architecture.md` (U5) |
| `@types/ws` 8.18 | `apps/server` dev | Types for `ws` |
| `pg`, `@types/pg` (same versions) | root dev | The scripts in `scripts/` import `pg` to create and drop their temporary schema; declared at the root, where the scripts are, instead of relying on hoisting |
| `argon2` 0.45 | `apps/server` | Password hashing (argon2id). Installed from prebuilt binaries on Windows with nothing compiled. It hashes on libuv's thread pool, so signups don't block the ball feed. U6 |
| `jose` 6.3 | `apps/server` | JWT signing and verification, HS256 pinned. Pure JS, no native code. U6 |
| `@fastify/rate-limit` 11.3 | `apps/server` | Per-route request limits with `Retry-After`, in memory (single instance). It applies at most one of its limiters to a request, so each route has one. U6 |
| `react`, `react-dom` 19.3 | `apps/web` | The UI library named in `architecture.md` |
| `vite` 8.4, `@vitejs/plugin-react` 6.4 | `apps/web` dev | Build and dev server from `architecture.md`; the dev server proxies `/api` and `/ws` to port 3000 |
| `tailwindcss`, `@tailwindcss/vite` 4.3 | `apps/web` dev | Styling from `ui-context.md`; the token colours are mapped in `index.css` |
| `lucide-react` 1.96 | `apps/web` | Icons named in `ui-context.md`, imported one by one |
| `@types/react`, `@types/react-dom` 19 | `apps/web` dev | Types under `strict: true` |
| `@fastify/static` 11.0 | `apps/server` | Serves the built web app from the server, as `architecture.md` says |
| `@krikbuzz/shared` | `apps/server` | Workspace link to the engine. The root `test`, `typecheck` and `build` scripts build it first, because the server compiles against its `.d.ts` files |

## Architecture Decisions

- U6: the role is read from the database on every authenticated request, not from the token. Reason: a deleted or demoted user loses access at once instead of after 7 days. Cost: one small query per protected request.
- U6: the admin seed never promotes an existing fan. Reason: tokens the fan already holds would become admin tokens.
- U6: the per-email login limit counts failed logins only. Reason: a fan who logs in often must never be locked out; password guessing is.
- U6: `TRUST_PROXY` takes a hop count, never `true`. Reason: with `true`, any client could choose its own rate-limit bucket by sending `X-Forwarded-For`.
- U4: database routes are registered only when `buildApp` is given a pool, and health never queries the database. Reason: the health check must answer even when the database is down.
- U5: the hub reads the database through a `ReplayStore` interface, so the socket-handling tests (stall, pongs, disconnects, replay cap) run against an in-memory store and real sockets, and the protocol tests against Postgres. Reason: socket behaviour can be tested with exact sizes and timing.
- U5: the scripts' WebSocket clients are Node's built-in `WebSocket` and the tests use `ws`, so two different client implementations are exercised. Reason: the organisers' test client is unknown.
- U4: every database test runs in its own random `kb_test_` schema, selected by `search_path` in the connection URL (`options=-c search_path=...`), so pools and `startServer` can use it. Reason: no CREATEDB permission needed, and no test touches other data.

- Single Node service serves API, WebSocket, simulator and the built web app. Reason: one deployment, fewer moving parts to explain.
- Plain `pg` with SQL migrations instead of an ORM. Reason: row locks and `ON CONFLICT` are central and easier to read as SQL.
- Ball message carries the resulting state; clients never add runs. Reason: removes double-counting bugs on replay.
- No outbox, no simulator lease: single instance, replay covers gaps, heartbeat catches silent failures. Reason: four-day solo scope.
- Plain `/ws` URL sends only `ball` messages. Reason: a strict test client must never see an unexpected message type.
- First overs open during the second-to-last over of the previous innings, because the script is known in advance. Reason: every over needs a prediction window without pausing the feed.
- Simulator position is derived from stored balls, not from a separate counter. Reason: removes a crash window.
- Ask is public with a stricter per-IP limit. Reason: an unauthenticated test call must not fail with 401.
- Retention by time (60 minutes, at least 3 cycles). Reason: the link must run unattended for over a month.

## Session Notes

- Fri 25 Dec 2026, carried from U1 into U3 by the author's decision: `generateScript` must enforce the bowler rules (no bowler bowls two overs in a row, none bowls more than 4 overs) with a test there, and must only produce deliveries the engine accepts. Done in U3.
- U3 decisions by the author: free-hit "wicket" outcome becomes a dot ball; `reset` starts the next cycle now; `tick()` while paused plays one ball and stays paused; `SIM_INTERVAL_MS` maximum 2800.
- Today is Tue 22 Dec 2026 when this was written. Submission deadline Sat 26 Dec 11:59 PM IST. Live link must stay up until 31 Jan.
- The repo history is read by the judges: commit small and often, starting with these files.
- Walkthrough prep: keep notes on three real bugs hit and how they were found, plus an honest AI-usage log in `docs/AI_USAGE.md`.
- Rules: solo, new repo, public, README.md and ARCHITECTURE.md required, links lock on submit.

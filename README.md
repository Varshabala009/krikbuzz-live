# Krikbuzz Live

A mobile-first second-screen cricket match centre: live score, ball-by-ball feed, predictions, moderated chat and grounded "Ask the match" answers, built to stay correct on bad networks. The demo match is **simulated**: "Coastal Comets vs Highland Hawks", with fictional players. It loops through a set of seeded matches, so **matches repeat**, and their commentary lines were **AI-written in advance** from the ball data ([details](#commentary-written-in-advance)).

> **Status (Sat 26 Dec 2026):** M1 to M7 are built and tested locally: auth and roles, the sequenced live feed, WebSocket replay then live, predictions with locking and a leaderboard, moderated chat, AI commentary (saved lines, live lines for wickets, fours and sixes, and a template fallback), Ask the match, and the mobile web client. The AI has been run against the real Gemini and Groq APIs locally. **Not yet done:** deploy (no live link yet). See [What is missing](#what-is-missing). [ARCHITECTURE.md](ARCHITECTURE.md) explains how it works.

## What it does

| Feature | Where to see it |
| --- | --- |
| Live score and ball-by-ball feed, updated over a WebSocket | The page header and the **Balls** tab |
| Reconnect with no gaps or duplicates: the client resumes with `since` | Turn off the network, wait, turn it back on: the badge shows Reconnecting, then Catching up, then Live, and the feed fills in order |
| Sign up and log in (fan); admin seeded from the environment | **Sign in** in the header |
| Predict the next over (0-5, 6-10, 11+), locked when the over starts, scored after it. The card shows your last 5 results and your accuracy, from your saved picks | **Predict** tab; **Board** tab for the leaderboard |
| Fan chat: 5 per 10 s, AI moderation (422), presets only if moderation is down (503) | **Chat** tab |
| One AI commentary line per ball, **written in advance** for a set of seeded matches (see below). Wickets, fours and sixes get a line **written live** by Gemini while someone is watching (tagged "Live AI"), within strict limits; the saved line, then a template (tagged "Auto"), are the fallbacks | Under each ball in the feed |
| Ask the match: answers computed from stored balls, with the balls used; refuses predictions. Also answers "Why did the momentum change?", "What changed after the last wicket?" and "Which batter is under pressure?" by comparing stored numbers with a stated rule, never a cause | **Ask** tab |
| Voice Ask: a microphone button fills the box with what it heard and sends it; answers can be read aloud (play, pause, stop), and are read automatically only after a spoken question. Typing always works | **Ask** tab, in a browser with speech recognition (Chrome, Edge, Safari) |
| Short SIX, FOUR and OUT moments beside the score (1.2 s; none on replayed balls or with reduced motion) | The score in the header, while watching live |

## Requirements

- Node.js 22.14 or newer
- npm 10 or newer
- PostgreSQL 15 or newer (developed on 17.5). No extensions are needed.

## Run locally

```sh
cp .env.example .env      # then fill in DATABASE_URL, JWT_SECRET and the admin pair
npm ci
npm run build
npm run start:local       # reads .env, applies migrations, starts the simulator
curl http://localhost:3000/api/health   # {"status":"ok"}
```

Open http://localhost:3000 for the web app: the server serves `apps/web/dist`, built by `npm run build`. The site address opens Home (a welcome with Sign in and Create account, or "Choose a match" once signed in); the live match is at `/match/demo`, and `/status` checks the server, the live feed and the last ball. The old `/home` address is sent to `/`. To work on the UI with hot reload, keep the server running and also run `npm run dev -w @krikbuzz/web`, then open http://localhost:5173. It forwards `/api` and `/ws` to port 3000.

`npm start` reads **only** the process environment and never a `.env` file. That is what the host runs. `npm run start:local` is the same server with `.env` loaded first.

## Scripts

| Command | What it does |
| --- | --- |
| `npm test` | Runs every workspace's tests (Vitest). The database tests need `TEST_DATABASE_URL` and are reported as skipped without it. |
| `npm run typecheck` | Strict TypeScript check of the sources, tests and scripts |
| `npm run build` | Compiles `packages/shared`, then `apps/server`, then `scripts` |
| `npm start` | Starts the built server from environment variables only |
| `npm run start:local` | Starts the built server with `.env` loaded |
| `npm run migrate` | Builds, then applies pending migrations to `DATABASE_URL`. The server also does this at startup. |
| `npm run loadtest` | 50-client WebSocket load test (see below) |
| `npm run reconnect-test` | Reconnect and hard-kill recovery test (see below) |

## API

All errors use `{"error": {"code", "message"}}`. `over` and `ballInOver` are zero-based.

| Method and path | Auth | Returns |
| --- | --- | --- |
| `GET /api/health` | public | `{"status":"ok"}` |
| `POST /api/auth/signup`, `POST /api/auth/login` | public | `{token, user}` (password never returned) |
| `GET /api/matches`, `GET /api/matches/:id` | public | the matches; one match's snapshot |
| `GET /api/matches/:id/balls?since=<seq>` | public | `{balls}` with `seq > since`, in order, each with its commentary line once written |
| `GET /ws?matchId=<id>&since=<seq>` | public | replay of missed balls, then live `ball` messages; add `&extras=1` for `hello`, `gap`, `hb`, `commentary`, `chat` |
| `POST /api/matches/:id/predictions` `{innings, over, bucket}` | fan token | 201; 409 if closed or duplicate |
| `GET /api/matches/:id/predictions/open`, `GET /api/matches/:id/leaderboard` | public | the open overs; the top 50 |
| `GET /api/matches/:id/predictions` | token | your picks and total points |
| `POST /api/matches/:id/chat` `{text}` | fan token | 201; 422 blocked; 429 over 5 per 10 s; 503 moderation unavailable |
| `GET /api/matches/:id/chat` | public | the last 50 messages |
| `POST /api/matches/:id/ask` `{question}` | public (token optional) | `{answer, kind, scope, computation, evidence}`; 10 a minute per IP |
| `POST /api/matches/:id/simulate` `{action}` | admin token | `tick` always; `pause`, `resume`, `reset` only with `SIM_DEV_CONTROLS=true` |

## Environment variables

Set these on the host. The values below are examples, not real secrets. The server checks them all at startup and refuses to start on a bad value. Its error message names the variable but never prints the value.

| Variable | Required | Example | Meaning |
| --- | --- | --- | --- |
| `NODE_ENV` | yes, on the host | `production` | With `production`, the server refuses to start without `ADMIN_EMAIL` and `ADMIN_PASSWORD`. |
| `DATABASE_URL` | yes | `postgres://krikbuzz:PASSWORD@db.example.com:5432/krikbuzz` | PostgreSQL connection URL. Encode `@` in the password as `%40`. Any `sslmode` or `ssl` parameter in it is ignored; `DATABASE_SSL` decides. |
| `DATABASE_SSL` | yes, for a hosted database | `true` | `true`: TLS, with the server certificate checked. `false` (default): no TLS, for a local database. |
| `DATABASE_CA_CERT` | only if the provider uses its own CA | `-----BEGIN CERTIFICATE-----\nMIID…\n-----END CERTIFICATE-----` | PEM text of the CA that signed the database's certificate, from the provider's dashboard. Real newlines or literal `\n` both work, so it fits a single-line field. Used only with `DATABASE_SSL=true`, and it is added to the trusted CAs: the certificate is still always checked. Several certificates in one value are fine. |
| `DB_POOL_MAX` | no | `5` | Database connections the server keeps open, 1 to 100 (default 5). Keep it under the free tier's connection limit. |
| `JWT_SECRET` | yes | *(64 random hex characters)* | Signs login tokens. At least 32 characters. Generate it with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `ADMIN_EMAIL` | yes, in production | `admin@example.com` | The admin account, seeded at every start. Set it together with `ADMIN_PASSWORD`. |
| `ADMIN_PASSWORD` | yes, in production | *(at least 12 characters)* | The admin password. A changed value is applied on the next start. |
| `ADMIN_NAME` | no | `Admin` | The admin's display name (default `Admin`). |
| `PORT` | no | `10000` | Port to listen on (default 3000). Most hosts set this themselves: don't override theirs. |
| `HOST` | no | `0.0.0.0` | Interface to listen on (default `0.0.0.0`, which the host's proxy needs). |
| `TRUST_PROXY` | yes, on the host | `1` | `false` (default) or the number of proxies in front of the server. It decides the client IP for rate limits. Check it on the live link (deploy step 6). |
| `SIM_ENABLED` | no | `true` | Run the demo simulator inside the server (default `true`). |
| `SIM_INTERVAL_MS` | no | `2500` | Gap between simulated balls, 500 to 2800 ms (default 2500). |
| `SIM_DEV_CONTROLS` | no | `false` | `true` allows pause, resume and reset through `POST /simulate`. Keep `false` (default) in production; `tick` always works. |
| `MIGRATE_ON_START` | no | `true` | Apply pending migrations at startup (default `true`). The server refuses to start if a migration fails. |
| `GEMINI_API_KEY` | no | *(from Google AI Studio)* | Turns on AI commentary and AI question classification. Without it (and without `GROQ_API_KEY`), commentary uses template lines and Ask answers what code can match. |
| `GEMINI_MODEL` | no | `gemini-3.5-flash-lite` | Gemini model ID (default `gemini-3.5-flash-lite`). Check it against the provider's list-models endpoint; retired IDs answer 404. |
| `GROQ_API_KEY` | no | *(from the Groq console)* | Backup provider, tried after Gemini, or alone. |
| `GROQ_MODEL` | no | `openai/gpt-oss-20b` | Groq model ID (default `openai/gpt-oss-20b`). For reasoning models (gpt-oss, qwen3) the server sends low reasoning effort and 512 extra output tokens. |
| `AI_COMMENTARY_PER_MINUTE` | no | `5` | Live commentary calls to Gemini per minute (default 5), retries and failures included. Counted in the database. |
| `AI_COMMENTARY_PER_HOUR` | no | `40` | Live commentary calls per hour (default 40). |
| `AI_COMMENTARY_PER_DAY` | no | `200` | Live commentary calls per day (default 200). The day resets at midnight Pacific, like Google's quota. |
| `AI_ASK_PER_HOUR` | no | `60` | Ask classification calls per hour (default 60). Beyond it, code-only matching. |
| `AI_MODERATION_PER_HOUR` | no | `300` | Chat moderation calls per hour (default 300). |
| `AI_CALLS_PER_MINUTE` | no | `10` | Chat-check and Ask calls per minute (default 10, counted in memory). With commentary's 5, that is Gemini's free 15 a minute. |

Used only locally, never on the host: `TEST_DATABASE_URL`, the database for `npm test` and `--spawn`. Each run creates and drops its own schema there.

## Deploy

The host is not chosen yet. It must support WebSockets, must not sleep when idle, and must stay up until 31 January. Any Node host that builds from the repository works the same way:

1. **Database.** Create a PostgreSQL database with the provider. Copy its connection URL into `DATABASE_URL`. Set `DATABASE_SSL=true`.
2. **Service.** Create a Node web service from the repository root, on Node 22.14 or newer.
   - Build command: `npm ci --include=dev && npm run build`. TypeScript is a dev dependency. Some hosts set `NODE_ENV=production` during the build, and plain `npm ci` would then skip TypeScript.
   - Start command: `npm start`
   - Health check path: `/api/health`
3. **Environment.** Set the variables in the table above. You need at least `NODE_ENV`, `DATABASE_URL`, `DATABASE_SSL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `TRUST_PROXY`. Don't upload a `.env` file.
4. **First start.** The server applies the migrations under an advisory lock, seeds the admin account and the demo match, and starts the simulator. Nothing needs to be run by hand.
5. **Check the link.**
   - `curl https://<host>/api/health` should return `{"status":"ok"}`.
   - `curl https://<host>/api/matches` should list `demo`, with `latestSeq` rising every few seconds.
6. **Check `TRUST_PROXY`.** Find out how many proxies the host puts in front of the app, and set `TRUST_PROXY` to that number. Then confirm from two networks (for example Wi-Fi and mobile data) that the rate-limit buckets differ. With too low a number everyone shares one bucket; with too high a number anyone can fake their IP.
7. **Measure.** Run the load test and the reconnect test against the live link, from your own machine:

   ```sh
   npm run loadtest -- --url https://<host>
   npm run reconnect-test -- --mode reconnect --url https://<host>
   ```

   Then add the live-link results to the table below.

Known risks on a new host:
- `argon2` installs from a prebuilt binary. If it fails on the host's Linux, switch to the agreed fallback, `bcryptjs`.
- `DATABASE_SSL=true` checks the certificate against the public certificate authorities. It has not been tried against a hosted database yet. If the provider signs with its own CA and the first start fails with a certificate error such as "self-signed certificate in certificate chain", set `DATABASE_CA_CERT` to the provider's CA certificate.

## Realtime measurements

Two scripts check the WebSocket feed. Both build the project first.

```
npm run loadtest -- --spawn                       # 50 clients, 60 s, a ball every 2.5 s
npm run loadtest -- --url https://<host>          # against a running server, such as the live link
npm run reconnect-test -- --mode reconnect --spawn
npm run reconnect-test -- --mode kill             # hard-kills and restarts its own server
```

`--url` takes `http://`, `https://`, `ws://` or `wss://`. The scripts call the REST API over `http(s)` and open the WebSocket over `ws(s)` on the same host. Any path on the end, such as `/ws`, is ignored.

`--spawn` starts the built server as a child process on a temporary schema in `TEST_DATABASE_URL`, then drops that schema afterwards.

### How to read the load test

- **Latency** is the time a client received a ball minus the ball's `committedAt`.
  - `committedAt` is `balls.created_at`. That is the time the ball's transaction started, a few milliseconds before the commit, so the measured latency is slightly high, never low.
  - `committedAt` comes from the database server's clock, and the receive time from the client machine's clock. Against a remote server the two clocks differ, so the latency figure can be off in either direction.
- **Spread** is the time between the first and the last client receiving the same ball, measured on the client machine alone. It does not depend on any clock difference. **Against a remote server, the spread is the number to trust.**

The test fails (exit code 1) if any client misses a ball, receives one twice or out of order, or if p95 latency is over 1000 ms.

### Results (local, Fri 25 Dec 2026; server, database and clients on one Windows laptop)

| Run | Balls | Deliveries | Missing / duplicate / out of order | Latency p50 / p95 / p99 / max | Spread p50 / p95 / max |
|---|---|---|---|---|---|
| 50 clients, 60 s, a ball every 2.5 s | 23 | 1,150 | 0 / 0 / 0 | 22 / 36 / 47 / 48 ms | 5 / 8 / 10 ms |
| 50 clients, 60 s, a ball every 200 ms (stress) | 290 | 14,450 | 0 / 0 / 0 | 21 / 30 / 37 / 58 ms | 2 / 3 / 13 ms |

The live-link run will be added once the app is deployed.

## Commentary written in advance

The demo match is simulated from a seed, so its balls are known before they are played. To give every ball an AI line within free-tier quotas, the lines are **written by AI in advance**:
- `npm run commentary:precompute -- --matches 12 --max-calls 110` builds each fixed-seed match with `generateScript` and asks Gemini for one line per ball, about 25 balls per call.
- Each call sends only the ball data and the score up to that ball, and tells the model never to mention later balls.
- Every line passes the same name and number checks as live lines. Failures are retried once in a smaller batch.
- The script is paced for the free tier, saves after every call, resumes where it stopped, and stops cleanly on a daily-quota 429 or after `--max-calls`, so quota is left for chat and Ask.
- The lines are saved in `apps/server/data/commentary-lines.json`, with each ball's seed, index, a hash of its data, and the model.

At runtime:
- **New loops only play fully covered matches,** in shuffled order, with no repeat until all have been played. **The demo matches therefore repeat.**
- After each ball is committed and sent, its saved line is sent if the ball's hash matches, otherwise the template.
- If the file is missing or no match is fully covered: random seeds, and template lines except for live wicket, four and six lines.
- A loop in progress whose seed is not covered (chosen before the lines existed) is ended at its next ball, like a reset, and a covered match starts. seq goes on.

## Live AI commentary for wickets, fours and sixes

On top of the saved lines, the server asks Gemini for a fresh line for each wicket, four or six:
- **Only after the ball is committed and sent, and only while at least one viewer is connected.** The ball path never waits: a test stalls the model for 30 s and every ball is still stored and sent on time.
- **The request holds only that ball's data and the score after it.** The answer must be the fixed JSON `{"line": "..."}`. The line must use only that ball's player names and numbers. Lines are rejected if they mention a shot, its direction, fielders, the crowd, the pitch, the type of delivery or the weather, since none of that is in the data.
- **4 s for the model to answer**, counted after the database counting is done. The request asks for Gemini's lowest thinking level ("minimal") and at most 120 output tokens. With no valid answer in time, the ball gets its saved line, or the template if it has none. Each ball gets one final line: the database keeps only the first, and a late answer is dropped.
- **Limits, for Gemini's free 15 a minute and 500 a day across all features:** live commentary may make at most 5 calls a minute, 40 an hour and 200 a day, retries and failures included. The counts live in the `ai_calls` table, so a restart does not reset them. The day starts at midnight Pacific, when Google's quota resets. The rest is kept for chat checks and Ask.
- **Pause:** after a 429, or 3 failures in a row, live commentary pauses for 60 s and balls use their saved lines. After the pause, one call decides: if it works, live lines resume; if not, it pauses again.
- **Groq is never used for commentary.** It is the backup for chat checks and Ask only.
- **Logged:** each call records its feature, provider, model, time taken, result and fallback, and each skipped ball the reason (no viewers, paused, a cap). Keys, passwords, prompts and chat text are never logged.
- Only lines written live get the small **"Live AI"** tag. Saved AI lines have no tag, and template lines are tagged "Auto".

**Measured locally (5 minutes, one viewer, local database, Sat 26 Dec 2026), with the 4 s limit:** 119 balls, each with exactly one line: **13 live, 106 saved, 0 template.** Of 18 wickets, fours and sixes, 13 got a live line. 15 Gemini calls: 13 answered (930 to 3,450 ms, average 1,555 ms) and 2 timed out at 4 s. 3 events were over the 5-a-minute cap. The feed was never delayed. An earlier run with a 2 s limit that included the counting got only 2 live lines from 8 calls. Details are in `docs/AI_USAGE.md`.

**Security note: predictions can be cheated.** The match is simulated from seeds in a public repo, so someone who reads the code could predict balls. With a real data feed the outcomes wouldn't be known in advance, and the server would still lock picks when the over starts.

The saved seeds, the lines and the simulator code let anyone work out the upcoming balls of a match, and so pick the right bucket for every over and top the leaderboard. This is acceptable only because the match is simulated and nothing of value depends on it. It would not be acceptable for a real match, or for predictions with real prizes.

## What is missing

Stated plainly, so nobody has to find it out:

- **No live link yet.** Deploy steps are above. The live-link load test and the `TRUST_PROXY` check are still to do.
- **AI checked with real calls, not under load.** One real call per provider for commentary, moderation and Ask classification returned HTTP 200 and passed the checks (Sat 26 Dec 2026). Free-tier quotas are the providers' own and can change: check their dashboards after deploying. Without a key, commentary is all template lines, Ask answers only what code can match, and **chat sends only preset phrases and emoji**, by design.
- **Not built:**
  - Redis fan-out across two instances (G1);
  - the innings summary (G2);
  - the catch-up card;
  - the PWA offline scorecard;
  - push notifications;
  - voice Ask;
  - `prediction_result` socket messages (the panels reload over REST when an over ends).
- **Checked only by automated tests:** a real phone, a screen reader, and Lighthouse were not run by hand.

## Layout

```
apps/server       Fastify server: REST API, WebSocket hub, simulator, auth, AI (src/ai); serves apps/web/dist
apps/web          React web client: score, feed, reconnect (src/lib/feedClient.ts), predict, chat, ask, sign-in
packages/shared   scoring engine and shared types
scripts/          load test and reconnect test
context/          the spec files this project is built against
docs/             scoring rules, AI_USAGE.md
```

Over numbering: `over` and `ballInOver` are zero-based everywhere, the API included.

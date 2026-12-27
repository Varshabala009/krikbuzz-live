# Krikbuzz Live

A live cricket match centre for your phone: the score, every ball, predictions, chat and AI, kept correct on bad networks.

**Live site: https://krikbuzz-live-flat.onrender.com**

- **Problem:** fans follow a match on patchy mobile data. The score must reach everyone within a second, and a fan who drops out must not miss a ball.
- **What it does:** a live score and ball-by-ball feed, over-by-over predictions with a leaderboard, moderated fan chat, AI commentary, and answers to questions about the match.
- **Why it is reliable:** every ball is stored with a sequence number before it is sent. A reconnecting fan gets every missed ball, in order, before live ones. The AI never supplies a number: code computes every stat.

## Try it in 2 minutes

1. Open the [live site](https://krikbuzz-live-flat.onrender.com). Home shows the live match.
2. Press **Watch as guest**. The score and the feed update every few seconds.
3. Open **Ask** and try "Who is the top scorer?" The answer lists the balls it came from.
4. Back on Home, press **Create account**. You can then use **Predict** to pick the next over's runs, and **Chat**.
5. Turn your network off, wait, and turn it back on. The badge goes Reconnecting, then Catching up, then Live, and the feed fills in with no gaps.
6. Open **Status** in the top bar to see the server, the live feed and the last ball checked.

**The match is simulated.** "Coastal Comets vs Highland Hawks" has fictional players. The server plays a set of seeded matches in a loop, so matches repeat. Most commentary lines were written by AI in advance from the ball data.

### Test logins

No shared login is needed. Watch as a guest, or create a free fan account on the Home page in a few seconds. The admin login is not published.

## Features

### Live match
- **Live score:** runs, wickets, overs and run rate, updated by WebSocket, correct to the ball.
- **Ball-by-ball feed:** every ball in order, each with its commentary line.
- **Reconnect with no missed balls:** the client resumes from its last ball number and fills gaps.
- **Clear connection status:** a badge shows Live, Reconnecting, Catching up, Stale or Offline.

### Fans
- **Predictions:** pick the next over's runs; locked when the over starts, scored after it.
- **Leaderboard:** the top 50 fans by points, reloaded when an over ends.
- **Moderated chat:** 5 messages per 10 seconds; abuse is blocked before anyone sees it.
- **Floating reactions:** tap a heart or emoji; everyone watching sees them float up.

### AI
- **Commentary:** one line per ball: saved AI lines, live AI for wickets, fours and sixes.
- **Hype lines:** short lines like "Back-to-back boundaries!" Written by code from the balls, not AI.
- **Ask by text and voice:** answers computed by code from stored balls, showing the balls used.
- **Commentary voice:** the browser speaks live balls like a TV commentator. Code writes the lines, not AI.

### App
- **Home:** a welcome with sign-in, then cards for every match.
- **Status page:** live checks of the server, the live feed and the newest ball.
- **Light and dark themes:** Light, Dark or System, chosen from the top bar.
- **Phone and desktop:** tabs on a phone; score, feed and panels side by side on desktop.

## Tech stack

| Part | Choice | Why |
| --- | --- | --- |
| Language | TypeScript (strict), Node.js 22 | One language and one set of types for server, client and scoring engine. |
| Server | Fastify 5 | Fast, with schema-friendly routes and a good rate-limit plugin. |
| Realtime | `ws` (native WebSockets) | Small and fast; the server turns each ball into text once for all fans. |
| Database | PostgreSQL (`pg`) | Transactions and row locks keep `seq` and prediction locking correct. |
| Validation | Zod | Checks every request body and environment variable. |
| Auth | argon2id, JWT (`jose`) | Strong password hashing; stateless tokens. |
| Web client | React 19, Vite 8 | Quick builds and a small app served by the same server. |
| Styling | Tailwind CSS 4 | Design tokens for both themes in one place. |
| Icons | lucide-react | Clean icons, imported one by one. |
| AI | Gemini, with Groq as backup | Free tiers. Keys stay on the server. |
| Voice | Browser Web Speech API | No package and no extra cost. |
| Tests | Vitest | Fast, and works the same in every workspace. |

## How it works

![Krikbuzz Live system architecture](docs/krikbuzz-architecture.png)

1. One Node process runs the REST API, the WebSocket hub, the match simulator and the AI workers, and serves the React app.
2. The simulator plays one ball per tick. Each ball is stored in PostgreSQL with the next `seq` before it is sent.
3. After the commit, the hub sends the ball to every fan of the match. Commentary is added afterwards and never holds up the ball.
4. A reconnecting client sends `since=<last seq>` and gets every missed ball from the database, in order, then live balls.
5. Ask finds the question type (code first, the model only if needed), and code computes the answer from stored balls.

Details, invariants and what breaks first at scale: [ARCHITECTURE.md](ARCHITECTURE.md).

## Setup

**Requirements:** Node.js 22.14 or newer, npm 10 or newer, PostgreSQL 15 or newer (no extensions).

```sh
cp .env.example .env      # then fill in DATABASE_URL, JWT_SECRET and the admin pair
npm ci
npm run build
npm run start:local       # reads .env, applies migrations, starts the simulator
curl http://localhost:3000/api/health   # {"status":"ok"}
```

Open http://localhost:3000. Home is at `/`, the live match at `/match/demo` and the status page at `/status`. The old `/home` address redirects to `/`. For hot reload, keep the server running and also run `npm run dev -w @krikbuzz/web`, then open http://localhost:5173.

`npm start` reads only the process environment, never `.env`. That is what the host runs.

| Command | What it does |
| --- | --- |
| `npm test` | All workspace tests (Vitest). Database tests need `TEST_DATABASE_URL`, and are skipped without it. |
| `npm run typecheck` | Strict TypeScript check |
| `npm run build` | Builds shared, server, scripts and the web app |
| `npm start` | Starts the built server from environment variables only |
| `npm run start:local` | The same, with `.env` loaded |
| `npm run migrate` | Applies pending migrations (the server also does this at startup) |
| `npm run loadtest` | 50-client WebSocket load test |
| `npm run reconnect-test` | Reconnect and hard-kill recovery test |

## Hosting

| Part | Service | Limits |
| --- | --- | --- |
| App | Render, free web service | A free service sleeps after about 15 minutes without traffic, and the first visit then waits while it wakes. One instance; a restart or deploy drops open WebSockets (clients reconnect and catch up). |
| Database | Supabase PostgreSQL, free tier | 500 MB of storage and a limited number of connections (`DB_POOL_MAX` 5). Free projects can be paused when inactive. |
| Uptime | UptimeRobot, every 5 minutes | Checks `/api/health` every 5 minutes so the free service does not sleep. A short outage can still happen between checks. |

On Render: build command `npm ci --include=dev && npm run build`, start command `npm start`, health check path `/api/health`. Set the variables from `.env.example` in the dashboard; never upload `.env`. The first start applies migrations, seeds the admin and the demo match, and starts the simulator.

## Test results

**All results below are local:** the server, the database and the clients ran on one Windows laptop.

- **Unit and integration tests (Sun 27 Dec 2026):** 780 passed, 0 skipped, database tests included. Typecheck and build passed.
- **Load test (Fri 25 Dec 2026):**

| Run | Balls | Deliveries | Missing / duplicate / out of order | Latency p50 / p95 / p99 / max | Spread p50 / p95 / max |
|---|---|---|---|---|---|
| 50 clients, 60 s, a ball every 2.5 s | 23 | 1,150 | 0 / 0 / 0 | 22 / 36 / 47 / 48 ms | 5 / 8 / 10 ms |
| 50 clients, 60 s, a ball every 200 ms (stress) | 290 | 14,450 | 0 / 0 / 0 | 21 / 30 / 37 / 58 ms | 2 / 3 / 13 ms |

- **Reconnect test (Fri 25 Dec 2026):** `--mode reconnect` passed; `--mode kill` (server hard-killed mid-stream and restarted) passed, with every ball received once, in order.
- **AI commentary (Sat 26 Dec 2026, 5 minutes, one viewer):** 119 balls, each with exactly one line: 13 live AI, 106 saved, 0 template. The feed was never delayed.

Latency is receive time minus the ball's commit time, using two clocks. Spread is the gap between the first and last client receiving the same ball, on one clock. The test fails if any client misses a ball or p95 is over 1000 ms.

**The load test has not been run on the live link.** To run it: `npm run loadtest -- --url https://krikbuzz-live-flat.onrender.com`.

## Current Scope & Limitations

- **Simulated matches:** Matches use seeded data and repeat. Predictions are for demonstration only and are not intended for real-world betting or competition.
- **Scalability:** The current deployment uses a single server process. Multi-instance scaling with Redis is not implemented.
- **AI fallbacks:** AI commentary and Ask have fallback modes when provider quotas are reached.
- **Browser support:** Voice input requires browser speech-recognition support. Text input is always available.
- **Future enhancements:** Push notifications, offline scorecards, and innings summaries are not yet implemented.

## Layout

```
apps/server       Fastify server: REST API, WebSocket hub, simulator, auth, AI (src/ai); serves apps/web/dist
apps/web          React web client: Home, match, status, reconnect (src/lib/feedClient.ts)
packages/shared   scoring engine and shared types
scripts/          load test and reconnect test
context/          the spec files this project is built against
docs/             scoring rules, AI_USAGE.md
```

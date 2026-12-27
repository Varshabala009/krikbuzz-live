# Architecture

Krikbuzz Live is one Node process (Fastify) with one PostgreSQL database. The same process runs the REST API, the WebSocket hub, the match simulator and the AI workers, and it serves the built React app. This document covers how the parts fit, the rules that keep the feed correct, and what is not built.

## The parts

![Krikbuzz Live system architecture](docs/krikbuzz-architecture.png)

| Folder | What lives there |
| --- | --- |
| `packages/shared` | The pure scoring engine (`nextState`), batter and bowler figures, prediction buckets, chat presets, API types. Server and web both use it. |
| `apps/server/src/sim` | `generateScript(seed)`, which is a pure function from a seed to a whole valid match, and the `Simulator`, which plays one entry per tick. |
| `apps/server/src/services` | `DbSink`/`ingest` (the ball transaction), predictions, matches. |
| `apps/server/src/ws` | The hub: rooms, replay-then-live, heartbeat, slow-client handling. |
| `apps/server/src/ai` | The AI adapter, commentary, moderation and Ask. |
| `apps/server/src/db` | Migrations (forward-only, checksummed, advisory-locked), the pool, and SQL queries. |
| `apps/web/src` | The React client. `lib/feedClient.ts` holds the whole reconnect protocol, with no React in it. |

## Data model

```mermaid
erDiagram
  users ||--o{ predictions : makes
  users ||--o{ user_points : earns
  users ||--o{ chat : writes
  matches ||--o{ balls : has
  matches ||--o{ overs : has
  matches ||--o{ chat : has
  matches ||--o{ user_points : has
  matches ||--o| sim_state : "resumes from"
  overs ||--o{ predictions : locks
  predictions ||--o| prediction_scores : "scored once"
  balls ||--o| commentary : "one line"
  balls {
    text match_id PK
    int seq PK
    jsonb delivery
    jsonb state
  }
  overs {
    text match_id PK
    int cycle PK
    int innings PK
    int over PK
    text status
  }
  predictions {
    int id PK
    int user_id FK
    text bucket
  }
  commentary {
    text match_id PK
    int seq PK
    text text
    text source
  }
```

| Table | What it is for |
| --- | --- |
| `users` | Fan and admin accounts: email, name, argon2 password hash and role. |
| `matches` | Each match: id (`demo`), title, whether it is simulated, and its overs. |
| `balls` | Every delivery, keyed by match and `seq`, with the delivery and the match state after it. |
| `overs` | One row per over per cycle: its status (`open`, `locked`, `scored`, `void`), runs and legal balls. The lock for predictions. |
| `predictions` | A fan's bucket for one over; one per fan per over. |
| `prediction_scores` | The points (0, 3 or 10) for a prediction, written once when its over is scored. |
| `user_points` | Each fan's total points per match, for the leaderboard. Never deleted by retention. |
| `chat` | Chat messages that passed moderation. |
| `commentary` | One line per ball: its text, its source (`ai` or `template`) and whether it was written live. |
| `sim_state` | Where the simulator resumes after a restart: the cycle, its seed and the next seed. |
| `ai_usage` | AI counter: model calls per hour per kind (commentary, moderation, Ask), for the hourly caps. |
| `ai_calls` | AI counter: one row per model call, with feature, provider, model, time taken, result and fallback. Live commentary's minute, hour and day caps are counted here, so a restart does not reset them. |

## Invariants

1. **Committed before broadcast.** A ball reaches a socket only after its transaction commits. A fan never sees a ball that a restart could lose.
2. **`seq` is strictly increasing per match**, assigned in the ingest transaction, and never reused, not even by an admin reset. A reset starts a new *cycle* and does not rewind `seq`.
3. **The engine is pure.** The server stores the state after every ball. Clients never add runs: they display `ball.score` as sent.
4. **One serialisation per ball.** The hub turns a ball into text once and sends the same string to every socket. A test checks this.
5. **The `overs` row is the single lock for predictions.** The first ball of an over and a late pick both lock that row, so exactly one of them wins.
6. **The plain `/ws` sends only `ball` messages**, the contract's shape. `&extras=1`, used by our own app, adds `hello`, `gap`, `hb`, `commentary` and `chat`.

## How a reconnecting fan gets every missed ball

**On the server** (`ws/hub.ts`, `handleConnection`):

1. **Subscribe first.** The socket joins the room in state `replaying`. Any ball committed from now on is *buffered* for it, not sent.
2. **Read one snapshot.** In a `REPEATABLE READ` transaction the hub reads H, the highest stored `seq`, and every ball with `since < seq <= H`. Each ball comes with its commentary line if one has been written.
3. **Replay in order.** Each ball is sent and the hub waits for the write before sending the next. With `extras=1`, a `hello {latestSeq, oldestSeq, cycle}` goes first. If `since` is older than the oldest stored ball, a `gap` message says so.
4. **Drain the buffer.** Buffered balls with `seq > H` are sent, skipping anything already sent, and then the socket goes `live`.

Every ball is either at or below H, and so in the snapshot, or above H, and so in the buffer. The `lastSent` check stops a ball being sent twice or out of order.

**Slow clients:** a socket whose send buffer passes 1 MiB is terminated; the client reconnects with its `since` and catches up from the database. A replay buffer of more than 1000 balls also drops the socket. Two missed pings (15 s apart) terminate a dead socket.

**On the client** (`apps/web/src/lib/feedClient.ts`):
- It keeps `lastSeq`, the last ball it applied, and reconnects with `since=lastSeq`. The backoff is 1, 2, 4… up to 15 s, with jitter.
- A ball whose `seq` is not `lastSeq + 1` stops live application ("Catching up"). The client then calls `GET /balls?since=lastSeq`, applies the result in order, drops the buffered duplicates and resumes.
- A `hello` with `latestSeq < lastSeq` means the database was wiped. The client clears the feed and reloads the snapshot.
- No message for 10 s marks the score "Stale". The last real score stays on screen, marked; it is never blanked or guessed.

**Tested by:**
- `test/ws/*`, which covers a ball committed at every replay stage, slow clients and gap messages;
- `npm run reconnect-test -- --mode reconnect` and `--mode kill`, which hard-kills the server mid-stream. Every client must end with every `seq` exactly once, in order;
- the 50-client load test (README).

## The simulator

- `generateScript(seed)` builds a whole T20 match from a seeded PRNG. Every entry is checked by replaying it through the same engine, and 200 seeds are tested. The bowling follows the real rules: at most 4 overs per bowler, never two overs in a row. The players are fictional.
- One script entry is one stored ball. The cycle's seed is saved in `sim_state`, so after a restart the simulator rebuilds the same script and continues with the next entry: no repeat, no skip (tested).
- At the end of a match a new cycle starts with a new seed. `POST /simulate` (admin) can `tick`; `pause`, `resume` and `reset` work only with `SIM_DEV_CONTROLS=true`.
- Plays go through a promise queue, so a timer tick and a manual tick can never play the same entry twice.

## Predictions

`POST /predictions {innings, over, bucket}`:
1. The server works out which overs are open from the latest ball. The open over is the next one; first-over picks open from the second-to-last over of the previous innings.
2. It creates the `overs` row if needed (conflict-safe), then takes `SELECT … FOR UPDATE` on it.
3. It checks the row is still `open`, then inserts the pick. A duplicate is caught by a unique key.

The ingest transaction takes the same row lock to set `locked` when the over's first ball is stored. Whichever transaction gets the lock first decides the outcome: the pick is either stored before the lock, or refused with 409. The test sends 12 concurrent picks against the first ball: every 201 is stored and no 409 is.

Scoring happens in the ingest transaction of the over's 6th legal ball: 10 points for the right bucket, 3 for a neighbouring one. `prediction_scores` has a primary key and `ON CONFLICT DO NOTHING`, so an over can never pay twice. An innings or match that ends mid-over voids the open picks.

## AI, and how it is kept from inventing stats

There is one adapter (`ai/adapter.ts`) for every model call. Each provider is tried once, with its own timeout, inside a total budget: Gemini, then Groq. Each kind of call (commentary, Ask, moderation) has an hourly cap, counted atomically in `ai_usage` with `INSERT … ON CONFLICT DO UPDATE … RETURNING`. Any failure returns null, and every caller has a deterministic fallback. Keys live only in the server's environment and travel in request headers, so they never appear in a URL or a log. **With no key set, every feature still works on its fallback.**

**Quota.**
- Chat checks and Ask share an in-memory per-minute budget (`AI_CALLS_PER_MINUTE`, default 10) and hourly caps in `ai_usage`. Gemini first, Groq as the backup.
- Live commentary has its own limits, counted in the database (`ai_calls`, migration 0007): 5 calls a minute, 40 an hour and 200 a Pacific day, retries and failures included. With the 10 above, that is Gemini's free 15 a minute. 200 of its 500 a day go to commentary; the rest is for chat checks and Ask. Because the counts are rows, a restart does not reset them. A call is recorded before it is made, so a crash mid-call still counts.
- A chat-check or Ask provider that answers 429 is skipped for its `Retry-After`, or else for 30 s, doubling up to 10 minutes. The backup provider is used meanwhile.
- For reasoning models (gpt-oss), the server asks for low effort and leaves 512 extra output tokens. Otherwise the reasoning uses up the limit and the answer comes back empty.
- Every call is logged with its feature, provider, model, time taken, result and fallback, and also stored in `ai_calls`. Keys, prompts, replies and chat text are never logged or stored.

**Commentary**
- The ball is stored and sent first. The worker only sees it afterwards, from a queue, so the feed cannot wait on a model. The test stalls the model for 30 s: balls stay on time, and the event's line falls back after the 4 s budget. Another test plays two newer balls while a slow live line is being written: none waits, and the line lands on its own ball.
- **Ordinary balls** get their saved line (see below) or the template. They make no model call.
- **Wickets, fours and sixes** (`ai/liveCommentary.ts`) get a live Gemini call, but only while a viewer is connected, the worker is not behind (at most 3 waiting), live commentary is not paused, and the database counts are under the caps.
  - The model receives only that ball's fields and the score after it, as JSON kept apart from the instructions, and must answer `{"line": "..."}`.
  - The line must pass `acceptAiLine`: the JSON shape; no markup; every number appears in the input; every player name belongs to that ball; no wicket or boundary claimed that did not happen. It must also pass a deny-list for things the data does not hold: shot names and directions, fielders and fielding positions, the crowd, the pitch, the type of delivery and the weather.
  - The database counting runs first; then the model gets the full 4 s. The request asks for `thinkingLevel: "minimal"` (Gemini 3.x can't turn thinking off, and thinking tokens count against the limit) and at most 120 output tokens. Otherwise the ball gets its saved line, then the template.
  - Lines are written one ball at a time, so a slow live call can hold up the next balls' lines (never the balls) by up to 4 s. With 3 or more balls waiting, an event skips the live call.
  - After a 429, or 3 failures in a row, live calls pause for 60 s. After the pause, the next event is a single probe: success resumes, failure pauses again. Only this pause state is in memory.
  - Groq is never used for commentary.
- `commentary(match_id, seq)` is a primary key, so there is one final line per ball and a late answer is discarded. A live line is stored with `written_live = true`, and the page shows a "Live AI" tag only on those. Template lines are tagged "Auto". On startup, balls without a line get their saved line or the template, with no model call.

**Commentary written in advance**
- For a fixed set of seeds, `src/precompute-commentary.ts` builds each match with `generateScript` and asks Gemini for one line per ball, in batches of about 25. Each call carries only those balls' own fields and the score after each, and tells the model never to mention later balls.
- Every line passes `acceptAiLine`, and the lines are stored in `apps/server/data/commentary-lines.json` by seed and ball index, with a hash of exactly the fields the model saw.
- New cycles draw seeds from a shuffled deck of fully covered seeds (`SeedDeck`), so the matches repeat. A loop in progress whose seed is not covered is ended at its next ball.
- The sink passes each listener the played entry (seed and index, server-side only). After the commit and the broadcast, the worker uses the saved line if the live ball's hash matches and the line still passes the checks. Backfill after a restart uses the saved lines for the current cycle, whose seed is in `sim_state`.
- The repo is public, so the file and the seeds let anyone work out upcoming balls. That is acceptable only because the match is simulated.

**Ask the match**
1. Code matches the question to one of the fixed intents: score, batter, top scorer, bowler, best bowler, over, range of overs, last over, wickets, run rate. Predictions and questions about other matches are refused before anything else. A missing or ambiguous name gets one clarifying question.
2. Only if code cannot match does the model *classify*: it picks one intent and one player from a list it is given. Its choice is schema-checked, and an invented player is refused.
3. A fixed function computes the answer from the current cycle's stored balls, using the same `batterFigures` and `bowlerFigures` as the engine. **The model never writes SQL and never supplies a number.**
4. The reply gives the scope ("this loop, cycle N, X stored balls"), how the figure was computed, and the balls it came from. The test checks the top scorer against a separate SQL `sum()`.

Ask is public, with 10 calls a minute per IP for anonymous callers and 30 for signed-in users. Questions are capped at 300 characters and bodies at 2 KB.

**Chat moderation**
- Checks run in order: the word list first, then the model, then the backup. The word list covers English and Hindi and Tamil in English letters. It maps look-alike characters to letters, collapses stretched letters and joins spaced letters.
- Each provider gets 3 s and the whole check 5 s.
- Abuse returns 422 and is never stored or sent. If no verdict is possible, only preset phrases and emoji pass; anything else returns 503, and the page keeps the draft.
- The limit is 5 per 10 s per user, and every attempt counts. The chat text is never logged.

## Retention

`jobs/retention.ts` runs once at startup and then every 10 minutes, outside the ball transaction. It keeps every cycle that ended in the last 60 minutes, and always the last 3, counting the current one. It never deletes:
- the current cycle, or one ahead of it (the next cycle's first over is opened early);
- a cycle with an over still `open` or `locked`.

It deletes old cycles from `commentary`, `prediction_scores`, `predictions`, `chat`, `balls` and `overs`, in that order (children first), in batches of 1,000 rows. Each batch is one autocommit statement. Each statement also re-checks that its cycle is below the current one, so a stale plan cannot delete live rows. It never touches `users`, `user_points` (leaderboard totals are permanent), `matches`, `sim_state` or `ai_usage`.

The newest ball is always kept, so `seq = max(seq) + 1` never reuses a number. A client asking for `since` older than the oldest kept ball gets a `gap` message (with `extras=1`) and everything still stored. The rules are tested: `test/jobs/retention.test.ts`.

## Security

- Passwords are hashed with argon2id (OWASP minimum settings). Failed logins are throttled per account, and the auth routes also have a per-IP rate limit.
- Tokens are HS256 JWTs that last 7 days. Every request looks the user up, so a deleted user is refused at once.
- Roles are checked on the server. `/simulate` is admin only.
- The server refuses to start on a bad environment value. The error message names the variable but never prints its value.
- Error bodies all use one shape. Request bodies are size-limited per route. Rate limits cover auth, predictions, chat and Ask.

## Trade-offs

| Choice | Why | Cost |
| --- | --- | --- |
| One Node process | Simple to run and reason about; one place for the API, hub, simulator and AI. | One event loop sends every ball to every socket; it is the first limit at scale, and a restart drops all sockets. |
| PostgreSQL, no Redis | One store for balls, picks, points, chat and AI counters; transactions and row locks keep `seq` and locking correct. | No fan-out across instances (G1). Rate-limit counters are in memory, per instance. |
| Save each ball before sending it | A fan never sees a ball a restart could lose, and replay reads the same rows. | Each ball waits for its commit before it is sent. |
| AI commentary lines written in advance | Every ball gets an AI line within free-tier quotas, without waiting for a model. | The demo plays only covered seeded matches, so matches repeat. Live AI lines are limited to wickets, fours and sixes. |
| Free hosting (Render, Supabase) | No cost, enough for a demo. | The service sleeps without traffic (UptimeRobot pings it every 5 minutes), small resources and connection limits. |
| A simulated match | An always-live match with id `demo`, as the brief asks, with no data feed needed. | Not real cricket. The seeds are in the public repo, so upcoming balls, and so predictions, can be worked out. |

## What breaks first at 100,000 fans

Expected order, from what was measured locally (50 clients, p95 36 ms; at a ball every 200 ms, p95 30 ms) and from the design. None of it has been measured at that size.

1. **One process's sockets and send time.** Each ball is one string sent to N sockets on one event loop. At 100,000 sockets each send costs real CPU, and the slowest clients' buffers fill. Fix: more instances behind a load balancer, with a Redis pub/sub fan-out (G1, not built).
2. **Reconnect storms on the database.** After a network blip, thousands of clients replay at once. Each replay is a `REPEATABLE READ` query and the pool holds 5 connections. Fix: keep the last few hundred balls in memory per room and serve replays from there; spread reconnects further (jitter is already in place); raise the pool on a bigger database.
3. **Chat volume.** The rate limit is per user, so 100,000 users can still post a lot. Moderation calls hit the hourly cap, and then only presets pass. Fix: sample or shard chat rooms, and batch moderation.
4. **AI cost.** Commentary is per ball, not per fan, so it does not grow with fans. Ask is per question, and the per-IP limits plus the hourly cap hold that, at the cost of more refusals.
5. **In-memory rate-limit counters** are per instance. With more instances they need Redis.

## Not built, or not verified

- **Deploy.** The app is live on Render at https://krikbuzz-live-flat.onrender.com. The load test and the `TRUST_PROXY` check have not been run on the live link yet.
- **AI under load.** Real Gemini and Groq calls were made locally on Sat 26 Dec 2026: one call per provider for commentary, moderation and Ask, and 5-minute live commentary runs with Gemini (see `docs/AI_USAGE.md`). AI has not been checked under load.
- **Built:** voice Ask, the catch-up card and the `/status` page.
- **Not built:** Redis fan-out (G1), the innings summary (G2), the PWA offline scorecard, push notifications, and `prediction_result` socket messages (the panels reload over REST at each over end).
- A real phone, screen-reader runs and Lighthouse were not checked by hand. The tests render the components to HTML and check their text and ARIA attributes only.

# Architecture Context

## Stack

| Layer | Technology | Role |
| --- | --- | --- |
| Web client | React + Vite + TypeScript + Tailwind | Mobile-first PWA; renders state, never computes totals |
| Server | Node.js + Fastify (TypeScript) | REST API, static hosting of the built web app, simulator, workers |
| Realtime | `ws` (native WebSocket) | Per-match rooms and ball fan-out |
| Database | PostgreSQL via `pg` with plain SQL migration files | Source of truth; row locks and unique constraints |
| Validation | zod | Parses every request body, query and external AI output |
| Auth | argon2 (or bcrypt) + JWT | Password hashing, bearer tokens, `fan` and `admin` roles |
| AI | One adapter interface, two providers (for example Gemini and Groq) | Commentary, intent classification, moderation |
| Scale-out (optional) | Redis Pub/Sub | Only for the two-instance goal |
| Tests | Vitest + scripts in `scripts/` | Unit, contract, reconnect and load tests |
| Hosting | A host that runs a long-lived process with WebSockets and never sleeps | Chosen on day 1; recorded in `progress-tracker.md` |

## System Boundaries

- `packages/shared/` — pure code used by server and web: scoring engine `nextState`, types, bucket and eligibility rules, recap selection, zod schemas. No I/O of any kind.
- `apps/server/src/api/` — thin HTTP route handlers: validate, authorise, call a service, shape the response.
- `apps/server/src/ws/` — WebSocket hub: rooms, replay-then-live protocol, heartbeat, slow-client handling.
- `apps/server/src/sim/` — `BallSource` interface, the seeded simulator, `generateScript(seed)`, tick timer.
- `apps/server/src/db/` — migrations, connection, query functions; the only place SQL lives.
- `apps/server/src/services/` — ball ingest transaction, predictions, scoring, chat, leaderboard.
- `apps/server/src/ai/` — provider adapter, commentary worker, intent matching, Ask query functions, moderation, usage counters.
- `apps/server/src/jobs/` — retention cleanup, commentary backfill on startup.
- `apps/web/src/` — screens, components, hooks for the socket and recovery, local storage for the last-seen ball.
- `scripts/` — `loadtest.ts`, `reconnect-test.ts`.
- `docs/` — README, ARCHITECTURE.md, AI_USAGE.md. `context/` holds these six files and `design-spec.md`.

## Storage Model

- **PostgreSQL:** users, matches, balls, overs, predictions, prediction_scores, user_points, chat, commentary, sim_state, ai_usage. Everything that must survive a restart.
- **In-memory (server):** socket rooms, recent-ball cache, rate-limit windows, latency samples for `/status`. All rebuildable from the database.
- **Browser storage:** the last-seen ball number and the auth token. A convenience only; the server never trusts it.
- **No blob storage:** nothing large is generated.

Retention: keep cycles that ended in the last 60 minutes and at least the last 3. `user_points` keeps leaderboard totals permanently.

## Auth and Access Model

- Signup always creates a `fan`. The `admin` account is seeded from environment variables.
- Public (no token): health, status, matches, balls, leaderboard, WebSocket, and Ask (anonymous callers get a stricter per-IP rate limit).
- Fan token required: predictions and chat.
- Admin token required: `POST /api/matches/:id/simulate`.
- Role and ownership checks run on the server for every protected route. The UI hides controls only for convenience.
- The WebSocket is read-only; every write goes through authenticated REST.

## Invariants

1. A ball is committed to PostgreSQL before it is broadcast. Nothing slow (AI, moderation, retention) sits in that path.
2. `balls.seq` is unique per match, strictly increasing, never reused, and continues across simulator cycles and restarts.
3. The scoring engine `nextState(state, delivery)` is a pure function: no database, network, clock or AI calls.
4. Clients never add runs. The displayed score is the server state attached to the ball with the highest `seq`.
5. The plain `/ws?matchId=&since=` URL sends only `{"type":"ball", ...}` messages. Other message types require `&extras=1`.
6. The `overs` row is the single lock for predictions. Saving a ball and submitting a prediction both take it; late picks get 409. Scoring and voiding run inside the ball transaction and never award points twice.
7. An over is complete after its 6th legal delivery; wides and no-balls do not count toward the six.
8. Every number in an AI answer comes from a fixed server query function. The model classifies questions and may phrase results; it never writes SQL or supplies a number.
9. Chat text is never saved or broadcast unless moderation passed. If no check is possible, only preset phrases and emoji go through.
10. The deployed simulator never pauses. `pause`, `resume` and `reset` work only when `SIM_DEV_CONTROLS=true`.
11. The simulator's next position equals the number of balls stored in the current cycle. One script entry is exactly one stored ball.
12. Points are added to `user_points` in the same transaction that scores an over, so deleting old rows never changes a total.
13. Secrets and provider keys exist only on the server.
14. `OVER_BASE` is applied only at the API boundary. Inside the system `over` and `ballInOver` are zero-based.

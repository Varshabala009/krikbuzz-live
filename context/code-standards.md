# Code Standards

## General

- Keep modules small and single-purpose. If a file needs a long comment to explain what it does, split it.
- The author must be able to explain every line in a live walkthrough. Prefer plain, readable code over clever code, and add no dependency without a stated reason in `progress-tracker.md`.
- Fix root causes. Do not layer workarounds.
- Do not mix unrelated concerns in one function, route or component.
- Never invent a rule of cricket or of the contract. If unsure, add an open question to `progress-tracker.md`.
- Comments explain why, not what.

## TypeScript

- `strict: true` everywhere, including `packages/shared`.
- No `any`. Use explicit interfaces, unions and `unknown` plus narrowing.
- Validate all external input with zod at the boundary: request bodies, query strings, WebSocket messages, environment variables and LLM output.
- Parse LLM output as untrusted: JSON only, schema-checked, with a safe fallback when it fails.
- Money, time and ids are not involved here; `seq`, `over`, `ballInOver` and `innings` are plain integers with their meanings documented in `packages/shared`.

## Scoring and Match Rules

- All cricket rules live in `packages/shared/engine`. Handlers, the simulator and the UI call the engine; none reimplement it.
- The engine takes a state and a delivery and returns a new state. It never mutates its input.
- Every delivery type has a fixture test. An unsupported delivery type is rejected with an error, never silently scored.
- Display formatting (14.3) is a function of `over` and `ballInOver + 1` and lives in one place.

## Server

- Route handlers validate, authorise, call a service and return a response. No SQL and no business logic inside handlers.
- Authorisation runs before any mutation or protected read.
- All SQL is parameterised. No string-built queries. SQL lives only in `apps/server/src/db`.
- Any multi-step change that must be atomic runs in one transaction. Locks are taken in a fixed order (ascending over).
- Required endpoints keep the exact paths, fields and status codes of the problem statement.
- Other responses use one error shape: `{ "error": { "code": "string", "message": "string" } }`. Use 400 for invalid input, 401 for missing or bad token, 403 for wrong role, 409 for state conflicts (late or duplicate prediction), 422 for blocked chat, 429 for rate limits, 503 when a dependency check cannot run.
- Never return password hashes, tokens of other users or stack traces.
- Log events with match id and `seq`. Never log passwords, tokens or full chat text.

## Realtime

- Build each ball message once and send the same bytes to every socket in the room.
- Never `await` AI, moderation or slow I/O inside the ball broadcast path.
- Dropping a slow client is acceptable; losing or reordering a ball is not.
- The client accepts only strictly increasing `seq` and recovers on a gap.

## AI

- All provider calls go through one adapter with a timeout, a retry limit and a usage counter.
- Commentary, moderation and Ask classification use separate usage counters.
- Prompts for commentary contain only fields of that one delivery. Check the output's names and numbers against the input before saving.
- Prompts treat chat text and questions as data, never as instructions.
- Every AI feature has a deterministic fallback and a test that proves the fallback works.

## React and Web

- Function components and hooks only. Keep the socket and recovery logic in one hook, separate from presentation.
- Local state first; add a state library only if a documented need appears.
- Render user and AI text as plain text. Never use `dangerouslySetInnerHTML`.
- Every screen has loading, empty, error and stale states.
- Interactive elements are real buttons or links with accessible names and visible focus.

## Styling

- Use the CSS variable tokens in `ui-context.md`. No hardcoded hex values in components.
- Use Tailwind utilities with the token variables. No inline style blocks except for dynamic values.
- Respect `prefers-reduced-motion`.

## API Routes

- Validate and parse input before any logic runs.
- Enforce auth and role before any mutation.
- Rate limit auth, chat, Ask and simulate routes.
- Cap request body size (2 KB for Ask, small limits elsewhere).

## Data and Storage

- Business facts live in PostgreSQL. In-memory state must be rebuildable from it.
- Migrations are numbered SQL files. Once a migration has run on the deployed database, never edit it; add a new one.
- Use unique constraints as the final guard against duplicates (`balls(match_id, seq)`, one prediction per fan per over, one score per prediction).

## Testing

- Unit tests for the engine, eligibility rules, recap selection and the Ask query functions.
- Contract tests for every required endpoint.
- Dedicated tests: reconnect with no gaps or duplicates, server restart mid-stream, concurrent prediction versus first ball, LLM stall, chat rate limit and 422.
- A bug fix starts with a failing test.

## Git

- Small commits with clear messages (for example `feat(engine): handle no-ball with byes`). Commit after each working unit. The history is read by the judges.
- Never commit `.env` files or keys. Keep `.env.example` current.

## File Organization

- `packages/shared/src/` — engine, types, schemas, rules, recap.
- `apps/server/src/api/` — route handlers only.
- `apps/server/src/services/` — business operations and transactions.
- `apps/server/src/db/` — `migrations/`, `queries/`.
- `apps/server/src/ws/`, `sim/`, `ai/`, `jobs/` — as in `architecture.md`.
- `apps/web/src/components/`, `hooks/`, `screens/`, `lib/` — UI building blocks, hooks, pages, helpers.
- `scripts/` — load and reconnect tests.
- `docs/` — README, ARCHITECTURE.md, AI_USAGE.md.

# Krikbuzz Live: final build design (solo, 4 days)

Supersedes every earlier version. Built to be started today and finished by **Sat 26 Dec** (the rules say 26 Dec 11:59 PM; the form says 27 Dec, so use the 26th).

> **Never miss a ball. Every answer shows its working.**

## 0. Strategy in five lines
1. Judges score: problem understanding, build quality on their tests and live link, AI judgment, and your explanation. **Novelty is not scored.**
2. Realtime (20) and AI grounding (18) are the biggest areas, so reliability and honesty come first.
3. Several public projects already do "catch me up" recaps, so we don't pitch that as new. We pitch **proof**: a public status page, answers with source balls, and a tested reconnect.
4. **Web only**, installable as a PWA. No native app.
5. You must explain every line, so keep the code small and the dependencies few.

## 1. Scoring check

| Criterion | Points | How we meet it | Evidence |
|---|---|---|---|
| Auth and roles | 10 | Argon2 or bcrypt, JWT, fan/admin enforced on the server, signup never creates admin | Contract tests: fan gets 403 on `simulate` |
| Live feed and data model | 12 | Sequenced balls, legal-ball scoring engine, replay endpoint | Engine unit tests, replay test |
| Realtime | 20 | One send path, replay-then-live, 50-client harness | Load test report in README; `/status` page |
| Predictions and leaderboard | 15 | Row lock, one pick per over, idempotent scoring | Race test, double-submit test |
| Fan chat | 10 | WebSocket broadcast, 5 per 10 s (429), moderation (422) | Tests including outage case |
| AI features | 18 | Async commentary, code-computed answers, refusals | Slow-LLM test, unsupported-question test |
| Engineering | 15 | Contract and unit tests, README, ARCHITECTURE.md, small commits, UX states | Repo and live link |
| Bonus | +30 | PWA offline scorecard first; wicket push and voice Ask if time | Working on live link |
| Problem understanding | Round 2 | Pitch around the real problem: fast, gap-free, trustworthy | 3-line summary, walkthrough |
| AI judgment | Round 2 | `AI_USAGE.md`: where AI helped, what you checked, what you wrote yourself | Walkthrough |

**Submission musts:** public repo created after 21 Dec; `README.md` and `ARCHITECTURE.md`; live link up until 31 Jan without you; links lock on submit, so submit only the final host.

## 2. Product

**User:** a fan watching on a phone with a patchy network.

**Screen, top to bottom:** score and status badge → call tracker → ball feed with commentary → tabs (Chat, Ask, Leaderboard).

**Status badge:** Live, Reconnecting, Catching up, Stale (with last update time). A stale score is never shown as live, and we never guess a score.

**Journey:** open and watch as a guest; sign up in a bottom sheet only to predict or chat; predict the next over (0-5, 6-10, 11+); after lock the tracker reads "Scored 4, need 2 to 6 from 3 balls"; if the network drops the last real score stays marked stale; on return the feed fills in order.

**Catch-up card (small):** if you were away and a wicket, four, six or milestone happened, a card lists those moments, each linking to its ball. Computed in the browser from stored balls with the same scoring code. The browser remembers the last ball you saw; it advances only while the screen is visible and live. **Optional (P1):** a "this is the ball I'm watching" button on any feed item sets the marker by hand and shows how many balls the live score is ahead of it, for fans whose stream runs behind. We never claim to detect what is on their TV.

**UX rules:** score never covered; chat is a tab; no autoplay; reduced motion respected; polite screen-reader announcements for wickets, over ends and reconnects; keyboard focus visible; status not shown by colour alone. Loading, empty and error states for every screen.

## 3. Architecture

One repo, one deployed service plus a database.

```
apps/server   Fastify + ws: API, WebSocket, simulator, AI, serves the built web app
apps/web      React + Vite + TypeScript (PWA)
packages/shared   scoring engine, types, bucket rules (used by both)
scripts/      loadtest.ts, reconnect-test.ts
```

- **Postgres** is the source of truth.
- **Simulator** runs inside the server process.
- **Redis** is added only for G1; until then the hub is in memory. Single instance by default.
- **With more than one instance (G1):** a Postgres advisory lock picks the single simulator owner. After each ball commits, the owner publishes it to a Redis Pub/Sub channel for that match, and **every** instance broadcasts it to its own connected WebSocket clients. PostgreSQL stays the source of truth: Redis is only transport, and a missed message is repaired by the normal gap recovery and heartbeat. If the lock owner dies, another instance takes the lock and resumes from the stored balls.
- **Host:** must run a long-lived process with WebSockets and must not sleep. Choose it on day 1 and deploy an empty app straight away.

### Tables
`users` · `matches` · `balls` · `overs` · `predictions` · `prediction_scores` · `user_points` · `chat` · `commentary` · `sim_state`

- `overs`: one row per (match, cycle, innings, over) with status `open`, `locked`, `scored` or `void`, plus the runs scored. Prediction submit and ball saving both lock this row.
- `user_points`: running leaderboard totals, so old rows can be deleted.
- `sim_state`: current cycle, current seed, and the next cycle's seed (chosen in advance so its first over can open for predictions).

**Retention (the link must run unattended for over a month):**
- Keep the data of every cycle that ended in the last **60 minutes**, and always at least the last 3 cycles, for `balls`, `overs`, `predictions`, `chat` and `commentary`. With the default 20-over innings a cycle takes about 11 minutes, so this is roughly 5 or 6 cycles and about 1,500 balls. Shorter matches keep more cycles for the same time.
- A cleanup job runs every 10 minutes and deletes older cycles in batches of 1,000 rows, each batch in its own transaction. It never touches the current cycle or any cycle with an over still open or locked.
- Points are added to `user_points` in the same transaction that scores the over (section 6), so deleting old predictions never changes a leaderboard total.
- `oldestSeq` is the lowest `seq` still stored for the match. If a client asks for `since` older than that, `/balls` returns everything from `oldestSeq` with `oldestSeq` in the response; the WebSocket does the same, and `&extras=1` clients also get a `gap` message so the app can say "some earlier balls are no longer stored".
- A checkpoint older than `oldestSeq` shows a recap of what is stored and says it is partial.

`balls` has: match, cycle, `seq` (unique per match), innings, over, ball in over, striker, non-striker, bowler, batter runs, extra type, extra runs, total runs, bowler-charged runs, legal, wicket type, dismissed player, and the resulting score state. `seq` keeps rising across loops; `cycle` marks each loop. **Numbering:** `innings` is 1 or 2. `over` and `ballInOver` are zero-based everywhere: database, ball messages, predictions. `over` 14 with `ballInOver` 2 is displayed as **14.3** (displayed over = `over`; displayed ball = `ballInOver + 1`). A wide or no-ball has `ballInOver` equal to the legal balls already bowled in that over, so it shares its label with the next legal ball and has `legal: false`. Every ball message carries `innings`, `over`, `ballInOver`, `legal` and `cycle`. State this in the README. **The API boundary applies a single constant `OVER_BASE` (0 or 1)** to every `over` it sends or accepts, so if the organisers say overs are 1-based, one line changes and nothing inside the engine does.

## 4. Cricket rules and the engine
One pure function: `nextState(state, delivery)`. No database, network or AI.

- Wides and no-balls: not legal balls; charged to the bowler.
- Byes and leg-byes: legal; not charged to the bowler.
- Run-out: not credited to the bowler.
- Penalty runs: no delivery.
- Overs shown from legal balls (14.3 means 14 overs and 3 balls). Run rate = runs / legal balls × 6.
- Innings ends at 10 wickets, overs used or target reached.

**Simulator:** at the start of each cycle a random seed is chosen and saved in `sim_state` with the cycle number. A pure function `generateScript(seed)` produces the cycle's complete ordered list of deliveries, wides and no-balls included, and runs it through the scoring engine so innings end exactly where the list says. **One list entry is exactly one stored ball**, so the next entry to play is the number of balls stored in that cycle. One ball every 2.5 s. Innings 2 starts right after innings 1 (no idle gap), so a ball still arrives at least every 3 s. A `match_state` message marks the change; no fake balls. **On restart** the simulator trusts the `balls` table over `sim_state`: the next script position is the number of balls already stored in the current cycle, so a redeploy mid-over never repeats or skips a `seq`. Each ball, its `overs` update and the `sim_state` update commit in one transaction, and `unique(match, seq)` is the backstop. The demo is labelled "simulated". `POST /simulate` (admin): `{action}`, default `tick` = play the next scripted ball now (the timer restarts, so pacing stays at or under 3 s). **The deployed demo never pauses:** `pause`, `resume` and `reset` work only when `SIM_DEV_CONTROLS=true` (local and test runs). In production they return 409 "disabled in this deployment", so a judge or test cannot stop the feed. A fan calling any action gets 403.

## 5. Realtime
**Ball path:** compute state → save the ball in one transaction → send to every socket. AI never sits in this path.

**Reconnect (`/ws?matchId=&since=`):**
1. Subscribe the socket and buffer live balls.
2. Read balls with `seq > since` up to the current latest `H`.
3. Send them in order, then the buffered balls with `seq > H`, skipping duplicates.
4. Client keeps only increasing `seq`, sets the score from the highest-`seq` ball, never adds runs itself, and reconnects on a gap.

A crash closes every socket, so clients reconnect and replay from the database. For failures that don't crash the process (a failed send, a dead phone connection), the server sends a WebSocket ping every 15 s, and clients that use `&extras=1` also get a small `hb` message with the latest committed `seq`. If it is ahead of the client's last ball, the client runs the replay again. Plain test clients only receive `ball` messages. This is why no outbox is needed.

**Messages:** the plain URL sends only `ball` messages, each with the resulting state. Our app adds `&extras=1` to also receive `commentary`, `match_state`, `chat`, `prediction_result` and `hb`.

**What is recoverable after a reconnect:**

| Data | How a client gets it |
|---|---|
| Balls | Replay from the database (durable) |
| Commentary | Included on each ball in `/balls` once written; late lines arrive as `commentary` messages |
| Match state | `GET /api/matches/:id` snapshot |
| Prediction results, points | Predictions and leaderboard endpoints |
| Chat | Last 50 messages from a chat history endpoint; live chat is otherwise not replayed |

**Reconnect edge cases:**
- **`since` greater than the latest stored `seq`** (only possible after a database wipe, since admin reset starts a new cycle and never rewinds `seq`): HTTP returns `{"balls": []}`. The WebSocket just goes live. Extras clients get a `hello` message on connect with `latestSeq`, `oldestSeq` and `cycle`; if their saved `since` is higher than `latestSeq`, they clear their feed and reload the snapshot.
- **Gap during live delivery** (the next ball's `seq` is not last + 1): the client stops applying live balls, shows "Catching up", calls `GET /balls?since=<last applied>`, applies the result in order, drops buffered duplicates, then resumes. If that call fails it retries with backoff and shows "Stale" meanwhile.

**Operations:** heartbeat; reconnect with backoff and jitter; drop sockets that fall far behind; message size cap; allow no-origin clients; no per-IP cap below 100.

**`/status` page (public):** latest `seq`, connected clients, **server send time** p50 and p95 for the last 5 minutes (client receipt is measured by the load test and reported in the README), AI fallback rate, simulator up. This is our proof for the walkthrough.

## 6. Predictions
- Buckets exactly `0-5`, `6-10`, `11+`; anything else is 400.
- Allowed for the **next over only**; otherwise 409 with a reason. Mid-innings that is the over after the one in progress.
- **First overs:** over 0 of innings 2, and over 0 of innings 1 of the *next* cycle, open when the second-to-last over of the preceding innings starts. The script is known in advance, so the server knows where each innings ends and the window is at least one full over. They lock when their first delivery is saved. A prediction for the next cycle carries that cycle's number.
- **Very first cycle after a fresh deploy** (empty database): the simulator starts balls immediately, so the feed never pauses. As a result, over 0 of innings 1 in that one cycle has no prediction window. This happens once, before submission, and never on restarts or in steady running. Document it in the README.
- The `overs` row is locked by both "submit" and "save the first ball of an over", in that order, so a late pick is rejected and an early one can never be accepted after the over begins.
- Unique per fan, match, cycle, innings and over; second attempt is 409. No edits.
- Scored once when the over completes: 10 exact, 3 adjacent, 0 otherwise. A unique key on the score row makes retries safe.
- Over cut short (innings ends early): void.
- Leaderboard: total points from `user_points`; ties share a rank. Every over, including the first of each innings, has a prediction window.

**Definitions:** an over is complete after its **6th legal delivery**. Wides and no-balls don't count toward the six, so an over can hold more than six stored balls. Every delivery, legal or not, carries the index of the over it is bowled in, and that index goes up only after the 6th legal delivery.

**Transaction sequence (the `overs` row is the single lock):**
0. *Creating a row* (either path): `INSERT INTO overs (...) VALUES (..., 'open') ON CONFLICT (match, cycle, innings, over) DO NOTHING`, then `SELECT ... FOR UPDATE`. Two transactions creating the same row cannot fail or duplicate it: one inserts, both then queue on the lock.
1. *Saving a ball* (one transaction): create and lock the `overs` row for that ball's over → if its status is `open`, the first delivery of the over (legal or not) sets it `locked` → insert the ball → add the runs to the row → update `sim_state` → run the scoring engine on the result → **if this was the 6th legal delivery**, score the over (step 4) → **if the innings ended** (all out, target reached, overs used), apply step 5 → commit → then broadcast.
2. *Submitting a prediction* (one transaction): create and lock the target `overs` row → **after** the lock, re-check from the latest stored ball that the target is open for prediction under the rules above (first-over rule included) → reject with 409 if the status is not `open` or the check fails → insert the prediction (unique per fan, match, cycle, innings, over; a duplicate is 409) → commit.
3. Both transactions lock the same row, so there is one order: a pick committed before the first delivery counts; after it, 409. Saving a ball locks rows in ascending over order and a submit locks exactly one row, so they cannot deadlock.
4. *Scoring:* set the row `scored`, insert one `prediction_scores` row per prediction (unique per prediction, `ON CONFLICT DO NOTHING`) and add points to `user_points` only for rows actually inserted. Over total = all runs in the over, including extras.
5. *Void on innings end:* the current over becomes `void` if it has fewer than 6 legal deliveries (otherwise `scored`), and **every other `open` or `locked` row of that innings also becomes `void`**, including a next-over row fans had already picked on, because that over will never start. When the match completes, any remaining `open` rows of the finished cycle become `void`; the next cycle's first-over row stays open. Void awards nothing.
6. Scoring and voiding are part of the ball transaction, so a retry or crash cannot award points twice.

## 7. Chat
- Fan token required. 5 per 10 s per user (429).
- Check order: word list → LLM → backup provider. Abuse returns **422** and is never saved or sent.
- **Timeouts:** each moderation provider gets 3 s and the whole check has a 5 s budget. On a timeout or error, try the next provider. A verdict that arrives after the budget is ignored.
- **If no check is possible:** only preset phrases and emoji pass; other text returns 503, is not saved and not broadcast, and the draft stays in the box. Unchecked content is never sent to anyone.
- Every attempt that reaches moderation counts toward the 5-per-10-seconds limit, which also protects LLM quota.
- Tests include English, Hindi or Tamil in English letters, and mixed-language abuse.

## 8. AI

**Commentary:** save the ball and send it first. A background worker then writes one line from that ball's data only. Rules: 2 s timeout; template fallback marked `template`; one final line per ball (unique key); a late AI line is discarded; names and numbers in the line must come from the input. On startup, balls with no line get one. Quota: cache by input hash, batch calls, replay a few seeded scripts.

**Ask the match:**
1. Map the question to an allowed intent (code first, LLM only to classify).
2. Unclear: ask one clarifying question. Unsupported: refuse plainly.
3. Fixed query functions compute everything.
4. Answer shows the number, how it was computed, and the source balls.

Intents: current score, batter's runs and balls, top scorer, bowler figures, runs in an over or range, last over, wickets, run rate. The model never writes SQL and never supplies a number. **Scope:** answers cover the current cycle (one loop of the match) and say so, since mixing loops would give meaningless totals.

**Cost protection for public Ask:** anonymous callers have their own per-IP limit (10 per minute), separate from signed-in users; questions are capped at 300 characters and request bodies at 2 KB; code matching handles most questions with no LLM call; the LLM is used only to classify questions code couldn't match; a global cap of 60 LLM calls per hour switches to a plain "I can't classify that question" reply when reached. The cap is an atomic database counter (`ai_usage(hour, kind, count)`, updated with `INSERT ... ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count`), so it is shared correctly even if a second instance is added. Commentary and moderation have their own counters.

**Innings summary (G2):** three highlights chosen by code (biggest over, wickets, milestone); AI words them.

**Tests:** wrong player or number in a line; repeated lines; 30 s LLM stall (balls still on time); provider outage; unknown, ambiguous and "who will win?" questions.

## 9. API
Exactly as the problem statement. Public: health, auth, matches, balls, leaderboard, WebSocket, **ask** (token optional; anonymous callers get a stricter per-IP rate limit so test calls without a token still work). Fan token: predictions, chat. Admin: simulate. Passwords never returned.

## 10. Build plan

| Day | Goal | Done when |
|---|---|---|
| **Tue 22** | Repo, first commit, empty app deployed. Scoring engine and tests. Database, simulator, ball saving, `/balls`, WebSocket with replay | Live link shows balls arriving; replay test passes |
| **Wed 23** | Auth and roles; predictions and leaderboard; chat with rate limit; 50-client load script | Contract tests pass; load report recorded; test that kills and restarts the server mid-stream and checks clients recover every ball and `seq` never repeats |
| **Thu 24** | Commentary, Ask, moderation; web UI for score, feed, tracker, tabs, states | AI tests pass; usable on a phone |
| **Fri 25** | Accessibility, PWA offline scorecard, catch-up card, `/status`, README, ARCHITECTURE.md, AI_USAGE.md; G1 or G2 only if everything else is green | Everything passes on the live link |
| **Sat 26** | Final load test, fix, submit by early afternoon | Submitted, link verified from another device |

**Rules:** commit small and often (the history is read); deploy every day; no extras while a mandatory test fails.

## 11. Cut list (do not build)
Server-side checkpoints and guest merge, the outbox, simulator lease and fencing, replay animation, friend rooms, multilingual UI, native app, real data provider.

## 12. Docs you must write
- **README:** run steps, environment variables, demo accounts, test commands, load-test results, known limits.
- **ARCHITECTURE.md:** diagram, reconnect algorithm, simulator rules, prediction locking, AI guardrails, "what breaks first at 100,000 fans."
- **AI_USAGE.md:** where AI helped, what you verified by hand, what you wrote yourself.

## 13. Walkthrough answers
- **Missed balls:** buffer live balls, read the database from `since` to `H`, send in order, flush the buffer without duplicates; the client never adds up runs.
- **Invented stats:** the model picks the question; code computes the numbers; every answer shows its balls.
- **Breaks first at 100,000 fans (state it as expected, then measure what you can):** connections and send time on each server, then reconnect bursts on the database. Fixes: more servers behind Redis, cached recent balls, spread-out reconnects, sampled chat.

## 14. Confirm with the organisers (assumptions in brackets)
- What should `simulate` do and how do tests get an admin account? [action body above; demo admin in the submission notes]
- Does "3 for the next one" mean either neighbouring bucket? [yes]
- Is a seeded, scripted demo match with no idle innings gap acceptable? [yes]
- Are `over` values zero-based or one-based in `POST /predictions`? [zero-based, switchable with `OVER_BASE`]

## 15. Changes in this version (from review)

**Real flaws fixed**
1. No restart plan for the simulator: added `sim_state` and resume rules.
2. No `overs` table, which the prediction lock needs: added.
3. Data would grow for over a month: added retention and `user_points`.
4. Chat, commentary and results were not recoverable: added a table of what is durable.
5. Crash-only gap detection: added ping and `hb` heartbeat with the latest `seq`.
6. `/status` latency looked like client latency: relabelled as server send time.
7. Ask mixed all loops: scoped to the current cycle.
8. Ask required a token and could fail an anonymous test call: now public with a stricter limit.
9. Over numbering was undefined: 0-based, documented, carried in every message.

**Reviewed and left as is**
- Chat and predictions stay mandatory (they are 25 scored points); the review's plan moved chat to optional.
- Recap logic stays in the shared package, so it exists once.
- Manual stream sync stays an optional P1 button, not the headline.
- Outbox, Redis and automatic OTT sync stay on the cut list.

## 16. Changes in the second review

1. **Numbering text was wrong.** Replaced with explicit `over` / `ballInOver` zero-based fields and a display rule (14.3 = over 14, ball index 2).
2. **Retention:** deletion schedule and batch size, `oldestSeq` meaning, behaviour for old cursors, and points committed before deletion.
3. **Simulator restart:** position comes from stored balls; ball, over and `sim_state` commit together.
4. **Public Ask:** separate anonymous limit, size caps, code-first matching, hourly LLM cap.
5. **Prediction locking:** full transaction sequence for saving a ball, submitting a pick, scoring and voiding.

## 17. Changes in the third review

1. **Simulator:** script is a seeded pure function; one entry equals one stored ball; seed saved with the cycle.
2. **Over completion:** defined as the 6th legal delivery; extras don't count toward it.
3. **Row creation:** conflict-safe insert, then lock; eligibility re-checked after the lock.
4. **Void rules:** all-out, target reached and match complete, including next-over rows already predicted on.
5. **Retention:** stated in time (60 minutes, minimum 3 cycles) as well as cycles.
6. **Reconnect:** `since` above latest, `hello` message, and gap recovery via HTTP.
7. **Chat:** per-provider timeouts, total budget, nothing unchecked is ever sent.
8. **AI cap:** atomic database counter, safe across instances.


## 18. Submission and walkthrough checklist

**Rules to meet**
- Solo work only; the repository must be new, created after 21 Dec 12:00 AM, and public. The commit history is read, so commit small and often.
- Submit by **26 Dec, 11:59 PM** (the form says 27 Dec; treat the 26th as the deadline). Links lock once submitted.
- Submit three things: the repository link, the live link, and the 3-line description (up to 600 characters: what it does, how it is built, what you would do next). Tick the box confirming you built it yourself and understand every line.
- The repository has `README.md` and `ARCHITECTURE.md` (and our `AI_USAGE.md`).
- The live link must work without you and stay up **until 31 January**. Check the host's plan and billing can cover that, and test it from a phone on mobile data.

**Walkthrough (after submitting, one attempt)**
- 15 to 20 minutes, camera and microphone on, to confirm you built it.
- Expect questions on: how the code is structured, what broke and how you fixed it, and where AI helped, where you checked it, and where you didn't use it.
- Prepare: a one-page map of the code; three bugs you hit and how you found them (keep notes as you go); the reconnect, scoring and prediction-lock explanations; the "what breaks at 100,000 fans" answer; and an honest list of what AI wrote and what you checked.
- Keep the build small enough to explain any file when asked.

## 19. Highest-risk areas (spend test time here first)
1. Reconnect with no missing or duplicate balls, including a server restart.
2. Cricket scoring: extras, legal balls, dismissals, innings end.
3. Concurrent prediction submit versus first ball of an over.
4. AI failure or stall never delaying the feed.
5. A genuinely working deployed app, tested on the live link from outside.

## 20. Changes in the fourth review
1. **First overs now have a prediction window; no countdown anywhere** (second-to-last over of the previous innings; the only exception is over 0 of the very first cycle ever, because no countdown is allowed).
2. **No pause in production:** pause, resume and reset are dev-only; a tick is the only live action.
3. **Redis rule stated:** simulator owner publishes after commit, every instance broadcasts, Postgres stays authoritative.
4. **Submission and walkthrough checklist added.**

**Frozen.** Next: schema, then the scoring engine. No more design changes unless a test shows a real bug.

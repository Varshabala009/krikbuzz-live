# Problem Statement (organiser's text, source of truth for the contract)

This is the hackathon problem statement as supplied by the organisers. It is read-only. Use the exact endpoint paths, field names and status codes below. If anything in our own files disagrees with this file, this file wins and the disagreement is added to `progress-tracker.md` as an open question.

## Krikbuzz Live: a live cricket match centre with AI

### Overview

India watches cricket on its phone. When a match is on, millions of fans open the same screen at the same second: the score must update in under a second for everyone, a fan who loses network must catch up without missing a ball, and the app should feel alive with commentary, predictions and chat. Build Krikbuzz Live: a real-time match centre that any fan would keep open through a match.

### Architecture expected

- Web client (mobile-first) with a live scoreboard, ball-by-ball feed, predictions, leaderboard, fan chat and "Ask the match".
- API (auth, matches, predictions, chat, ask) and a WebSocket hub that fans out every ball to every connected fan.
- A ball simulator (you build it) that drives an always-live demo match with id `demo`, at least one ball every 3 seconds, looping forever.
- Persistent storage for users, balls, predictions and chat. An LLM for commentary, Q&A and moderation (Gemini, Groq, OpenRouter, Bedrock...).

### Tech stack

Any. Suggested: Next.js or React, Node (Express or NestJS) or Python (FastAPI) or Java (Spring Boot), Postgres or MongoDB, ws / Socket.IO / native WebSockets, Redis for pub/sub if you scale out.

### Required contract (their tests use it)

- `GET /api/health` returns `{ "status": "ok" }`
- `POST /api/auth/signup` with `{email, password, name}` and `POST /api/auth/login` with `{email, password}` return `{ "token": "...", "user": {...} }`. Bearer token auth.
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` returns `{ "balls": [...] }`, every ball after `seq`.
- WebSocket at `/ws?matchId=<id>&since=<seq>`; every ball is a JSON message with `"type": "ball"` and an increasing integer `"seq"`.
- `POST /api/matches/:id/predictions` with `{innings, over, bucket}`, bucket is `0-5`, `6-10` or `11+`.
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` with `{text}`
- `POST /api/matches/:id/ask` with `{question}` returns `{ "answer": "..." }`
- `POST /api/matches/:id/simulate` is admin only.

### Core requirements

**Mandatory**

- **M1 Auth and roles:** sign up and log in; roles `fan` and `admin` enforced on the server.
- **M2 Live feed:** every delivery stored with a sequence number; scoreboard with runs, wickets, overs (legal balls only) and run rate, correct to the ball.
- **M3 Realtime:** WebSocket fan-out to every fan of a match within 1 second; a reconnecting client sends its last `seq` and gets every missed ball, in order, before live ones.
- **M4 Predictions:** before each over, fans predict the runs bucket for the next over. Locked when the over starts, one prediction per fan per over, scored after the over (10 for the right bucket, 3 for the next one), live leaderboard.
- **M5 Fan chat:** realtime chat per match, a rate limit (5 messages per 10 seconds), and AI moderation that blocks abuse (HTTP 422).
- **M6 AI:** (a) one line of AI commentary for every ball, generated from the ball data only and never blocking the live feed; (b) "Ask the match" answers questions like "who is the top scorer?" from stored data, never inventing a number, and refusing what the data can't answer.
- **M7 Product quality:** responsive mobile UI, loading, empty and error states, keyboard and screen-reader basics.

**Good to have**

- **G1** Scale the WebSocket hub across 2 instances with Redis pub/sub.
- **G2** An AI innings summary with 3 highlights when an innings ends.

**Bonus**

- Push notifications for wickets. A PWA that works offline for the scorecard. Voice "Ask the match".

### Evaluation checklist

| Area | What they look for | Points |
| --- | --- | --- |
| Auth and roles | Secure auth, roles on the server | 10 |
| Live feed and data model | Sequenced balls, replay, correct scorecard | 12 |
| Realtime | Their test: 50 clients on your live link, every ball to every client within 1 s; reconnect replay | 20 |
| Predictions and leaderboard | Locking, scoring, no double predictions | 15 |
| Fan chat | Realtime, rate limit, AI moderation | 10 |
| AI features | Grounded commentary and answers, guardrails | 18 |
| Engineering | Contract tests, unit tests, docs, commits, UX | 15 |
| Bonus | Any bonus feature, working live | +30 |

The walkthrough will ask: how a reconnecting fan gets missed balls, how you stop the AI from inventing stats, and what breaks first at 100,000 fans.

### Round 2 rules

- Solo only. No teams.
- Any AI tools allowed. You must explain where and why in the walkthrough.
- Your own work, built in the window. Start a fresh repo after the brief unlocks on 21 Dec. They read the commit history.
- Submit: a public repo and a live link, plus 3 lines on what you built (up to 600 characters). The repo must have `README.md` and `ARCHITECTURE.md`. Tick the box that you built it yourself and understand every line.
- Deadline: the rules say 26 Dec, 11:59 PM; the submission form says Sun 27 Dec, 11:59 PM IST. Treat 26 Dec as the deadline. Links lock once submitted.
- The live link must work without you and stay up until 31 January. Companies open it.
- AI walkthrough after submission: 15 to 20 minutes, one attempt, camera and microphone on. They ask how the code is structured, what broke and how you fixed it, and where AI helped.
- Scoring for round 2: problem understanding, build quality (their tests and the live link), AI judgment (where AI helped, where you checked it, where you did not use it), and explanation of your choices.
- Fair play: copied or shared code means you are out; someone else taking your walkthrough means you are out; one account per person.

### Not specified (open questions, see `progress-tracker.md`)

What `simulate` does, how tests get an admin account, whether `over` is zero- or one-based, and what "the next one" means in scoring.

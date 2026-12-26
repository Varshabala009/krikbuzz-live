# Krikbuzz Live

## Overview

Krikbuzz Live is a mobile-first web app (installable as a PWA) that gives Indian cricket fans a real-time match centre. It shows the live score, a ball-by-ball feed with one AI commentary line per ball, over predictions with a leaderboard, moderated fan chat, and "Ask the match" answers computed from stored data. Its main job is reliability on bad networks: the score updates within one second, and a fan who loses connection gets every missed ball back in order, without gaps or duplicates. It runs beside any stream or TV as a second screen. It does not host or touch video.

Detailed behaviour, protocols and edge cases are in `design-spec.md` (the frozen build design). This file is the summary; if the two disagree, `design-spec.md` wins until it is updated.

## Goals

1. Every ball reaches 50 simultaneous WebSocket clients within 1 second (p95 measured and reported).
2. A reconnecting client receives every missed ball exactly once and in order, including after a server restart.
3. The scoreboard (runs, wickets, legal-ball overs, run rate) is correct to the ball for every delivery type.
4. Every number in an AI answer is computed by code from stored balls, and an AI outage or stall never delays a ball.
5. Predictions cannot be submitted late, twice for the same over, or scored twice, even under concurrent requests.
6. The deployed link stays up and keeps producing balls with no human attention until 31 January.

## Core User Flow

1. A fan opens the link and sees the live score immediately, with no sign-in.
2. The ball feed fills with deliveries and a commentary line under each.
3. The fan signs up in a bottom sheet to predict or chat; the live score stays visible.
4. The fan picks a runs bucket (0-5, 6-10, 11+) for the next over.
5. When the over starts, the pick locks and a tracker shows what is still needed.
6. The network drops: the last real score stays, marked stale. On return the feed fills in order.
7. If notable things happened while away, a small card lists them; the fan can tap to replay a moment.
8. The fan asks "who is the top scorer?" and sees the answer with the balls it came from.
9. The over ends and the fan sees points and leaderboard rank.

## Features

### Live match

- Score, wickets, overs (legal balls only) and run rate, with a status badge: Live, Reconnecting, Catching up, Stale.
- Ordered ball-by-ball feed with extras shown correctly.
- Public `/status` page with measured latency, latest ball number and simulator state.

### Recovery

- Replay from the last received ball number before any live ball.
- Gap detection and repair; heartbeat with latest committed ball number.
- Catch-up card with key moments (wicket, four, six, milestone, innings change), computed from stored balls.
- Optional animated replay of a moment, started only by the fan. It is an animation from ball data, not video.

### Predictions

- One pick per fan per over; every over has a prediction window.
- Locks when the over's first delivery is saved; 10 points exact bucket, 3 adjacent.
- Live tracker during the over and a leaderboard.

### Chat

- Realtime per-match chat, 5 messages per 10 seconds per user.
- AI moderation; abuse returns HTTP 422 and is never saved or shown.

### AI

- One commentary line per ball, written after the ball is already delivered.
- Ask the match: question to allowed intent, code computes the answer, response shows calculation and source balls.
- Refusal of questions the data cannot answer.

### Platform

- Signup and login, roles `fan` and `admin` enforced on the server.
- Deterministic simulator for the always-live `demo` match, looping forever.
- PWA with an offline cached scorecard (after mandatory features).

## Scope

### In Scope

- Everything above, as specified in `design-spec.md`.
- Simulated match data, clearly labelled as simulated.
- Web only, mobile-first, installable.
- Optional if time allows: Redis two-instance fan-out, AI innings summary, wicket push notifications, voice Ask.

### Out of Scope

- Streaming video, clips, or any JioHotstar or other OTT integration.
- Native mobile apps.
- Real licensed cricket data (later, through a `BallSource` interface).
- Friend rooms, multilingual interface, monetisation, fantasy contests.
- A transactional outbox, simulator lease and fencing, server-side checkpoints.

## Success Criteria

1. Contract tests pass for every endpoint in the problem statement, including 403 for a fan calling `simulate`.
2. Scoring engine tests pass for dot, 1-3 runs, four, six, wide, no-ball, bye, leg-bye, wicket, run-out, over end and innings end.
3. A 50-client load script on the live link shows every ball delivered to every client within 1 second, and the report is in the README.
4. A reconnect test, including killing and restarting the server mid-stream, shows no missing and no duplicate `seq`.
5. A concurrent test of prediction submit versus first ball of an over accepts at most the picks committed before the lock.
6. With the LLM replaced by a 30-second stall, balls still reach clients on time and fallback commentary is labelled.
7. Ask refuses "who will win?" and answers "top scorer" with a total that matches the stored balls.
8. The deployed app works from a phone on mobile data and has been producing balls continuously for at least 24 hours before submission.

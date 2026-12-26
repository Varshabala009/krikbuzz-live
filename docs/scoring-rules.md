# Scoring rules (v1)

These are the cricket rules the scoring engine (`packages/shared/src/engine`) implements. Each rule has a fixture in `packages/shared/test/fixtures/scoring.fixtures.ts`; the fixture names are in the last column. The engine is one pure function, `nextState(state, delivery)`: no database, network, clock or AI. Anything it cannot score is rejected with a typed `EngineError`; nothing is ever scored silently.

## Numbering

| Field | Meaning |
|---|---|
| `innings` | 1 or 2 |
| `over`, `ballInOver` | Zero-based everywhere inside the system. `OVER_BASE = 0` is applied only at the API edge. |
| Ball label | `over` and `ballInOver + 1`: over 14, ballInOver 5 is **14.6** |
| Scoreboard overs | From legal balls: after the 6th legal ball of the 15th over the scoreboard reads **15.0**, while that ball's own label is 14.6 |
| Wides and no-balls | `ballInOver` equals the legal balls already bowled in the over, so they share the label of the next legal ball |

## Runs by delivery type

`runs` on a delivery is the runs taken or the boundary. It never includes the 1-run penalty.

| Delivery | Legal ball? | `runs` allowed | Team total | Batter | Bowler charged | Extras recorded | Fixtures |
|---|---|---|---|---|---|---|---|
| Off the bat | yes | 0 to 6 | runs | runs | runs | none | 1, 2a to 2c, 3, 4 |
| Bye | yes | 1 to 4 | runs | 0 | 0 | byes | 10 |
| Leg-bye | yes | 1 to 4 | runs | 0 | 0 | leg-byes | 11, 12 |
| Wide | no | 0 to 4 | 1 + runs | 0 | 1 + runs | all as wides (a wide to the boundary is 5 wides) | 5, 6a, 6b |
| No-ball, runs off the bat | no | 0 to 6 | 1 + runs | runs | 1 + runs | 1 no-ball | 7, 8a, 8b |
| No-ball, byes | no | 1 to 4 | 1 + runs | 0 | 1 (penalty only) | 1 no-ball + byes | 9a |
| No-ball, leg-byes | no | 1 to 4 | 1 + runs | 0 | 1 (penalty only) | 1 no-ball + leg-byes | 9b |

Overthrows are out of scope, so no other run values are possible. Anything outside these ranges, or a fractional run, is `INVALID_RUNS`. An unknown delivery type is `UNSUPPORTED_DELIVERY`. `ballFacts(delivery)` is the single definition of `legal`, `totalRuns` and `bowlerRuns`: `nextState` calls it, and so does the ball ingest for the stored columns.

## Strike

| Rule | Fixtures |
|---|---|
| Odd runs taken means the batters crossed: strike rotates. This applies to bat runs, byes, leg-byes and the runs taken on a wide or no-ball. A boundary (4 or 6) is even, so it never rotates. | 2a, 2c, 6a, 8b, 9b, 12 |
| After the 6th legal delivery of an over, strike swaps. Wides and no-balls never end an over. | 15a, 15c |
| A single off the last ball rotates twice, so the same batter faces the next over. | 15b |
| When an over ends, the bowler is cleared until the next delivery names one. | 15a, 15e |

## Wickets

| Rule | Fixtures |
|---|---|
| Allowed dismissals: legal ball off the bat: bowled, caught, lbw, stumped, hit-wicket, run-out. Wide: stumped, hit-wicket, run-out. No-ball (any kind): run-out only. Bye or leg-bye: run-out only. Anything else is `INVALID_DISMISSAL`. | 13c, 13d, error fixtures |
| Bowled, caught, lbw, stumped and hit-wicket must have 0 runs attached and must dismiss the striker. | error fixtures |
| After a non-run-out dismissal the new batter takes the striker's place and faces next. No crossing is modelled for caught. Then the end-of-over swap applies. | 13a, 13b, 15d |
| Run-out: apply strike rotation for the completed runs first, then put `newBatter` into the slot `playerOut` now occupies. | 14a to 14e |
| Runs completed before a run-out count: bat runs to the batter, the team total and the bowler. On a wide or no-ball the extras are charged as usual. A run-out is never a bowler's wicket. | 14a, 14c, 14d |
| `newBatter` is required for wickets 1 to 9 and must be `null` for the 10th. It cannot be a batter already at the crease. Otherwise `INVALID_PLAYER`. | error fixtures |

## Free hit

| Rule | Fixtures |
|---|---|
| `freeHitNext = isNoBall OR (freeHitNow AND isWide)`. Every no-ball gives a free hit; a wide or no-ball on a free hit keeps it; a legal delivery ends it. | 7, 16a to 16c |
| Over ends never reset the free hit. A no-ball can never be the last delivery of an over (the over ends only on a legal ball), so a free hit is always the next legal ball of the same over. | 16e, 16f |
| On a free hit the only allowed dismissal is run-out. Anything else is `FREE_HIT_DISMISSAL`. | 16d, error fixtures |

## End of an innings and of the match

| Rule | Fixtures |
|---|---|
| Default 20 overs per innings, configurable per match, the same limit in innings 2, no rain rules. | `createMatch` tests |
| Innings 2 only: the innings ends the moment `runs >= target`, on any delivery, extras included. This check comes first. | 19a to 19c |
| Then the innings ends at 10 wickets, | 17, 19d |
| or when the overs are used (`legalBalls = maxOvers × 6`). | 18, 19e, 19f |
| After innings 1: status `innings_complete`, target = first-innings runs + 1. A separate pure `startInnings(state, openers)` starts innings 2; the simulator calls it straight away, so there is no idle gap. | 17, 18, `startInnings` tests |
| Chasing win: by (10 − wickets) wickets. Defending win: by (target − 1 − runs) runs. Level scores at the end: a tie, no super over. | 19a, 19d to 19f |
| Any delivery after the innings or match is complete is `INNINGS_OVER`. | error fixtures |

## Derived numbers (not stored in the state)

| Function | Rule |
|---|---|
| `runRate(state)` | runs ÷ legal balls × 6; 0 (shown as 0.00) before the first legal ball |
| `requiredRunRate(state)` | innings 2 only: runs needed = target − runs, balls left = maxOvers × 6 − legal balls, rate = runs needed ÷ balls left × 6. `null` outside a live innings 2; the rate is `null` when no balls are left |
| `batterFigures(balls)` | runs off the bat; balls faced = every delivery except a wide; out or not |
| `bowlerFigures(balls)` | legal balls; runs charged to the bowler (no byes or leg-byes); wickets (no run-outs) |

Per-player figures are deliberately kept out of the engine state. The Ask query functions and the UI call the same figure functions, so each number is defined once.

## Not in the engine

- **Bowler rules** (no bowler bowls two overs in a row; at most 4 overs each) live in `generateScript` and are tested there (U3).
- **Out of scope in v1:** penalty runs (the simulator never produces them and the engine has no event for them), overthrows, retired hurt or out, obstructing the field, timed out, handled the ball, hit the ball twice.

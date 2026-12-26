-- Overs and balls. over and ball_in_over are zero-based, as everywhere inside the system.

-- One row per over: the single lock for predictions (saving a ball and submitting a pick both lock it).
CREATE TABLE overs (
  match_id    text        NOT NULL REFERENCES matches (id),
  cycle       integer     NOT NULL CHECK (cycle >= 1),
  innings     smallint    NOT NULL CHECK (innings IN (1, 2)),
  over        smallint    NOT NULL CHECK (over >= 0),
  status      text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'locked', 'scored', 'void')),
  runs        integer     NOT NULL DEFAULT 0 CHECK (runs >= 0),
  legal_balls smallint    NOT NULL DEFAULT 0 CHECK (legal_balls BETWEEN 0 AND 6),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, cycle, innings, over),
  -- the first delivery of an over locks it, so an open over has no balls yet
  CHECK (status <> 'open' OR (runs = 0 AND legal_balls = 0)),
  -- an over is scored after its 6th legal delivery, and void only if cut short
  CHECK (status <> 'scored' OR legal_balls = 6),
  CHECK (status <> 'void' OR legal_balls < 6)
);

-- No foreign key to overs: the ball transaction always creates the over row first, and
-- retention can then delete each table in independent batches.
CREATE TABLE balls (
  match_id     text        NOT NULL REFERENCES matches (id),
  -- integer, not bigint: pg returns bigint as a string; at one ball every 2.5 s this lasts ~170 years
  seq          integer     NOT NULL CHECK (seq >= 1),
  cycle        integer     NOT NULL CHECK (cycle >= 1),
  -- position in the cycle's script: one script entry is exactly one stored ball
  script_index integer     NOT NULL CHECK (script_index >= 0),
  innings      smallint    NOT NULL CHECK (innings IN (1, 2)),
  over         smallint    NOT NULL CHECK (over >= 0),
  ball_in_over smallint    NOT NULL CHECK (ball_in_over BETWEEN 0 AND 5),
  legal        boolean     NOT NULL,
  striker      text        NOT NULL,
  non_striker  text        NOT NULL,
  bowler       text        NOT NULL,
  batter_runs  smallint    NOT NULL CHECK (batter_runs BETWEEN 0 AND 6),
  extra_type   text        CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  -- all extras on the ball, penalty included (a wide to the boundary is 5)
  extra_runs   smallint    NOT NULL CHECK (extra_runs BETWEEN 0 AND 5),
  total_runs   smallint    NOT NULL,
  bowler_runs  smallint    NOT NULL,
  wicket_type  text        CHECK (wicket_type IN ('bowled', 'caught', 'lbw', 'stumped', 'hitwicket', 'runout')),
  player_out   text,
  -- the exact Delivery the engine scored; the flat columns above cannot tell
  -- "no-ball + 2 byes" from "no-ball + 2 leg-byes"
  delivery     jsonb       NOT NULL,
  -- the MatchState after this ball, sent with every ball message
  state        jsonb       NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  UNIQUE (match_id, cycle, script_index),
  CHECK (striker <> non_striker),
  CHECK (total_runs = batter_runs + extra_runs),
  CHECK (bowler_runs BETWEEN 0 AND total_runs),
  CHECK ((extra_type IS NULL) = (extra_runs = 0)),
  CHECK (legal = (extra_type IS NULL OR extra_type IN ('bye', 'legbye'))),
  CHECK ((wicket_type IS NULL) = (player_out IS NULL)),
  CHECK (jsonb_typeof(delivery) = 'object' AND jsonb_typeof(state) = 'object')
);

CREATE INDEX balls_over_idx ON balls (match_id, cycle, innings, over);

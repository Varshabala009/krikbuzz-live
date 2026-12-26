-- Predictions, their scores, and the permanent leaderboard totals.

CREATE TABLE predictions (
  id         integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  match_id   text        NOT NULL,
  cycle      integer     NOT NULL,
  innings    smallint    NOT NULL,
  over       smallint    NOT NULL,
  bucket     text        NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- one pick per fan per over; a second attempt becomes a 409
  UNIQUE (user_id, match_id, cycle, innings, over),
  -- a pick exists only for a real over row, and retention removes it with its over
  FOREIGN KEY (match_id, cycle, innings, over)
    REFERENCES overs (match_id, cycle, innings, over) ON DELETE CASCADE
);

-- scoring reads every pick of one over
CREATE INDEX predictions_over_idx ON predictions (match_id, cycle, innings, over);

-- exactly one score per prediction, so ON CONFLICT DO NOTHING makes retries award nothing twice
CREATE TABLE prediction_scores (
  prediction_id integer     PRIMARY KEY REFERENCES predictions (id) ON DELETE CASCADE,
  points        smallint    NOT NULL CHECK (points IN (0, 3, 10)),
  scored_at     timestamptz NOT NULL DEFAULT now()
);

-- running totals, updated in the transaction that scores an over; never deleted by retention
CREATE TABLE user_points (
  match_id   text        NOT NULL REFERENCES matches (id),
  user_id    integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  points     integer     NOT NULL DEFAULT 0 CHECK (points >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, user_id)
);

CREATE INDEX user_points_leaderboard_idx ON user_points (match_id, points DESC);

-- Simulator state and the AI usage counters.

CREATE TABLE sim_state (
  match_id   text        PRIMARY KEY REFERENCES matches (id),
  cycle      integer     NOT NULL CHECK (cycle >= 1),
  -- integer's maximum is 2147483647, the simulator's MAX_SEED, so seeds fit exactly
  seed       integer     NOT NULL CHECK (seed >= 0),
  next_seed  integer     NOT NULL CHECK (next_seed >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Atomic hourly counters: INSERT ... ON CONFLICT (hour, kind) DO UPDATE SET count = ai_usage.count + 1.
-- hour is a UTC timestamp, not timestamptz: truncating to the hour in IST (+5:30) would give
-- half-hour boundaries, and date_trunc is immutable (allowed in a CHECK) only on timestamp.
CREATE TABLE ai_usage (
  hour  timestamp NOT NULL CHECK (hour = date_trunc('hour', hour)),
  kind  text      NOT NULL CHECK (kind IN ('commentary', 'moderation', 'ask')),
  count integer   NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (hour, kind)
);

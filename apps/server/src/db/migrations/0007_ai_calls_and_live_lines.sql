-- One row per model call attempt, retries and failures included, so the live-commentary limits
-- (per minute, hour and Pacific day) survive a restart, and every call can be inspected. Holds
-- no prompt, reply, key or chat text: only what was called, how long it took and what happened.
CREATE TABLE ai_calls (
  id       bigserial   PRIMARY KEY,
  at       timestamptz NOT NULL DEFAULT now(),
  feature  text        NOT NULL CHECK (feature IN ('commentary', 'moderation', 'ask')),
  provider text        NOT NULL,
  model    text        NOT NULL,
  ms       integer     CHECK (ms >= 0),
  -- pending until the call ends: ok, timeout, http_429, http_5xx, error, rejected (failed the checks)
  result   text        NOT NULL DEFAULT 'pending',
  -- what the ball got instead, when the call did not give the line: saved or template
  fallback text
);
CREATE INDEX ai_calls_feature_at ON ai_calls (feature, at);

-- The "Live AI" tag: true only for a line a model wrote live for this ball.
ALTER TABLE commentary ADD COLUMN written_live boolean NOT NULL DEFAULT false;

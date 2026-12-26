-- Chat (only moderated messages are ever inserted) and one commentary line per ball.

CREATE TABLE chat (
  id         integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id   text        NOT NULL REFERENCES matches (id),
  user_id    integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- no default: every insert must supply the current cycle, because retention deletes chat by cycle
  cycle      integer     NOT NULL CHECK (cycle >= 1),
  text       text        NOT NULL CHECK (char_length(text) BETWEEN 1 AND 280),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- the last 50 messages of a match
CREATE INDEX chat_recent_idx ON chat (match_id, id DESC);

CREATE TABLE commentary (
  match_id   text        NOT NULL,
  seq        integer     NOT NULL,
  text       text        NOT NULL CHECK (char_length(text) BETWEEN 1 AND 300),
  source     text        NOT NULL CHECK (source IN ('ai', 'template')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- one final line per ball: a late AI line hits this key and is discarded
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq) REFERENCES balls (match_id, seq) ON DELETE CASCADE
);

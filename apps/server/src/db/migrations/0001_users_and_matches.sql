-- Users and matches. No Postgres extensions are used anywhere (no citext, no pgcrypto).

CREATE TABLE users (
  id            integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text        NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  password_hash text        NOT NULL,
  -- signup always creates a fan; the admin is seeded from environment variables at startup
  role          text        NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- case-insensitive uniqueness; logins look users up by lower(email)
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

CREATE TABLE matches (
  id         text        PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{1,40}$'),
  title      text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  simulated  boolean     NOT NULL,
  max_overs  smallint    NOT NULL DEFAULT 20 CHECK (max_overs BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT now()
);

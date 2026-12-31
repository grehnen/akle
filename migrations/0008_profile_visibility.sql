-- Who may see each item on an account's profile (ADR 0011). An account without a row hasn't been
-- asked: nothing on its profile is shown to anybody else. Migrations only add: the Worker already
-- live ignores this.
CREATE TABLE profile_visibility (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  streak TEXT NOT NULL CHECK (streak IN ('friends', 'anyone', 'nobody')),
  statistics TEXT NOT NULL CHECK (statistics IN ('friends', 'anyone', 'nobody')),
  recent_trips TEXT NOT NULL CHECK (recent_trips IN ('friends', 'anyone', 'nobody')),
  -- When the player answered the question, or signed up.
  answered_at INTEGER NOT NULL
) STRICT;

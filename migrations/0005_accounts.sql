-- Accounts (ADR 0010). Migrations only add: the Worker already live ignores all of this.

-- One row per account. Its results live under a `players` row of its own, whose id_hash is random
-- rather than a player ID's hash, so no player ID can stand for it. Deleting that row, by hand, by
-- expiry or by deleting the account, takes the account and everything below with it. The username
-- is that row's nickname; `username_key` is its folded form, which is what must be unique.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  player_hash TEXT NOT NULL UNIQUE REFERENCES players (id_hash) ON DELETE CASCADE,
  -- SHA-256 of the normalised address; the address itself is never stored.
  email_hash TEXT NOT NULL UNIQUE,
  username_key TEXT NOT NULL UNIQUE,
  -- Which privacy notice (its date) the player agreed to when signing up.
  notice_date TEXT NOT NULL,
  -- Goes up with every history entry added or replaced.
  history_revision INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
) STRICT;

-- Login codes sent, kept two days to count sends. Neither the code nor the login ID is stored.
CREATE TABLE login_codes (
  login_hash TEXT PRIMARY KEY NOT NULL,
  email_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  -- Set once the right code is given for an address without an account: sign-up may follow.
  verified_at INTEGER,
  -- Set once it signed someone in or created an account: it can't be used again.
  used_at INTEGER
) STRICT;
CREATE INDEX login_codes_by_email ON login_codes (email_hash, created_at);
CREATE INDEX login_codes_by_time ON login_codes (created_at);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  -- When the player last proved who they are; deleting and adding passkeys need it recent.
  authenticated_at INTEGER NOT NULL,
  renewed_on TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_by_account ON sessions (account_id);
CREATE INDEX sessions_by_expiry ON sessions (expires_at);

CREATE TABLE passkeys (
  credential_id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  -- JSON list, as the browser gave it.
  transports TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
) STRICT;
CREATE INDEX passkeys_by_account ON passkeys (account_id);

CREATE TABLE passkey_challenges (
  challenge_hash TEXT PRIMARY KEY NOT NULL,
  -- The account adding a passkey; NULL for a login, where nobody is known yet.
  account_id TEXT REFERENCES accounts (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX passkey_challenges_by_expiry ON passkey_challenges (expires_at);
CREATE INDEX passkey_challenges_by_account ON passkey_challenges (account_id);

-- Player IDs whose results were merged into an account. Such an ID has no power of its own.
CREATE TABLE claimed_players (
  player_hash TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE
) STRICT;
CREATE INDEX claimed_players_by_account ON claimed_players (account_id);

-- An account's finished daily trips, for its own stats on every device; never read by a pool.
CREATE TABLE history_entries (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  trip_number INTEGER NOT NULL,
  emoji_line TEXT NOT NULL,
  hints_used INTEGER NOT NULL CHECK (hints_used BETWEEN 0 AND 3),
  won INTEGER NOT NULL CHECK (won IN (0, 1)),
  extra INTEGER,
  away INTEGER,
  perfect INTEGER NOT NULL CHECK (perfect IN (0, 1)),
  PRIMARY KEY (account_id, trip_number),
  CHECK ((won = 1 AND extra IS NOT NULL AND away IS NULL)
    OR (won = 0 AND extra IS NULL AND away IS NOT NULL AND perfect = 0))
) STRICT;
CREATE TRIGGER history_entries_added AFTER INSERT ON history_entries
BEGIN
  UPDATE accounts SET history_revision = history_revision + 1 WHERE id = NEW.account_id;
END;
CREATE TRIGGER history_entries_replaced AFTER UPDATE ON history_entries
BEGIN
  UPDATE accounts SET history_revision = history_revision + 1 WHERE id = NEW.account_id;
END;

-- Two rows per friendship, one each way, so either side's friends are one lookup.
CREATE TABLE friendships (
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, friend_id),
  CHECK (account_id <> friend_id)
) STRICT;
CREATE INDEX friendships_by_friend ON friendships (friend_id);

CREATE TABLE friend_requests (
  from_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  -- Kept once declined, so asking again never reaches the other player.
  declined_at INTEGER,
  -- Set when the sender takes back a request that was declined, without learning that it was.
  withdrawn INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn IN (0, 1)),
  PRIMARY KEY (from_id, to_id),
  CHECK (from_id <> to_id)
) STRICT;
CREATE INDEX friend_requests_by_receiver ON friend_requests (to_id);

-- At most one open invite link per account; a new one replaces it.
CREATE TABLE friend_invites (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
) STRICT;

-- Replacing a result with a better one moves it between the distribution's rows. Only an
-- account's results are ever replaced. Moving a row to another player changes none of these
-- columns, so a merge doesn't fire it.
CREATE TRIGGER daily_results_recount_in_histogram
AFTER UPDATE OF won, extra, away, perfect, hints_used ON daily_results
BEGIN
  UPDATE daily_histogram SET
    results = results - 1,
    results_with_hints = results_with_hints - (OLD.hints_used > 0)
  WHERE trip_number = OLD.trip_number AND scoring_version = OLD.scoring_version
    AND outcome = CASE
      WHEN OLD.perfect = 1 THEN 'Perfekt'
      WHEN OLD.won = 1 THEN '+' || OLD.extra
      WHEN OLD.away >= 3 THEN '3+ ifrån'
      ELSE OLD.away || ' ifrån'
    END;
  INSERT INTO daily_histogram (trip_number, scoring_version, outcome, results, results_with_hints)
  VALUES (
    NEW.trip_number,
    NEW.scoring_version,
    CASE
      WHEN NEW.perfect = 1 THEN 'Perfekt'
      WHEN NEW.won = 1 THEN '+' || NEW.extra
      WHEN NEW.away >= 3 THEN '3+ ifrån'
      ELSE NEW.away || ' ifrån'
    END,
    1,
    NEW.hints_used > 0
  )
  ON CONFLICT (trip_number, scoring_version, outcome) DO UPDATE SET
    results = results + 1,
    results_with_hints = results_with_hints + excluded.results_with_hints;
END;

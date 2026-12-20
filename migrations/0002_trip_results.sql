-- One row per (free-play trip link, scoring version, player): the first result counts. The pool
-- key is the link's payload, decoded and encoded again, so equal links share a pool. Derived
-- values only; the submitted game is thrown away after replay.
CREATE TABLE trip_results (
  pool_key TEXT NOT NULL,
  scoring_version INTEGER NOT NULL,
  player_hash TEXT NOT NULL REFERENCES players (id_hash) ON DELETE CASCADE,
  won INTEGER NOT NULL CHECK (won IN (0, 1)),
  -- Guesses over the trip's distance, for a win.
  extra INTEGER CHECK (extra >= 0),
  -- Distance minus the kommuner on the shortest route found, for a loss.
  away INTEGER CHECK (away >= 1),
  perfect INTEGER NOT NULL CHECK (perfect IN (0, 1)),
  given_up INTEGER NOT NULL CHECK (given_up IN (0, 1)),
  hints_used INTEGER NOT NULL CHECK (hints_used >= 0),
  timeouts INTEGER NOT NULL CHECK (timeouts >= 0),
  score INTEGER NOT NULL,
  -- A tie-breaker win's time, in tenths of a second; NULL for anything else.
  time INTEGER CHECK (time >= 0),
  -- When the server received the result: the order of rows that tie.
  received_at INTEGER NOT NULL,
  PRIMARY KEY (pool_key, scoring_version, player_hash),
  CHECK ((won = 1 AND extra IS NOT NULL AND away IS NULL AND given_up = 0)
    OR (won = 0 AND extra IS NULL AND away IS NOT NULL AND perfect = 0 AND time IS NULL)),
  CHECK (perfect = 0 OR (extra = 0 AND hints_used = 0))
) STRICT;

-- A board in rank order: wins first, then lower score, then shorter time, then first received.
-- Within a pool a time is NULL only beside other NULLs (every row of a mode without time, every
-- loss), so its place among non-NULL times never decides a rank.
CREATE INDEX trip_results_ranked
  ON trip_results (pool_key, scoring_version, won DESC, score, time, received_at);

CREATE INDEX trip_results_by_player ON trip_results (player_hash);

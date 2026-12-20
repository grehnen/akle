-- Migrations only add: each must work with the Worker version already live (ADR 0009).

-- One row per opted-in player, keyed by the SHA-256 hash (lowercase hex) of their player ID.
-- The player ID itself is never stored. Days are UTC calendar dates, YYYY-MM-DD.
CREATE TABLE players (
  id_hash TEXT PRIMARY KEY NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  nickname TEXT
) STRICT;

-- For the daily expiry of players last seen more than 12 months ago.
CREATE INDEX players_by_last_seen ON players (last_seen);

-- One row per (daily trip, scoring version, player): the first result counts. Derived values
-- only; the submitted game is thrown away after replay.
CREATE TABLE daily_results (
  trip_number INTEGER NOT NULL,
  scoring_version INTEGER NOT NULL,
  player_hash TEXT NOT NULL REFERENCES players (id_hash) ON DELETE CASCADE,
  won INTEGER NOT NULL CHECK (won IN (0, 1)),
  -- Guesses over the trip's distance, for a win.
  extra INTEGER CHECK (extra BETWEEN 0 AND 8),
  -- Distance minus the kommuner on the shortest route found, for a loss.
  away INTEGER CHECK (away >= 1),
  perfect INTEGER NOT NULL CHECK (perfect IN (0, 1)),
  hints_used INTEGER NOT NULL CHECK (hints_used >= 0),
  backfilled INTEGER NOT NULL CHECK (backfilled IN (0, 1)),
  received_at INTEGER NOT NULL,
  PRIMARY KEY (trip_number, scoring_version, player_hash),
  CHECK ((won = 1 AND extra IS NOT NULL AND away IS NULL)
    OR (won = 0 AND extra IS NULL AND away IS NOT NULL AND perfect = 0)),
  CHECK (perfect = 0 OR (extra = 0 AND hints_used = 0))
) STRICT;

CREATE INDEX daily_results_by_player ON daily_results (player_hash);

-- Each daily pool's distribution, counted on insert so reads don't grow with the pool. It only
-- adds: deleting a player's rows leaves their results here as anonymous numbers. `outcome` is
-- the distribution row as the app labels it: Perfekt, +0 … +8, 1 ifrån, 2 ifrån, 3+ ifrån.
CREATE TABLE daily_histogram (
  trip_number INTEGER NOT NULL,
  scoring_version INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  results INTEGER NOT NULL,
  results_with_hints INTEGER NOT NULL,
  PRIMARY KEY (trip_number, scoring_version, outcome)
) STRICT;

-- A D1 batch can't branch, so the count follows the insert itself: a duplicate result is never
-- inserted and so never counted.
CREATE TRIGGER daily_results_count_in_histogram
AFTER INSERT ON daily_results
BEGIN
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

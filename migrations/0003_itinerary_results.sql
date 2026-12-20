-- One row per (itinerary link, scoring version, player): the first result counts. The pool key
-- is the link's trips payload, decoded and encoded again; the title is never sent, so links that
-- differ only by title share a pool. Derived values only: the Standing and the trip count.
CREATE TABLE itinerary_results (
  pool_key TEXT NOT NULL,
  scoring_version INTEGER NOT NULL,
  player_hash TEXT NOT NULL REFERENCES players (id_hash) ON DELETE CASCADE,
  trips_won INTEGER NOT NULL CHECK (trips_won >= 0 AND trips_won <= trips),
  trips INTEGER NOT NULL CHECK (trips >= 2),
  -- The trips' summed score.
  score INTEGER NOT NULL,
  -- The tie-breaker trips' summed time in tenths of a second, a lost one counting as 5 minutes;
  -- NULL for an itinerary without a tie-breaker trip.
  tie_breaker_time INTEGER CHECK (tie_breaker_time >= 0),
  -- When the server received the result: the order of rows that tie.
  received_at INTEGER NOT NULL,
  PRIMARY KEY (pool_key, scoring_version, player_hash)
) STRICT;

-- A board in Standing order: more trips won, then lower score, then shorter tie-breaker time,
-- then first received. Within a pool every row has a tie-breaker time or none does, as the pool
-- key fixes the trips' modes.
CREATE INDEX itinerary_results_ranked
  ON itinerary_results (pool_key, scoring_version, trips_won DESC, score, tie_breaker_time,
    received_at);

CREATE INDEX itinerary_results_by_player ON itinerary_results (player_hash);

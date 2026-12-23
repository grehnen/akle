-- A daily trip's board in rank order: wins first, Perfekt ahead of +0 … +8, losses by how many away,
-- then fewer hints, then first received. `extra` is NULL for every loss and `away` for every win, so
-- a NULL never decides a rank.
CREATE INDEX daily_results_ranked
  ON daily_results (trip_number, scoring_version, won DESC, perfect DESC, extra, away, hints_used,
    received_at);

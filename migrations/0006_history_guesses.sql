-- The guesses of an account's finished daily trips, so that its other devices can show the game on
-- the map (ADR 0010). A JSON list of kommun codes, in guess order; NULL for a trip that came without
-- them. An entry still never changes once added.
ALTER TABLE history_entries ADD COLUMN guesses TEXT;

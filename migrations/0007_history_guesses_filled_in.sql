-- A trip can reach an account's history before its guesses do, as when an older app sent it. They are
-- filled in once they come (`storeNewEntries`), which counts as a change, so that every device
-- fetches them. Nothing else in an entry ever changes.
CREATE TRIGGER history_entries_guesses_filled_in AFTER UPDATE OF guesses ON history_entries
BEGIN
  UPDATE accounts SET history_revision = history_revision + 1 WHERE id = NEW.account_id;
END;

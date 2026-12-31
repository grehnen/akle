import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS_DIR = join(import.meta.dir, "../../migrations");
const MIGRATIONS = readdirSync(MIGRATIONS_DIR).sort();
const apply = (sqlite: Database, files: string[]) => {
  for (const file of files) sqlite.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
};

const OLD_TABLES = [
  "players",
  "daily_results",
  "daily_histogram",
  "trip_results",
  "itinerary_results",
];

/** A database as production had it before accounts, holding one player's results of every kind. */
function beforeAccounts() {
  const sqlite = new Database(":memory:", { strict: true });
  sqlite.exec("PRAGMA foreign_keys = ON");
  apply(
    sqlite,
    MIGRATIONS.filter((file) => file < "0005"),
  );
  sqlite.exec(`
    INSERT INTO players VALUES ('p', '2026-12-01', '2026-12-20', 'SnabbÄlg7');
    INSERT INTO players VALUES ('q', '2026-12-01', '2026-12-20', 'SnabbÄlg7');
    INSERT INTO daily_results VALUES (12, 1, 'p', 1, 2, NULL, 0, 1, 0, 1000);
    INSERT INTO daily_results VALUES (12, 1, 'q', 0, NULL, 4, 0, 0, 1, 2000);
    INSERT INTO trip_results VALUES ('t', 1, 'p', 1, 0, NULL, 1, 0, 0, 0, 0, 95, 1000);
    INSERT INTO itinerary_results VALUES ('i', 1, 'p', 2, 3, 4, NULL, 1000);
  `);
  return sqlite;
}

const contents = (sqlite: Database, tables = OLD_TABLES) =>
  tables.map((table) => [
    sqlite
      .query<{ sql: string }, [string]>("SELECT sql FROM sqlite_schema WHERE name = ?")
      .get(table),
    sqlite.query(`SELECT * FROM ${table} ORDER BY 1, 2, 3`).all(),
  ]);

test("the accounts migration leaves every table and row already there as it was", () => {
  const sqlite = beforeAccounts();
  const before = contents(sqlite);

  apply(sqlite, ["0005_accounts.sql"]);

  expect(contents(sqlite)).toEqual(before);
  expect(sqlite.query("PRAGMA foreign_key_check").all()).toEqual([]);
});

test("the Worker live before accounts can still add, rename and delete players", () => {
  const sqlite = beforeAccounts();
  apply(sqlite, ["0005_accounts.sql"]);
  const counts = () =>
    sqlite.query("SELECT outcome, results FROM daily_histogram ORDER BY outcome").all();

  sqlite.exec(`
    INSERT INTO players VALUES ('r', '2026-12-21', '2026-12-21', NULL) ON CONFLICT DO NOTHING;
    INSERT INTO daily_results VALUES (12, 1, 'r', 1, 2, NULL, 0, 0, 0, 3000) ON CONFLICT DO NOTHING;
    INSERT INTO daily_results VALUES (12, 1, 'r', 1, 0, NULL, 1, 0, 0, 4000) ON CONFLICT DO NOTHING;
    UPDATE players SET nickname = 'Ada', last_seen = '2026-12-22' WHERE id_hash = 'r';
    DELETE FROM players WHERE id_hash = 'p';
  `);

  expect(counts()).toEqual([
    { outcome: "+2", results: 2 },
    { outcome: "3+ ifrån", results: 1 },
  ]);
  expect(sqlite.query("SELECT player_hash FROM daily_results ORDER BY 1").all()).toEqual([
    { player_hash: "q" },
    { player_hash: "r" },
  ]);
});

/** A database as production had it before profiles, with two accounts that are friends. */
function beforeProfiles() {
  const sqlite = beforeAccounts();
  apply(
    sqlite,
    MIGRATIONS.filter((file) => file >= "0005" && file < "0008"),
  );
  sqlite.exec(`
    INSERT INTO accounts VALUES ('a', 'p', 'mail-a', 'ada', '2026-12-20', 0, 1000);
    INSERT INTO accounts VALUES ('b', 'q', 'mail-b', 'bo', '2026-12-20', 0, 1000);
    INSERT INTO friendships VALUES ('a', 'b', 2000), ('b', 'a', 2000);
    INSERT INTO history_entries (account_id, trip_number, emoji_line, hints_used, won, extra, perfect)
      VALUES ('a', 12, '✅✅✅✅', 0, 1, 0, 1);
  `);
  return sqlite;
}

const PROFILES = "0008_profile_visibility.sql";

test("the profiles migration leaves what is there as it was, and no account counts as asked", () => {
  const sqlite = beforeProfiles();
  const tables = [...OLD_TABLES, "accounts", "friendships", "history_entries"];
  const before = contents(sqlite, tables);

  apply(sqlite, [PROFILES]);

  expect(contents(sqlite, tables)).toEqual(before);
  expect(sqlite.query("SELECT * FROM profile_visibility").all()).toEqual([]);
});

test("a profile choice takes only the three levels, and goes with its account", () => {
  const sqlite = beforeProfiles();
  apply(sqlite, [PROFILES]);
  const choose = (streak: string) =>
    sqlite.exec(
      `INSERT INTO profile_visibility VALUES ('a', '${streak}', 'friends', 'nobody', 3000)`,
    );

  expect(() => choose("everyone")).toThrow("CHECK constraint failed");
  choose("anyone");
  sqlite.exec("DELETE FROM players WHERE id_hash = 'p'");

  expect(sqlite.query("SELECT * FROM profile_visibility").all()).toEqual([]);
});

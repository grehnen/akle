import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dailyOutcome, type PlacedDailyResult } from "../api/dailyOutcome";
import { migratedD1 } from "../testSupport/sqliteD1";

const RUNBOOK = readFileSync(join(import.meta.dir, "../../docs/runbook.md"), "utf8");

/** Every kind of daily result the table accepts, one trip each. */
const RESULTS: PlacedDailyResult[] = [
  { won: true, perfect: true, extra: 0 },
  ...Array.from({ length: 9 }, (_, extra) => ({ won: true, perfect: false, extra })),
  ...[1, 2, 3, 4, 7].map((away) => ({ won: false, perfect: false, away })),
];

/** A result's won, extra, away and perfect columns. */
const storedColumns = (result: PlacedDailyResult) =>
  [result.won ? 1 : 0, result.extra ?? null, result.away ?? null, result.perfect ? 1 : 0] as const;

/** A database holding `results`, the one at index i on trip i + 1. */
function withResults(results = RESULTS) {
  const { sqlite } = migratedD1();
  sqlite.exec("INSERT INTO players VALUES ('p', '2026-12-20', '2026-12-20', NULL)");
  results.forEach((result, index) =>
    sqlite
      .query(
        `INSERT INTO daily_results (trip_number, scoring_version, player_hash, won, extra, away,
           perfect, hints_used, backfilled, received_at)
         VALUES (?1, 1, 'p', ?2, ?3, ?4, ?5, 0, 0, 0)`,
      )
      .run(index + 1, ...storedColumns(result)),
  );
  return sqlite;
}

const expected = RESULTS.map((result, index) => ({
  trip_number: index + 1,
  outcome: dailyOutcome(result),
}));

describe("the distribution row labels in SQL", () => {
  test("the histogram trigger labels each result as the app does", () => {
    const sqlite = withResults();
    const rows = sqlite
      .query("SELECT trip_number, outcome FROM daily_histogram ORDER BY trip_number")
      .all();
    expect(rows).toEqual(expected);
  });

  test("the trigger for a replaced result moves its count to the row the app gives it", () => {
    for (const from of RESULTS) {
      for (const to of RESULTS) {
        const sqlite = withResults([from]);
        sqlite
          .query(
            `UPDATE daily_results SET won = ?1, extra = ?2, away = ?3, perfect = ?4, hints_used = ?5
             WHERE trip_number = 1`,
          )
          .run(...storedColumns(to), to.perfect ? 0 : 2);
        const rows = sqlite
          .query(
            "SELECT outcome, results, results_with_hints FROM daily_histogram WHERE results > 0",
          )
          .all();
        expect(rows).toEqual([
          { outcome: dailyOutcome(to), results: 1, results_with_hints: to.perfect ? 0 : 1 },
        ]);
      }
    }
  });

  test("the runbook's subtraction labels each result as the app does", () => {
    const cases = RUNBOOK.match(/CASE\n[\s\S]*?END/g) ?? [];
    expect(cases).toHaveLength(1);
    const sqlite = withResults();
    const rows = sqlite
      .query(`SELECT trip_number, ${cases[0]} AS outcome FROM daily_results ORDER BY trip_number`)
      .all();
    expect(rows).toEqual(expected);
  });
});

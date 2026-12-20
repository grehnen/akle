import { DAILY_OUTCOMES, type DailyPool } from "../api/contract";
import type { D1Database } from "./d1";
import { SCORING_VERSION } from "./scoringVersion";

const WINNING_OUTCOMES: ReadonlySet<string> = new Set(
  DAILY_OUTCOMES.filter((outcome) => !outcome.endsWith("ifrån")),
);

/** A daily trip's pool, read from its pre-counted histogram so the cost doesn't grow with it. */
export async function readDailyPool(db: D1Database, tripNumber: number): Promise<DailyPool> {
  const { results: counted } = await db
    .prepare(
      `SELECT outcome, results, results_with_hints AS withHints FROM daily_histogram
       WHERE trip_number = ?1 AND scoring_version = ?2`,
    )
    .bind(tripNumber, SCORING_VERSION)
    .all<{ outcome: string; results: number; withHints: number }>();
  const byOutcome = new Map(counted.map((row) => [row.outcome, row]));
  const rows = DAILY_OUTCOMES.map((outcome) => ({
    outcome,
    results: byOutcome.get(outcome)?.results ?? 0,
    withHints: byOutcome.get(outcome)?.withHints ?? 0,
  }));
  const sum = (selected: typeof rows) => selected.reduce((total, row) => total + row.results, 0);
  return {
    players: sum(rows),
    wins: sum(rows.filter((row) => WINNING_OUTCOMES.has(row.outcome))),
    rows,
  };
}

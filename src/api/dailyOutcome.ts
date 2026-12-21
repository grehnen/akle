import { guessLimit } from "../engine/guessLimit";
import { DAILY_OUTCOMES, type DailyOutcome, type DailyPool } from "./contract";

/** Losses this many away or more share the last loss row. */
const FARTHEST_AWAY_ROW = 3;

/** What places a finished daily trip in its distribution row. */
export type PlacedDailyResult = {
  won: boolean;
  perfect: boolean;
  /** Guesses over the distance, for a win. */
  extra?: number;
  /** Kommuner still missing from the cheapest route, for a loss. */
  away?: number;
};

/**
 * The distribution row a finished daily trip lands in: Perfekt, +0 … +8, 1 ifrån, 2 ifrån or 3+
 * ifrån. The one source of these labels: the histogram trigger in
 * `migrations/0001_players_and_daily_results.sql` and the runbook's subtraction repeat it in SQL,
 * and `src/server/dailyOutcomeSql.test.ts` checks that
 * they agree.
 */
export function dailyOutcome({ won, perfect, extra, away }: PlacedDailyResult): DailyOutcome {
  if (perfect) return "Perfekt";
  if (won) return `+${extra ?? 0}` as DailyOutcome;
  return (
    (away ?? 1) >= FARTHEST_AWAY_ROW ? `${FARTHEST_AWAY_ROW}+ ifrån` : `${away ?? 1} ifrån`
  ) as DailyOutcome;
}

const LOSSES: ReadonlySet<DailyOutcome> = new Set(
  DAILY_OUTCOMES.filter((outcome) => outcome.endsWith("ifrån")),
);

/** Whether a distribution row holds losses. */
export const isLoss = (outcome: DailyOutcome): boolean => LOSSES.has(outcome);

/**
 * The outcomes a daily trip of `distance` can have: wins up to the guesses its guess limit leaves
 * over the distance, and losses no farther away than the distance.
 */
export function possibleOutcomes(distance: number): DailyOutcome[] {
  const mostExtra = guessLimit(distance) - distance;
  return DAILY_OUTCOMES.filter((outcome) => {
    if (outcome === "Perfekt") return true;
    if (outcome.startsWith("+")) return Number(outcome.slice(1)) <= mostExtra;
    return Number.parseInt(outcome, 10) <= distance;
  });
}

/**
 * A pool's rows its trip can have, by its distance; every row when the distance isn't known. A row
 * holding results always stays, so no counted result is ever hidden.
 */
export function possibleRows(pool: DailyPool): DailyPool["rows"] {
  if (pool.distance === undefined) return pool.rows;
  const possible = new Set(possibleOutcomes(pool.distance));
  return pool.rows.filter((row) => possible.has(row.outcome) || row.results > 0);
}

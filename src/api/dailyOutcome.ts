import { DAILY_OUTCOMES, type DailyOutcome } from "./contract";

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

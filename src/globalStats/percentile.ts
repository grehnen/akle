import { DAILY_OUTCOMES, type DailyOutcome, type DailyPool } from "../api/contract";

/** Below this many players a pool shows no topp X %, as it would mislead. */
export const MIN_PLAYERS_FOR_PERCENTILE = 10;

const isLoss = (outcome: DailyOutcome) => outcome.endsWith("ifrån");

/**
 * A result's topp X % in a daily pool: the share of its players whose result is as good or
 * better, ties counted with the player and rounded up. Perfekt ranks first, then +0 … +8. A loss
 * has none, and neither does a pool of fewer than `MIN_PLAYERS_FOR_PERCENTILE` players.
 */
export function poolPercentile(pool: DailyPool, outcome: DailyOutcome): number | undefined {
  if (isLoss(outcome) || pool.players < MIN_PLAYERS_FOR_PERCENTILE) return undefined;
  const rank = DAILY_OUTCOMES.indexOf(outcome);
  const asGoodOrBetter = pool.rows
    .filter((row) => DAILY_OUTCOMES.indexOf(row.outcome) <= rank)
    .reduce((total, row) => total + row.results, 0);
  return Math.min(100, Math.ceil((100 * asGoodOrBetter) / pool.players));
}

import type { ItineraryPool, TripOutcome } from "../api/contract";
import { isLoss } from "../api/dailyOutcome";

/** One column of a pool's chart. */
export type PoolColumn = {
  id: string;
  /** What a screen reader calls the column, such as `1 ifrån`. */
  name: string;
  /** What the column reads under the X-axis. */
  label: string;
  /** Picks the column's colour when it's the player's own. */
  kind: "perfect" | "win" | "loss";
  results: number;
  withHints: number;
};

/** A pool's columns, best first, and a label under the X-axis for those from index `from` on. */
export type PoolColumns = { columns: PoolColumn[]; group?: { from: number; label: string } };

/** A trip's outcomes as columns, Perfekt to 3+; losses drop _ifrån_, which their group says once. */
export function outcomeColumns(
  rows: readonly { outcome: TripOutcome; results: number; withHints: number }[],
): PoolColumns {
  const firstLoss = rows.findIndex((row) => isLoss(row.outcome));
  return {
    columns: rows.map(({ outcome, results, withHints }) => ({
      id: outcome,
      name: outcome,
      label: outcomeLabel(outcome),
      kind: outcomeKind(outcome),
      results,
      withHints,
    })),
    ...(firstLoss !== -1 && { group: { from: firstLoss, label: "ifrån" } }),
  };
}

function outcomeLabel(outcome: TripOutcome): string {
  return outcome === "+9 eller mer" ? "9+" : outcome.replace(" ifrån", "");
}

function outcomeKind(outcome: TripOutcome): PoolColumn["kind"] {
  if (outcome === "Perfekt") return "perfect";
  return isLoss(outcome) ? "loss" : "win";
}

/** An itinerary's pool as a column per number of trips won, from all of them down to none. */
export function tripsWonColumns({ rows, trips }: ItineraryPool): PoolColumns {
  return {
    columns: rows.map(({ tripsWon, results }) => ({
      id: String(tripsWon),
      name: `${tripsWon} av ${trips} resor vunna`,
      label: String(tripsWon),
      kind: tripsWon === 0 ? "loss" : "win",
      results,
      withHints: 0,
    })),
    group: { from: 0, label: "vunna resor" },
  };
}

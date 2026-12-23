import { type ItineraryPool, TRIP_OUTCOMES, type TripPool } from "../api/contract";
import { isLoss, tripOutcome } from "../api/dailyOutcome";
import type { D1Database } from "./d1";
import type { ItineraryLink } from "./itineraryResult";
import type { Player } from "./player";
import { SCORING_VERSION } from "./scoringVersion";
import type { TripLink } from "./tripResult";

const sumOf = (rows: { results: number }[]) => rows.reduce((total, row) => total + row.results, 0);

/**
 * How a free-play trip link's results spread, and the row holding the caller's own. Counted as it's
 * read: a link's pool is small, and unlike a daily trip's it follows its players as they leave.
 */
export async function readTripPool(
  db: D1Database,
  { poolKey }: TripLink,
  player: Player | undefined,
): Promise<TripPool> {
  const { results: counted } = await db
    .prepare(
      `SELECT won, perfect, extra, away, COUNT(*) AS results, SUM(hints_used > 0) AS withHints,
         MAX(player_hash IS ?3) AS own
       FROM trip_results WHERE pool_key = ?1 AND scoring_version = ?2
       GROUP BY won, perfect, extra, away`,
    )
    .bind(poolKey, SCORING_VERSION, player?.idHash ?? null)
    .all<{
      won: number;
      perfect: number;
      extra: number | null;
      away: number | null;
      results: number;
      withHints: number;
      own: number;
    }>();
  const placed = counted.map(({ won, perfect, extra, away, ...counts }) => ({
    ...counts,
    outcome: tripOutcome({
      won: won === 1,
      perfect: perfect === 1,
      extra: extra ?? undefined,
      away: away ?? undefined,
    }),
  }));
  const rows = TRIP_OUTCOMES.map((outcome) => {
    const inRow = placed.filter((group) => group.outcome === outcome);
    return {
      outcome,
      results: sumOf(inRow),
      withHints: inRow.reduce((total, group) => total + group.withHints, 0),
    };
  });
  return {
    players: sumOf(rows),
    wins: sumOf(rows.filter((row) => !isLoss(row.outcome))),
    rows,
    own: placed.find((group) => group.own === 1)?.outcome ?? null,
  };
}

/** How many trips an itinerary link's players won, and how many the caller did. */
export async function readItineraryPool(
  db: D1Database,
  { poolKey, trips }: ItineraryLink,
  player: Player | undefined,
): Promise<ItineraryPool> {
  const { results: counted } = await db
    .prepare(
      `SELECT trips_won AS tripsWon, COUNT(*) AS results, MAX(player_hash IS ?3) AS own
       FROM itinerary_results WHERE pool_key = ?1 AND scoring_version = ?2
       GROUP BY trips_won`,
    )
    .bind(poolKey, SCORING_VERSION, player?.idHash ?? null)
    .all<{ tripsWon: number; results: number; own: number }>();
  const rows = Array.from({ length: trips.length + 1 }, (_, lost) => {
    const tripsWon = trips.length - lost;
    return {
      tripsWon,
      results: counted.find((group) => group.tripsWon === tripsWon)?.results ?? 0,
    };
  });
  return {
    players: sumOf(rows),
    trips: trips.length,
    rows,
    own: counted.find((group) => group.own === 1)?.tripsWon ?? null,
  };
}

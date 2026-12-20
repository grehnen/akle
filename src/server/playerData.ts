import type { PlayerExport } from "../api/contract";
import type { D1Database } from "./d1";
import type { Player } from "./player";

type Row = Record<string, unknown>;

const flag = (value: unknown) => value === 1;
const receivedTime = (value: unknown) => new Date(Number(value)).toISOString();

/** Everything stored under the player's ID hash: their `players` row and every result row. */
export async function exportPlayer(db: D1Database, player: Player): Promise<PlayerExport> {
  const [players, daily, trips, itineraries] = await db.batch<Row>(
    [
      "SELECT * FROM players WHERE id_hash = ?1",
      "SELECT * FROM daily_results WHERE player_hash = ?1 ORDER BY trip_number, scoring_version",
      "SELECT * FROM trip_results WHERE player_hash = ?1 ORDER BY received_at, pool_key",
      "SELECT * FROM itinerary_results WHERE player_hash = ?1 ORDER BY received_at, pool_key",
    ].map((query) => db.prepare(query).bind(player.idHash)),
  );
  const stored = players!.results[0];
  return {
    player: stored
      ? {
          idHash: String(stored.id_hash),
          firstSeen: String(stored.first_seen),
          lastSeen: String(stored.last_seen),
          nickname: (stored.nickname as string | null) ?? null,
        }
      : null,
    dailyResults: daily!.results.map((row) => ({
      trip: Number(row.trip_number),
      scoringVersion: Number(row.scoring_version),
      won: flag(row.won),
      extra: row.extra as number | null,
      away: row.away as number | null,
      perfect: flag(row.perfect),
      hintsUsed: Number(row.hints_used),
      backfilled: flag(row.backfilled),
      receivedAt: receivedTime(row.received_at),
    })),
    tripResults: trips!.results.map((row) => ({
      pool: String(row.pool_key),
      scoringVersion: Number(row.scoring_version),
      won: flag(row.won),
      extra: row.extra as number | null,
      away: row.away as number | null,
      perfect: flag(row.perfect),
      givenUp: flag(row.given_up),
      hintsUsed: Number(row.hints_used),
      timeouts: Number(row.timeouts),
      score: Number(row.score),
      time: row.time as number | null,
      receivedAt: receivedTime(row.received_at),
    })),
    itineraryResults: itineraries!.results.map((row) => ({
      pool: String(row.pool_key),
      scoringVersion: Number(row.scoring_version),
      tripsWon: Number(row.trips_won),
      trips: Number(row.trips),
      score: Number(row.score),
      tieBreakerTime: row.tie_breaker_time as number | null,
      receivedAt: receivedTime(row.received_at),
    })),
  };
}

/**
 * Erases the player: every result row and their `players` row, in one transaction. The daily
 * histogram only adds, so their daily results stay in its counts as anonymous numbers.
 */
export async function deletePlayer(db: D1Database, player: Player): Promise<void> {
  await deletePlayersWhere(db, "id_hash = ?1", player.idHash);
}

/**
 * Expires every player last seen before `day` (YYYY-MM-DD), erasing them as `deletePlayer`
 * does: their result rows and `players` rows go, their daily counts stay.
 */
export async function deletePlayersLastSeenBefore(db: D1Database, day: string): Promise<void> {
  await deletePlayersWhere(db, "last_seen < ?1", day);
}

/** Deletes the `players` rows matching `condition` (bound to `value`) and all their results. */
async function deletePlayersWhere(db: D1Database, condition: string, value: string) {
  const players = `SELECT id_hash FROM players WHERE ${condition}`;
  await db.batch(
    [
      `DELETE FROM daily_results WHERE player_hash IN (${players})`,
      `DELETE FROM trip_results WHERE player_hash IN (${players})`,
      `DELETE FROM itinerary_results WHERE player_hash IN (${players})`,
      `DELETE FROM players WHERE ${condition}`,
    ].map((query) => db.prepare(query).bind(value)),
  );
}

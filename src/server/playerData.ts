import type { PlayerExport } from "../api/contract";
import type { D1Database, D1PreparedStatement } from "./d1";
import { ITINERARY_BOARD } from "./itineraryResult";
import { type BoardTable, storedFields } from "./leaderboard";
import type { ExpiryCutoffs, Player } from "./player";
import { TRIP_BOARD } from "./tripResult";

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
          nickname: typeof stored.nickname === "string" ? stored.nickname : null,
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
    tripResults: trips!.results.map((row) => boardResult(TRIP_BOARD, row)),
    itineraryResults: itineraries!.results.map((row) => boardResult(ITINERARY_BOARD, row)),
  };
}

/** A trip or itinerary result row as exported: its pool, its fields and when it came. */
const boardResult = <Fields>(board: BoardTable<Fields>, row: Row) => ({
  pool: String(row.pool_key),
  scoringVersion: Number(row.scoring_version),
  ...storedFields(board, row),
  receivedAt: receivedTime(row.received_at),
});

/**
 * Erases the player: every result row and their `players` row, in one transaction. The daily
 * histogram only adds, so their daily results stay in its counts as anonymous numbers.
 */
export async function deletePlayer(db: D1Database, player: Player): Promise<void> {
  await db.batch(playerDeletion(db, player));
}

/** The statements of `deletePlayer`, for a batch that deletes more. */
export const playerDeletion = (db: D1Database, player: Player): D1PreparedStatement[] =>
  deletePlayersWhere(db, "id_hash = ?1", player.idHash);

/**
 * Expires every player last seen before their cutoff, erasing them as `deletePlayer` does: their
 * result rows and `players` rows go, their daily counts stay.
 */
export async function deleteExpiredPlayers(db: D1Database, cutoffs: ExpiryCutoffs): Promise<void> {
  // The first comparison finds the rows by index; the rest only narrows them down.
  const expired = `last_seen < ?1 AND (
    last_seen < ?2 OR NOT EXISTS (SELECT 1 FROM accounts WHERE player_hash = players.id_hash)
  )`;
  await db.batch(deletePlayersWhere(db, expired, cutoffs.withoutAccount, cutoffs.withAccount));
}

/** Deletes the `players` rows matching `condition` (bound to `values`) and all their results. */
function deletePlayersWhere(db: D1Database, condition: string, ...values: string[]) {
  const players = `SELECT id_hash FROM players WHERE ${condition}`;
  return [
    `DELETE FROM daily_results WHERE player_hash IN (${players})`,
    `DELETE FROM trip_results WHERE player_hash IN (${players})`,
    `DELETE FROM itinerary_results WHERE player_hash IN (${players})`,
    `DELETE FROM players WHERE ${condition}`,
  ].map((query) => db.prepare(query).bind(...values));
}

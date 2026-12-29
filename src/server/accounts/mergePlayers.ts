import type { D1Database } from "../d1";
import { DAILY_BOARD } from "../dailyResult";
import { ITINERARY_BOARD } from "../itineraryResult";
import { type BoardTable, poolColumnOf } from "../leaderboard";
import type { Player } from "../player";
import { SCORING_VERSION } from "../scoringVersion";
import { TRIP_BOARD } from "../tripResult";
import { mayBeSameGame } from "./historyEntries";

/**
 * The player being merged, as long as this account has it. Every statement goes by this, as a
 * batch can't branch: when another account has the player, it is NULL and nothing matches.
 */
const MERGED =
  "(SELECT player_hash FROM claimed_players WHERE player_hash = ?1 AND account_id = ?2)";
/** The account's own player. */
const OWNER = "(SELECT player_hash FROM accounts WHERE id = ?2)";

/** A daily result's distribution row, labelled as `dailyOutcome` and the histogram's trigger do. */
const outcomeOf = (row: string) => `CASE
  WHEN ${row}.perfect = 1 THEN 'Perfekt'
  WHEN ${row}.won = 1 THEN '+' || ${row}.extra
  WHEN ${row}.away >= 3 THEN '3+ ifrån'
  ELSE ${row}.away || ' ifrån'
END`;

/**
 * Merges a device's player into an account: its results count for the account in every pool where
 * the account has none, the player itself is deleted, and its ID stands for nobody from then on.
 * Merging it again changes nothing. Answers false, with nothing changed, when another account
 * already has the player; fails when the account is gone.
 */
export async function mergePlayer(
  db: D1Database,
  merged: Player,
  accountId: string,
): Promise<boolean> {
  const statements = [
    "INSERT INTO claimed_players (player_hash, account_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING",
    UNCOUNT_SHARED_DAILY_TRIPS,
    ...mergeResults(DAILY_BOARD, HAS_OWN_DAILY),
    ...mergeResults(TRIP_BOARD),
    ...mergeResults(ITINERARY_BOARD),
    `UPDATE players SET first_seen = merged.first_seen FROM players AS merged
     WHERE players.id_hash = ${OWNER} AND merged.id_hash = ${MERGED}
       AND merged.first_seen < players.first_seen`,
    `DELETE FROM players WHERE id_hash = ${MERGED}`,
    "SELECT 1 FROM claimed_players WHERE player_hash = ?1 AND account_id = ?2",
  ];
  const outcomes = await db.batch(
    statements.map((statement) => db.prepare(statement).bind(merged.idHash, accountId)),
  );
  return outcomes.at(-1)!.results.length > 0;
}

/** Whether the account has a result of its own in the pool of the merged player's row `theirs`. */
const hasOwn = <Fields>(board: BoardTable<Fields>) => `EXISTS (
  SELECT 1 FROM ${board.table} AS mine WHERE mine.player_hash = ${OWNER}
    AND mine.${poolColumnOf(board)} = theirs.${poolColumnOf(board)}
    AND mine.scoring_version = theirs.scoring_version
)`;

/**
 * As `hasOwn`, for a daily trip, or whether the account's history has another game of it: that one
 * may be yet to count, or count for another account it was merged from. Results under an older
 * scoring version are on no board, and their outcomes may differ by the rules alone.
 */
const HAS_OWN_DAILY = `(${hasOwn(DAILY_BOARD)} OR EXISTS (
  SELECT 1 FROM history_entries AS entry WHERE entry.account_id = ?2
    AND entry.trip_number = theirs.trip_number AND theirs.scoring_version = ${SCORING_VERSION}
    AND NOT ${mayBeSameGame("theirs", (column) => `entry.${column}`)}
))`;

/** Moves one table's results, but for those in pools where the account has its own. */
function mergeResults<Fields>(board: BoardTable<Fields>, accountHasOwn = hasOwn(board)): string[] {
  const { table } = board;
  return [
    `DELETE FROM ${table} AS theirs WHERE theirs.player_hash = ${MERGED} AND ${accountHasOwn}`,
    `UPDATE ${table} SET player_hash = ${OWNER} WHERE player_hash = ${MERGED}`,
  ];
}

/**
 * Two players who are now one count once, so the merged player's result leaves the distribution
 * for every daily trip the account has its own of. Results that only change owner stay counted
 * where they are.
 */
const UNCOUNT_SHARED_DAILY_TRIPS = `UPDATE daily_histogram SET
    results = results - 1,
    results_with_hints = results_with_hints - (theirs.hints_used > 0)
  FROM daily_results AS theirs
  WHERE theirs.player_hash = ${MERGED} AND ${HAS_OWN_DAILY}
    AND daily_histogram.trip_number = theirs.trip_number
    AND daily_histogram.scoring_version = theirs.scoring_version
    AND daily_histogram.outcome = ${outcomeOf("theirs")}`;

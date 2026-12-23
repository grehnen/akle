import type { D1Database } from "../d1";
import { DAILY_BOARD } from "../dailyResult";
import { ITINERARY_BOARD } from "../itineraryResult";
import { type BoardTable, meritsOf, poolColumnOf, ranksAhead, resultColumns } from "../leaderboard";
import type { Player } from "../player";
import { TRIP_BOARD } from "../tripResult";

/**
 * The player being merged, as long as this account has it. Every statement goes by this, as a
 * batch can't branch: when another account has the player, it is NULL and nothing matches.
 */
const MERGED =
  "(SELECT player_hash FROM claimed_players WHERE player_hash = ?1 AND account_id = ?2)";
/** The account's own player. */
const OWNER = "(SELECT player_hash FROM accounts WHERE id = ?2)";

/** A daily result's distribution row, labelled as `dailyOutcome` and the histogram's triggers do. */
const outcomeOf = (row: string) => `CASE
  WHEN ${row}.perfect = 1 THEN 'Perfekt'
  WHEN ${row}.won = 1 THEN '+' || ${row}.extra
  WHEN ${row}.away >= 3 THEN '3+ ifrån'
  ELSE ${row}.away || ' ifrån'
END`;

/**
 * Merges a device's player into an account: the better result counts in every pool, the player
 * itself is deleted, and its ID stands for nobody from then on. Merging it again changes nothing.
 * Answers false, with nothing changed, when another account already has the player; fails when the
 * account is gone.
 */
export async function mergePlayer(
  db: D1Database,
  merged: Player,
  accountId: string,
): Promise<boolean> {
  const statements = [
    "INSERT INTO claimed_players (player_hash, account_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING",
    ...mergeResults(DAILY_BOARD, [UNCOUNT_SHARED_DAILY_TRIPS]),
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

/** Pairs the merged player's row `theirs` with the account's row `mine` for the same pool. */
const samePool = <Fields>(board: BoardTable<Fields>) =>
  `theirs.player_hash = ${MERGED} AND mine.player_hash = ${OWNER}
   AND theirs.${poolColumnOf(board)} = mine.${poolColumnOf(board)}
   AND theirs.scoring_version = mine.scoring_version`;

/**
 * Moves one table's results. Where both have one, the account's row takes the better result, or
 * the earlier of two equal; `beforeDelete` then sees both rows before the other one goes.
 */
function mergeResults<Fields>(board: BoardTable<Fields>, beforeDelete: string[] = []): string[] {
  const { table } = board;
  const taken = resultColumns(board).map((column) => `${column} = theirs.${column}`);
  const ranked = [...meritsOf(board), { column: "received_at", direction: "ASC" as const }];
  return [
    `UPDATE ${table} AS mine SET ${taken.join(", ")} FROM ${table} AS theirs
     WHERE ${samePool(board)} AND ${ranksAhead(ranked, "theirs", "mine")}`,
    ...beforeDelete,
    `DELETE FROM ${table} AS theirs WHERE theirs.player_hash = ${MERGED} AND EXISTS (
       SELECT 1 FROM ${table} AS mine WHERE ${samePool(board)}
     )`,
    `UPDATE ${table} SET player_hash = ${OWNER} WHERE player_hash = ${MERGED}`,
  ];
}

/**
 * Two players who are now one count once, so the merged player's result leaves the distribution
 * for every daily trip both have. The trigger has already moved the account's own count if it took
 * that result, and results that only change owner stay counted where they are.
 */
const UNCOUNT_SHARED_DAILY_TRIPS = `UPDATE daily_histogram SET
    results = results - 1,
    results_with_hints = results_with_hints - (theirs.hints_used > 0)
  FROM daily_results AS theirs JOIN daily_results AS mine ON ${samePool(DAILY_BOARD)}
  WHERE daily_histogram.trip_number = theirs.trip_number
    AND daily_histogram.scoring_version = theirs.scoring_version
    AND daily_histogram.outcome = ${outcomeOf("theirs")}`;

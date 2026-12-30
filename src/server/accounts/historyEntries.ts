import type { SyncedHistoryEntry } from "../../api/accountContract";
import { type DailyResult, deriveBackfilledDaily, plausibleGuesses } from "../dailyResult";
import type { D1Database, D1PreparedStatement } from "../d1";
import type { GameData } from "../gameData";
import { SCORING_VERSION } from "../scoringVersion";

/** What a device sent, checked: the entries that can be stored, and the trips refused. */
export interface CheckedEntries {
  results: DailyResult[];
  rejected: number[];
}

/**
 * Checks each sent entry on its own, and works out its outcome from the trip's distance. One that
 * can't have been played is refused by its trip; one without even a trip number is only skipped, as
 * there is nothing to call it by.
 */
export async function checkEntries(
  data: GameData,
  receivedAt: number,
  sent: readonly unknown[],
): Promise<CheckedEntries> {
  const results: DailyResult[] = [];
  const rejected = new Set<number>();
  for (const entry of sent) {
    const { trip, emojiLine, hints, guesses } = (entry ?? {}) as Record<string, unknown>;
    if (typeof trip !== "number" || !Number.isFinite(trip)) continue;
    const result =
      Number.isInteger(trip) && typeof emojiLine === "string" && typeof hints === "number"
        ? await deriveBackfilledDaily(data, receivedAt, trip, emojiLine, hints)
        : undefined;
    if (!result) {
      rejected.add(trip);
      continue;
    }
    results.push({ ...result, guesses: await plausibleGuesses(data, result, guesses) });
  }
  return { results, rejected: [...rejected] };
}

/**
 * The SQL condition that a counted daily result may be of the same game as a history entry, whose
 * columns `entry` gives: a result keeps no emoji line to know it by. Before accounts, one sent
 * afterwards could count as Perfekt by mistake.
 */
export const mayBeSameGame = (result: string, entry: (column: string) => string) =>
  `(${result}.won = ${entry("won")} AND ${result}.extra IS ${entry("extra")}
    AND ${result}.away IS ${entry("away")} AND ${result}.hints_used = ${entry("hints_used")}
    AND (${result}.perfect = ${entry("perfect")}
      OR (${result}.backfilled = 1 AND ${result}.perfect = 1)))`;

/**
 * Stores each daily trip the account's history lacks, fills in the guesses of one that came without
 * them, and returns a row for each it stored or filled in, which each add one to the revision. One
 * whose counted result is of another game, from a player merged before its history came, is left
 * out until that game's own entry comes. It is one statement however many trips there are, and
 * running it again changes nothing.
 */
export function storeNewEntries(
  db: D1Database,
  accountId: string,
  results: readonly DailyResult[],
): D1PreparedStatement {
  const rows = results.map((result) => ({
    trip_number: result.trip,
    emoji_line: result.emojiLine,
    hints_used: result.hintsUsed,
    won: result.won ? 1 : 0,
    extra: result.extra ?? null,
    away: result.away ?? null,
    perfect: result.perfect ? 1 : 0,
    guesses: result.guesses ? JSON.stringify(result.guesses) : null,
  }));
  return db
    .prepare(
      `INSERT INTO history_entries
         (account_id, trip_number, emoji_line, hints_used, won, extra, away, perfect, guesses)
       SELECT ?1, value ->> 'trip_number', value ->> 'emoji_line', value ->> 'hints_used',
         value ->> 'won', value ->> 'extra', value ->> 'away', value ->> 'perfect',
         value ->> 'guesses'
       FROM json_each(?2) AS sent WHERE NOT EXISTS (
         SELECT 1 FROM daily_results AS counted
         WHERE counted.player_hash = (SELECT player_hash FROM accounts WHERE id = ?1)
           AND counted.trip_number = sent.value ->> 'trip_number'
           AND counted.scoring_version = ${SCORING_VERSION}
           AND NOT ${mayBeSameGame("counted", (column) => `(sent.value ->> '${column}')`)}
       )
       ON CONFLICT (account_id, trip_number) DO UPDATE SET guesses = excluded.guesses
         WHERE history_entries.guesses IS NULL AND excluded.guesses IS NOT NULL
           AND history_entries.emoji_line = excluded.emoji_line
           AND history_entries.hints_used = excluded.hints_used
       RETURNING trip_number`,
    )
    .bind(accountId, JSON.stringify(rows));
}

/** The account's history revision, as `revision`; no row once the account is deleted. */
export const readRevision = (db: D1Database, accountId: string): D1PreparedStatement =>
  db.prepare("SELECT history_revision AS revision FROM accounts WHERE id = ?1").bind(accountId);

/** An entry's `guesses` from its column; nothing for a trip that came without them. */
export const storedGuesses = (column: unknown): { guesses?: string[] } =>
  typeof column === "string" ? { guesses: JSON.parse(column) as string[] } : {};

/** The account's whole history and the revision it is, or undefined once the account is deleted. */
export async function readHistoryEntries(
  db: D1Database,
  accountId: string,
): Promise<{ revision: number; entries: SyncedHistoryEntry[] } | undefined> {
  const [account, stored] = await db.batch([
    readRevision(db, accountId),
    db
      .prepare(
        `SELECT trip_number, emoji_line, hints_used, won, extra, perfect, guesses
         FROM history_entries WHERE account_id = ?1 ORDER BY trip_number`,
      )
      .bind(accountId),
  ]);
  const revision = account!.results[0]?.revision;
  if (revision === undefined) return undefined;
  return {
    revision: Number(revision),
    entries: stored!.results.map((row) => ({
      trip: Number(row.trip_number),
      emojiLine: String(row.emoji_line),
      hints: Number(row.hints_used),
      won: row.won === 1,
      extra: row.extra === null ? null : Number(row.extra),
      perfect: row.perfect === 1,
      ...storedGuesses(row.guesses),
    })),
  };
}

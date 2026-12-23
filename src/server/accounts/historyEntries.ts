import type { SyncedHistoryEntry } from "../../api/accountContract";
import { deriveBackfilledDaily } from "../dailyResult";
import type { D1Database, D1PreparedStatement } from "../d1";
import type { GameData } from "../gameData";

/** A finished daily trip as `history_entries` stores it. */
type HistoryRow = {
  trip: number;
  emojiLine: string;
  hints: number;
  won: 0 | 1;
  extra: number | null;
  away: number | null;
  perfect: 0 | 1;
};

/** What a device sent, checked: the entries that can be stored, and the trips refused. */
export interface CheckedEntries {
  rows: HistoryRow[];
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
  const rows: HistoryRow[] = [];
  const rejected = new Set<number>();
  for (const entry of sent) {
    const { trip, emojiLine, hints } = (entry ?? {}) as Record<string, unknown>;
    if (typeof trip !== "number" || !Number.isFinite(trip)) continue;
    const result =
      Number.isInteger(trip) && typeof emojiLine === "string" && typeof hints === "number"
        ? await deriveBackfilledDaily(data, receivedAt, trip, emojiLine, hints)
        : undefined;
    if (!result) {
      rejected.add(trip);
      continue;
    }
    rows.push({
      trip,
      emojiLine: emojiLine as string,
      hints: result.hintsUsed,
      won: result.won ? 1 : 0,
      extra: result.extra ?? null,
      away: result.away ?? null,
      perfect: result.perfect ? 1 : 0,
    });
  }
  return { rows, rejected: [...rejected] };
}

/** What a trip's entries are compared by, best first: as `betterHistoryEntry`, for one distance. */
const rankOf = (entry: "excluded" | "history_entries") =>
  `(${entry}.won, ${entry}.perfect, -ifnull(${entry}.extra, 0), -ifnull(${entry}.away, 0),
    -${entry}.hints_used)`;

/**
 * Stores each entry the account has none for, or a worse one, and returns a row for each it
 * stored. It is one statement however many entries there are, and running it again changes nothing.
 */
export function storeBetterEntries(
  db: D1Database,
  accountId: string,
  rows: readonly HistoryRow[],
): D1PreparedStatement {
  // `WHERE true` tells SQLite that the `ON` after it isn't a join's.
  return db
    .prepare(
      `INSERT INTO history_entries
         (account_id, trip_number, emoji_line, hints_used, won, extra, away, perfect)
       SELECT ?1, value ->> 'trip', value ->> 'emojiLine', value ->> 'hints', value ->> 'won',
         value ->> 'extra', value ->> 'away', value ->> 'perfect'
       FROM json_each(?2) WHERE true
       ON CONFLICT (account_id, trip_number) DO UPDATE SET
         emoji_line = excluded.emoji_line, hints_used = excluded.hints_used, won = excluded.won,
         extra = excluded.extra, away = excluded.away, perfect = excluded.perfect
       WHERE ${rankOf("excluded")} > ${rankOf("history_entries")}
       RETURNING trip_number`,
    )
    .bind(accountId, JSON.stringify(rows));
}

/** The account's history revision, as `revision`; no row once the account is deleted. */
export const readRevision = (db: D1Database, accountId: string): D1PreparedStatement =>
  db.prepare("SELECT history_revision AS revision FROM accounts WHERE id = ?1").bind(accountId);

/** The account's whole history and the revision it is, or undefined once the account is deleted. */
export async function readHistoryEntries(
  db: D1Database,
  accountId: string,
): Promise<{ revision: number; entries: SyncedHistoryEntry[] } | undefined> {
  const [account, stored] = await db.batch([
    readRevision(db, accountId),
    db
      .prepare(
        `SELECT trip_number, emoji_line, hints_used, won, extra, perfect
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
    })),
  };
}

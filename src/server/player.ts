import { PLAYER_ID_HEADER } from "../api/contract";
import { sha256Hex } from "./crypto";
import type { D1Database, D1PreparedStatement } from "./d1";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whoever results belong to: one row in `players`. */
export interface Player {
  /** The SHA-256 of their player ID, which itself is never kept; random for an account's player. */
  idHash: string;
  /** The account that owns this player, for a signed-in caller. */
  accountId?: string;
}

export type PlayerFromHeader =
  | { kind: "anonymous" }
  | { kind: "player"; player: Player }
  | { kind: "malformed" };

/** Reads the player ID header, if the request carries one. */
export async function playerFromHeader(request: Request): Promise<PlayerFromHeader> {
  const id = request.headers.get(PLAYER_ID_HEADER);
  if (id === null) return { kind: "anonymous" };
  if (!UUID.test(id)) return { kind: "malformed" };
  return { kind: "player", player: { idHash: await sha256Hex(id.toLowerCase()) } };
}

/** A UTC calendar date, YYYY-MM-DD, as `players.first_seen` and `last_seen` store it. */
export const calendarDay = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);

/** The UTC days that players expire if they were last seen before. */
export interface ExpiryCutoffs {
  withoutAccount: string;
  withAccount: string;
}

/** 12 months before `timestamp`'s UTC day, and two years for a player an account owns. */
export const expiryCutoffs = (timestamp: number): ExpiryCutoffs => ({
  withoutAccount: dayYearsBefore(timestamp, 1),
  withAccount: dayYearsBefore(timestamp, 2),
});

function dayYearsBefore(timestamp: number, years: number): string {
  const date = new Date(timestamp);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return calendarDay(date.getTime());
}

/**
 * Marks a known player as seen on `day`, and tells whether the ID was merged into an account and
 * so stands for nobody any more. Writes at most once per player per day, so repeat requests cost no
 * D1 row writes, and never creates a player: only an accepted result or a saved Smeknamn does.
 */
export async function markSeen(
  db: D1Database,
  player: Player,
  day: string,
): Promise<{ claimed: boolean }> {
  const [, claims] = await db.batch([
    db
      .prepare("UPDATE players SET last_seen = ?1 WHERE id_hash = ?2 AND last_seen < ?1")
      .bind(day, player.idHash),
    db.prepare("SELECT 1 FROM claimed_players WHERE player_hash = ?1").bind(player.idHash),
  ]);
  return { claimed: claims!.results.length > 0 };
}

/**
 * Makes an unknown ID a player, first and last seen on `day`; a known one is left as is. Does
 * nothing for an ID merged into an account, or an account's player whose account is gone, so that
 * results sent just as that happened fail their foreign key and are sent again.
 */
export function insertPlayer(db: D1Database, player: Player, day: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO players (id_hash, first_seen, last_seen)
       SELECT ?1, ?2, ?2 WHERE NOT EXISTS (SELECT 1 FROM claimed_players WHERE player_hash = ?1)
         AND (?3 IS NULL OR EXISTS (SELECT 1 FROM accounts WHERE id = ?3))
       ON CONFLICT DO NOTHING`,
    )
    .bind(player.idHash, day, player.accountId ?? null);
}

/**
 * Saves a Smeknamn on the player's row, making an unknown ID a player as `insertPlayer` does.
 * Returns a row only when it saved: not for an ID merged into an account.
 */
export function insertPlayerWithNickname(
  db: D1Database,
  player: Player,
  day: string,
  nickname: string,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO players (id_hash, first_seen, last_seen, nickname)
       SELECT ?1, ?2, ?2, ?3
       WHERE NOT EXISTS (SELECT 1 FROM claimed_players WHERE player_hash = ?1)
       ON CONFLICT (id_hash) DO UPDATE SET nickname = excluded.nickname
       RETURNING id_hash`,
    )
    .bind(player.idHash, day, nickname);
}

import { PLAYER_ID_HEADER } from "../api/contract";
import type { D1Database } from "./d1";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The caller, known only by the SHA-256 hash of their player ID; the ID itself is never kept. */
export interface Player {
  idHash: string;
}

export type PlayerFromRequest =
  | { kind: "anonymous" }
  | { kind: "player"; player: Player }
  | { kind: "malformed" };

/** Reads the player ID header, if the request carries one. */
export async function playerFromRequest(request: Request): Promise<PlayerFromRequest> {
  const id = request.headers.get(PLAYER_ID_HEADER);
  if (id === null) return { kind: "anonymous" };
  if (!UUID.test(id)) return { kind: "malformed" };
  return { kind: "player", player: { idHash: await sha256Hex(id.toLowerCase()) } };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A UTC calendar date, YYYY-MM-DD, as `players.first_seen` and `last_seen` store it. */
export const calendarDay = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);

/** The day 12 months before `timestamp`'s UTC day: players last seen before it expire. */
export function expiryCutoff(timestamp: number): string {
  const date = new Date(timestamp);
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  return calendarDay(date.getTime());
}

/**
 * Marks a known player as seen on `day`. Writes at most once per player per day, so repeat
 * requests cost no D1 row writes, and never creates a player: only an accepted result does.
 */
export async function markSeen(db: D1Database, player: Player, day: string): Promise<void> {
  await db
    .prepare("UPDATE players SET last_seen = ?1 WHERE id_hash = ?2 AND last_seen < ?1")
    .bind(day, player.idHash)
    .run();
}

import type { D1Database, D1PreparedStatement } from "../d1";

const LOGIN_CODES_KEPT = 2 * 24 * 60 * 60 * 1000;

/** Login codes are kept two days, to count sends. Previews have no cron, so sending one runs it too. */
export const deleteOldLoginCodes = (db: D1Database, now: number): D1PreparedStatement =>
  db.prepare("DELETE FROM login_codes WHERE created_at < ?1").bind(now - LOGIN_CODES_KEPT);

/** The daily cleanup: old login codes, and every session, challenge and invite link run out. */
export async function deleteExpiredAccountRows(db: D1Database, now: number): Promise<void> {
  await db.batch([
    deleteOldLoginCodes(db, now),
    ...["sessions", "passkey_challenges", "friend_invites"].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE expires_at <= ?1`).bind(now),
    ),
  ]);
}

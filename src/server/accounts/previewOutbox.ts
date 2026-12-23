import type { D1Database } from "../d1";
import type { LoginCodeDelivery } from "./loginEmail";
import { STAND_IN_MARKER } from "./standInMarker";

/** The table a preview keeps codes in. It makes the table itself, so production never has it. */
export const PREVIEW_OUTBOX_TABLE = "preview_login_outbox";

const HOUR = 60 * 60 * 1000;

/**
 * Keeps a preview's codes in its database instead of sending them. Previews are public, so the
 * code is shown nowhere: only the maintainer can read it, with D1 access (docs/development.md). The
 * address isn't kept, and a code goes at the first login more than an hour later.
 */
export function previewOutbox(db: D1Database, now: number): LoginCodeDelivery {
  return {
    async deliver(_to, code) {
      try {
        await db
          .prepare(
            `CREATE TABLE IF NOT EXISTS ${PREVIEW_OUTBOX_TABLE} (
               code TEXT NOT NULL, sent_at INTEGER NOT NULL -- ${STAND_IN_MARKER}
             )`,
          )
          .run();
        await db.batch([
          db.prepare(`DELETE FROM ${PREVIEW_OUTBOX_TABLE} WHERE sent_at < ?1`).bind(now - HOUR),
          db
            .prepare(`INSERT INTO ${PREVIEW_OUTBOX_TABLE} (code, sent_at) VALUES (?1, ?2)`)
            .bind(code, now),
        ]);
        return "sent";
      } catch {
        return "unavailable";
      }
    },
  };
}

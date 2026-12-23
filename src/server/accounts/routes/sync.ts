import {
  MAX_SYNC_BODY_BYTES,
  MAX_SYNC_ENTRIES,
  type SyncResponse,
} from "../../../api/accountContract";
import { emptyAnswer, json, readJsonObject } from "../../http";
import type { SessionContext } from "../../requestContext";
import type { Route } from "../../route";
import {
  checkEntries,
  readHistoryEntries,
  readRevision,
  storeBetterEntries,
} from "../historyEntries";

export const syncRoutes: Route[] = [
  {
    method: "POST",
    path: /^\/api\/account\/sync$/,
    access: "session",
    needsAccountHeader: true,
    handle: syncHistory,
  },
];

/**
 * `POST /api/account/sync`: stores what the device finished, where it is better than what the
 * account has, and answers with the whole history unless the device is sure to have all of it.
 */
async function syncHistory(context: SessionContext): Promise<Response> {
  const { request, db, session, gameData, receivedAt } = context;
  const read = await readJsonObject(request, MAX_SYNC_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { revision: seen, entries: sent } = read.body;
  if (seen !== null && !(Number.isSafeInteger(seen) && Number(seen) >= 0)) return emptyAnswer(400);
  if (!Array.isArray(sent) || sent.length > MAX_SYNC_ENTRIES) return emptyAnswer(400);

  const { accountId, username } = session;
  const { rows, rejected } = await checkEntries(gameData, receivedAt, sent);
  const [stored, account, requests] = await db.batch([
    storeBetterEntries(db, accountId, rows),
    readRevision(db, accountId),
    db
      .prepare(
        "SELECT COUNT(*) AS waiting FROM friend_requests WHERE to_id = ?1 AND declined_at IS NULL",
      )
      .bind(accountId),
  ]);
  const revision = account!.results[0]?.revision;
  // Deleted from another device since the session was read.
  if (revision === undefined) return emptyAnswer(401);
  const answer = {
    username,
    friendRequests: Number(requests!.results[0]?.waiting ?? 0),
    rejected,
  };

  // Each change adds one to the revision, so this holds only when nobody else made any. An entry
  // that changed nothing met one at least as good, which the device may not have.
  const changes = stored!.results.length;
  const upToDate =
    seen !== null && changes === rows.length && Number(revision) === Number(seen) + changes;
  if (upToDate) {
    return json({ revision: Number(revision), ...answer } satisfies SyncResponse);
  }
  const history = await readHistoryEntries(db, accountId);
  return history ? json({ ...history, ...answer } satisfies SyncResponse) : emptyAnswer(401);
}

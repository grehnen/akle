import {
  MAX_SYNC_BODY_BYTES,
  MAX_SYNC_ENTRIES,
  type SyncResponse,
} from "../../../api/accountContract";
import { emptyAnswer, json, readJsonObject } from "../../http";
import type { SessionContext } from "../../requestContext";
import type { Route } from "../../route";
import { checkEntries, readHistoryEntries, readRevision, storeNewEntries } from "../historyEntries";
import { profileChoices } from "../profileVisibility";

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
 * `POST /api/account/sync`: stores the trips the device finished that the account doesn't
 * have, and answers with the whole history unless the device is sure to have all of it.
 */
async function syncHistory(context: SessionContext): Promise<Response> {
  const { request, db, session, gameData, receivedAt } = context;
  const read = await readJsonObject(request, MAX_SYNC_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { revision: seen, entries: sent } = read.body;
  if (seen !== null && !(Number.isSafeInteger(seen) && Number(seen) >= 0)) return emptyAnswer(400);
  if (!Array.isArray(sent) || sent.length > MAX_SYNC_ENTRIES) return emptyAnswer(400);

  const { accountId, username } = session;
  const { results, rejected } = await checkEntries(gameData, receivedAt, sent);
  const [stored, account, requests, choices] = await db.batch([
    storeNewEntries(db, accountId, results),
    readRevision(db, accountId),
    db
      .prepare(
        "SELECT COUNT(*) AS waiting FROM friend_requests WHERE to_id = ?1 AND declined_at IS NULL",
      )
      .bind(accountId),
    profileChoices(db, accountId),
  ]);
  const revision = account!.results[0]?.revision;
  // Deleted from another device since the session was read.
  if (revision === undefined) return emptyAnswer(401);
  const answer = {
    username,
    friendRequests: Number(requests!.results[0]?.waiting ?? 0),
    askAboutProfile: choices!.results.length === 0,
    rejected,
  };

  // Each change adds one to the revision, so this holds only when nobody else made any. An entry
  // that changed nothing met another game of its trip, which the device may not have.
  const changes = stored!.results.length;
  const upToDate =
    seen !== null && changes === results.length && Number(revision) === Number(seen) + changes;
  if (upToDate) {
    return json({ revision: Number(revision), ...answer } satisfies SyncResponse);
  }
  const history = await readHistoryEntries(db, accountId);
  return history ? json({ ...history, ...answer } satisfies SyncResponse) : emptyAnswer(401);
}

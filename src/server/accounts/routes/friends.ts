import { type FriendRequestResponse, MAX_ACCOUNT_BODY_BYTES } from "../../../api/accountContract";
import { emptyAnswer, json, readJsonObject } from "../../http";
import type { SessionContext } from "../../requestContext";
import type { Route } from "../../route";
import { acceptRequest, dropRequest, endFriendship, readFriends, requestFriend } from "../friends";

const REFUSED_REQUEST = { yourself: 400, unknown: 404, limit: 409 } as const;
const FRIENDSHIP_STATUS = { friends: 204, limit: 409, gone: 404 } as const;

/** `POST /api/friends/requests` */
async function sendRequest({ request, db, session, receivedAt }: SessionContext) {
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { username } = read.body;
  if (typeof username !== "string") return emptyAnswer(400);
  const result = await requestFriend(db, session.accountId, username, receivedAt);
  return result === "requested" || result === "friends"
    ? json({ status: result } satisfies FriendRequestResponse)
    : emptyAnswer(REFUSED_REQUEST[result]);
}

export const friendsRoutes: Route[] = [
  {
    method: "GET",
    path: /^\/api\/friends$/,
    access: "session",
    handle: async ({ db, session }) => json(await readFriends(db, session.accountId)),
  },
  { method: "POST", path: /^\/api\/friends\/requests$/, access: "session", handle: sendRequest },
  {
    method: "PUT",
    path: /^\/api\/friends\/requests\/([0-9a-f]{64})$/,
    access: "session",
    handle: async ({ db, session, receivedAt }, [id]) =>
      emptyAnswer(FRIENDSHIP_STATUS[await acceptRequest(db, session.accountId, id!, receivedAt)]),
  },
  {
    method: "DELETE",
    path: /^\/api\/friends\/requests\/([0-9a-f]{64})$/,
    access: "session",
    handle: async ({ db, session, receivedAt }, [id]) => {
      await dropRequest(db, session.accountId, id!, receivedAt);
      return emptyAnswer(204);
    },
  },
  {
    method: "DELETE",
    path: /^\/api\/friends\/([0-9a-f]{64})$/,
    access: "session",
    handle: async ({ db, session }, [id]) => {
      await endFriendship(db, session.accountId, id!);
      return emptyAnswer(204);
    },
  },
];

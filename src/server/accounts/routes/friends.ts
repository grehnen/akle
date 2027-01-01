import {
  type FriendRequestResponse,
  type InviteResponse,
  MAX_ACCOUNT_BODY_BYTES,
} from "../../../api/accountContract";
import { emptyAnswer, json, readJsonObject } from "../../http";
import type { SessionContext } from "../../requestContext";
import type { Route } from "../../route";
import {
  acceptInvite,
  acceptRequest,
  closeInvite,
  createInvite,
  dropRequest,
  endFriendship,
  inviterOf,
  readFriends,
  requestFriend,
} from "../friends";

const REFUSED_REQUEST = { yourself: 400, off: 403, unknown: 404, limit: 409 } as const;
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

/** `POST /api/invites/<token>/accept` */
async function followInvite({ db, session, receivedAt }: SessionContext, [token]: string[]) {
  const inviter = await inviterOf(db, token!, receivedAt);
  if (!inviter) return emptyAnswer(404);
  if (inviter.id === session.accountId) return emptyAnswer(400);
  const result = await acceptInvite(db, session.accountId, inviter.id, token!, receivedAt);
  return result === "friends"
    ? json({ username: inviter.username } satisfies InviteResponse)
    : emptyAnswer(FRIENDSHIP_STATUS[result]);
}

export const friendsRoutes: Route[] = [
  {
    method: "GET",
    path: /^\/api\/friends$/,
    access: "session",
    handle: async ({ db, session, receivedAt }) =>
      json(await readFriends(db, session.accountId, receivedAt)),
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
  {
    method: "POST",
    path: /^\/api\/friends\/invite$/,
    access: "session",
    handle: async ({ db, session, receivedAt }) =>
      json(await createInvite(db, session.accountId, receivedAt), 201),
  },
  {
    method: "DELETE",
    path: /^\/api\/friends\/invite$/,
    access: "session",
    handle: async ({ db, session }) => {
      await closeInvite(db, session.accountId).run();
      return emptyAnswer(204);
    },
  },
  {
    // Open, as whoever follows a link sees who it is from before logging in.
    method: "GET",
    path: /^\/api\/invites\/([\w-]{22})$/,
    access: "open",
    handle: async ({ db, receivedAt }, [token]) => {
      const inviter = await inviterOf(db, token!, receivedAt);
      return inviter
        ? json({ username: inviter.username } satisfies InviteResponse)
        : emptyAnswer(404);
    },
  },
  {
    method: "POST",
    path: /^\/api\/invites\/([\w-]{22})\/accept$/,
    access: "session",
    handle: followInvite,
  },
];

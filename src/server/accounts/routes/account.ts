import {
  ACCOUNT_HEADER,
  type ChangeEmailResponse,
  type FriendRequestsSetting,
  MAX_ACCOUNT_BODY_BYTES,
  PROFILE_ITEMS,
  type ProfileItem,
  type ProfileVisibility,
  type UsernameResponse,
} from "../../../api/accountContract";
import { emptyAnswer, json, readJsonObject, tooMany } from "../../http";
import type { OpenContext, SessionContext } from "../../requestContext";
import type { Route } from "../../route";
import {
  changeEmail,
  changeUsername,
  deleteAccount,
  exportAccount,
  readAccount,
  readUsername,
} from "../accounts";
import { secondsOverClientLimit } from "../clientLimit";
import { setAcceptsRequests } from "../friends";
import { isLoginCode, isLoginId, proveAddress } from "../loginCodes";
import { answerProfileQuestion, isVisibility, setItemVisibility } from "../profileVisibility";
import {
  CLEARED_SESSION_COOKIE,
  endOtherSessions,
  endSession,
  isRecentLogin,
  useSession,
} from "../sessions";

const signedOut = () => emptyAnswer(204, { "Set-Cookie": CLEARED_SESSION_COOKIE });

/** `PUT /api/account/username` */
async function saveUsername({ request, db, session }: SessionContext) {
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { username } = read.body;
  const name = typeof username === "string" ? readUsername(username) : "invalid";
  if (name === "invalid") return emptyAnswer(400);
  if (name === "blocked") return emptyAnswer(422);
  if (!(await changeUsername(db, session.accountId, name))) return emptyAnswer(409);
  return json({ username: name.username } satisfies UsernameResponse);
}

/** `PUT /api/account/email` */
async function saveEmail({ request, db, session, receivedAt, loginDelivery }: SessionContext) {
  if (!loginDelivery) return emptyAnswer(503);
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { loginId, code } = read.body;
  if (!isLoginId(loginId) || !isLoginCode(code)) return emptyAnswer(400);
  if (!isRecentLogin(session, receivedAt)) return emptyAnswer(403);
  const wait = secondsOverClientLimit("login-check", request, receivedAt);
  if (wait !== undefined) return tooMany(wait);

  const address = await proveAddress(db, loginId, code, receivedAt);
  if (address.kind === "gone") return emptyAnswer(410);
  if (address.kind === "wrong") return emptyAnswer(422);
  const outcome = await changeEmail(db, session.accountId, address.emailHash);
  if (outcome === "gone") return emptyAnswer(401);
  if (outcome === "taken") return emptyAnswer(409);
  return json({ changed: outcome === "changed" } satisfies ChangeEmailResponse);
}

/** `POST /api/account/profile` */
async function answerQuestion({ request, db, session, receivedAt }: SessionContext) {
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { show } = read.body;
  if (typeof show !== "boolean") return emptyAnswer(400);
  const visibility = await answerProfileQuestion(db, session.accountId, show, receivedAt);
  // Deleted from another device since the session was read.
  if (!visibility) return emptyAnswer(401);
  return json(visibility satisfies ProfileVisibility);
}

/** `PUT /api/account/profile/<item>` */
async function saveItemVisibility({ request, db, session }: SessionContext, item: ProfileItem) {
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { visibility } = read.body;
  if (!isVisibility(visibility)) return emptyAnswer(400);
  const saved = await setItemVisibility(db, session.accountId, item, visibility);
  return saved ? json(saved satisfies ProfileVisibility) : emptyAnswer(409);
}

/** `PUT /api/account/friend-requests` */
async function saveAcceptsRequests({ request, db, session }: SessionContext) {
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { acceptsFriendRequests: wanted } = read.body;
  if (typeof wanted !== "boolean") return emptyAnswer(400);
  const acceptsFriendRequests = await setAcceptsRequests(db, session.accountId, wanted);
  // Deleted from another device since the session was read.
  if (acceptsFriendRequests === undefined) return emptyAnswer(401);
  return json({ acceptsFriendRequests } satisfies FriendRequestsSetting);
}

/** `DELETE /api/account` */
async function removeAccount({ db, receivedAt, session, player }: SessionContext) {
  if (!isRecentLogin(session, receivedAt)) return emptyAnswer(403);
  await deleteAccount(db, session.accountId, player, receivedAt);
  return signedOut();
}

/**
 * `DELETE /api/account/session`: open, so that a browser whose session is gone can clear its
 * cookie. A tab still showing another account than the browser's gets the 401 it would elsewhere.
 */
async function signOut({ request, db, receivedAt }: OpenContext) {
  const shown = request.headers.get(ACCOUNT_HEADER);
  if (shown !== null) {
    const inUse = await useSession(request, db, receivedAt);
    if (inUse && inUse.session.accountId !== shown) return emptyAnswer(401);
  }
  await (await endSession(request, db))?.run();
  return signedOut();
}

export const accountRoutes: Route[] = [
  {
    method: "GET",
    path: /^\/api\/account$/,
    access: "session",
    handle: async ({ db, session, receivedAt }) => json(await readAccount(db, session, receivedAt)),
  },
  {
    method: "DELETE",
    path: /^\/api\/account$/,
    access: "session",
    handle: removeAccount,
  },
  {
    method: "PUT",
    path: /^\/api\/account\/username$/,
    access: "session",
    handle: saveUsername,
  },
  {
    method: "PUT",
    path: /^\/api\/account\/email$/,
    access: "session",
    handle: saveEmail,
  },
  {
    method: "POST",
    path: /^\/api\/account\/profile$/,
    access: "session",
    handle: answerQuestion,
  },
  ...PROFILE_ITEMS.map((item): Route => ({
    method: "PUT",
    path: new RegExp(`^/api/account/profile/${item}$`),
    access: "session",
    handle: (context) => saveItemVisibility(context, item),
  })),
  {
    method: "PUT",
    path: /^\/api\/account\/friend-requests$/,
    access: "session",
    handle: saveAcceptsRequests,
  },
  {
    method: "GET",
    path: /^\/api\/account\/export$/,
    access: "session",
    handle: async ({ db, session, player }) => json(await exportAccount(db, session, player)),
  },
  { method: "DELETE", path: /^\/api\/account\/session$/, access: "open", handle: signOut },
  {
    method: "DELETE",
    path: /^\/api\/account\/sessions$/,
    access: "session",
    handle: async ({ db, session }) => {
      await endOtherSessions(db, session).run();
      return emptyAnswer(204);
    },
  },
];

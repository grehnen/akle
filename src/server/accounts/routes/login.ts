import {
  type AccountName,
  LOGIN_CODE_DIGITS,
  type LoginCodeResponse,
  type LoginVerifyResponse,
  MAX_ACCOUNT_BODY_BYTES,
} from "../../../api/accountContract";
import { emptyAnswer, json, readJsonObject, tooMany } from "../../http";
import type { OpenContext } from "../../requestContext";
import type { Route } from "../../route";
import { accountByEmailHash, readUsername, signUp, suggestedUsername } from "../accounts";
import { secondsOverClientLimit } from "../clientLimit";
import { normalizeEmailAddress } from "../emailAddress";
import { checkLoginCode, sendLoginCode } from "../loginCodes";
import { startSession } from "../sessions";

/** A login ID as `sendLoginCode` makes them. */
const LOGIN_ID = /^[\w-]{22}$/;
const CODE = new RegExp(`^[0-9]{${LOGIN_CODE_DIGITS}}$`);

const matches = (pattern: RegExp, value: unknown): value is string =>
  typeof value === "string" && pattern.test(value);

/** Whether `value` is a date in the calendar, YYYY-MM-DD. */
function isCalendarDate(value: unknown): value is string {
  if (!matches(/^\d{4}-\d{2}-\d{2}$/, value)) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/** `POST /api/login/code` */
async function requestCode({ request, db, receivedAt, loginDelivery }: OpenContext) {
  if (!loginDelivery) return emptyAnswer(503);
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { email } = read.body;
  const address = typeof email === "string" ? normalizeEmailAddress(email) : undefined;
  if (address === undefined) return emptyAnswer(400);
  const wait = secondsOverClientLimit("login-code", request, receivedAt);
  if (wait !== undefined) return tooMany(wait);

  const sent = await sendLoginCode(db, loginDelivery, address, receivedAt);
  switch (sent.kind) {
    case "sent":
      return json({ loginId: sent.loginId } satisfies LoginCodeResponse);
    case "address-cap":
      return tooMany(sent.retryAfterSeconds);
    case "undeliverable":
      return emptyAnswer(422);
    case "unavailable":
      return emptyAnswer(503);
  }
}

/** `POST /api/login/verify` */
async function verifyCode(context: OpenContext) {
  const { request, db, receivedAt, player, loginDelivery } = context;
  if (!loginDelivery) return emptyAnswer(503);
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { loginId, code, confirmAccount } = read.body;
  if (!matches(LOGIN_ID, loginId) || !matches(CODE, code)) return emptyAnswer(400);
  if (confirmAccount !== undefined && typeof confirmAccount !== "string") return emptyAnswer(400);
  const wait = secondsOverClientLimit("login-check", request, receivedAt);
  if (wait !== undefined) return tooMany(wait);

  const checked = await checkLoginCode(db, loginId, code, receivedAt);
  if (checked.kind === "gone") return emptyAnswer(410);
  if (checked.kind === "wrong") return emptyAnswer(422);
  if (checked.kind === "no-account") {
    if (confirmAccount !== undefined) return emptyAnswer(409);
    const suggested = await suggestedUsername(db, player);
    return json({ kind: "sign-up", suggestedUsername: suggested } satisfies LoginVerifyResponse);
  }
  const account = await accountByEmailHash(db, checked.emailHash);
  // Deleted this very moment.
  if (!account) return emptyAnswer(410);
  if (confirmAccount !== undefined && confirmAccount !== account.id) return emptyAnswer(409);
  const { statements, cookie } = await startSession(request, db, account.id, receivedAt);
  await db.batch(statements);
  return json({ kind: "signed-in", account } satisfies LoginVerifyResponse, 200, {
    "Set-Cookie": cookie,
  });
}

/** `POST /api/account` */
async function createAccount({ request, db, receivedAt, loginDelivery }: OpenContext) {
  if (!loginDelivery) return emptyAnswer(503);
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { loginId, username, noticeDate, toldAboutProfile } = read.body;
  if (!matches(LOGIN_ID, loginId) || typeof username !== "string" || !isCalendarDate(noticeDate)) {
    return emptyAnswer(400);
  }
  if (toldAboutProfile !== undefined && toldAboutProfile !== true) return emptyAnswer(400);
  const name = readUsername(username);
  if (name === "invalid") return emptyAnswer(400);
  if (name === "blocked") return emptyAnswer(422);

  const result = await signUp(
    request,
    db,
    loginId,
    name,
    { noticeDate, toldAboutProfile: toldAboutProfile === true },
    receivedAt,
  );
  if (result.kind === "code-gone") return emptyAnswer(410);
  if (result.kind === "username-taken") return emptyAnswer(409);
  return json(result.account satisfies AccountName, 201, { "Set-Cookie": result.cookie });
}

export const loginRoutes: Route[] = [
  { method: "POST", path: /^\/api\/login\/code$/, access: "open", handle: requestCode },
  { method: "POST", path: /^\/api\/login\/verify$/, access: "open", handle: verifyCode },
  { method: "POST", path: /^\/api\/account$/, access: "open", handle: createAccount },
];

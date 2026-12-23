import {
  MAX_PASSKEY_BODY_BYTES,
  type PasskeyLoginResponse,
  type PasskeyResponse,
} from "../../../api/accountContract";
import { emptyAnswer, json, readJsonObject } from "../../http";
import type { Route } from "../../route";
import { secondsOverClientLimit } from "../clientLimit";
import {
  addPasskey,
  logInWithPasskey,
  removePasskey,
  startAddingPasskey,
  startPasskeyLogin,
} from "../passkeys";
import { isRecentLogin } from "../sessions";

const ADDED = { added: 201, gone: 410, unverified: 422 } as const;

const LOGIN_REFUSED = { "other-account": 409, gone: 410, unverified: 422 } as const;

export const passkeysRoutes: Route[] = [
  {
    method: "POST",
    path: /^\/api\/passkeys\/login\/options$/,
    access: "open",
    handle: async ({ request, db, site, receivedAt }) => {
      const retryAfter = secondsOverClientLimit("passkey-options", request, receivedAt);
      if (retryAfter !== undefined) return emptyAnswer(429, { "Retry-After": String(retryAfter) });
      const options = await startPasskeyLogin(db, site, receivedAt);
      return options ? json(options) : emptyAnswer(503);
    },
  },
  {
    method: "POST",
    path: /^\/api\/passkeys\/login$/,
    access: "open",
    handle: async ({ request, db, site, receivedAt }) => {
      const read = await readJsonObject(request, MAX_PASSKEY_BODY_BYTES);
      if ("refusal" in read) return read.refusal;
      const { response, confirmAccount } = read.body;
      if (!isPasskeyResponse(response)) return emptyAnswer(400);
      if (confirmAccount !== undefined && typeof confirmAccount !== "string") {
        return emptyAnswer(400);
      }
      const login = await logInWithPasskey(db, site, request, response, confirmAccount, receivedAt);
      if (login.kind !== "signed-in") return emptyAnswer(LOGIN_REFUSED[login.kind]);
      const answer: PasskeyLoginResponse = { account: login.account };
      return json(answer, 200, { "Set-Cookie": login.cookie });
    },
  },
  {
    method: "POST",
    path: /^\/api\/account\/passkeys\/options$/,
    access: "session",
    handle: async ({ db, site, session, receivedAt }) => {
      if (!isRecentLogin(session, receivedAt)) return emptyAnswer(403);
      const options = await startAddingPasskey(db, site, session, receivedAt);
      return options ? json(options) : emptyAnswer(409);
    },
  },
  {
    method: "POST",
    path: /^\/api\/account\/passkeys$/,
    access: "session",
    handle: async ({ request, db, site, session, receivedAt }) => {
      const read = await readJsonObject(request, MAX_PASSKEY_BODY_BYTES);
      if ("refusal" in read) return read.refusal;
      const { response } = read.body;
      if (!isPasskeyResponse(response)) return emptyAnswer(400);
      return emptyAnswer(ADDED[await addPasskey(db, site, session, response, receivedAt)]);
    },
  },
  {
    method: "DELETE",
    // A credential ID is at most 1,023 bytes, in base64url.
    path: /^\/api\/account\/passkeys\/([\w-]{1,1364})$/,
    access: "session",
    handle: async ({ db, session }, [id]) => {
      await removePasskey(db, session, id!);
      return emptyAnswer(204);
    },
  },
];

/** The library checks the rest. */
const isPasskeyResponse = (value: unknown): value is PasskeyResponse =>
  typeof value === "object" && value !== null && !Array.isArray(value);

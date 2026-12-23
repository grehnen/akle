import { LOGIN_CODE_MINUTES, SIGN_UP_MINUTES } from "../api/accountContract";
import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";

/** A login under way: a code is on its way by email, or was right and a username is to be chosen. */
export type PendingLogin =
  | { step: "code"; loginId: string; since: number }
  | { step: "sign-up"; loginId: string; since: number; suggestedUsername: string | null };

/**
 * Where the browser session keeps it, as a phone may drop the page while the player reads their
 * mail. Never the address: after a reload, a new code needs it typed again.
 */
const PENDING_LOGIN_KEY = "akle:login";

const MINUTES = { code: LOGIN_CODE_MINUTES, "sign-up": SIGN_UP_MINUTES };

/** The login under way, unless it is too old for the server. */
export function readPendingLogin(session: KeyValueStorage, now: number): PendingLogin | undefined {
  const stored = readJson(session, PENDING_LOGIN_KEY);
  if (typeof stored !== "object" || stored === null) return undefined;
  const { step, loginId, since, suggestedUsername } = stored as Record<string, unknown>;
  if (step !== "code" && step !== "sign-up") return undefined;
  if (typeof loginId !== "string" || typeof since !== "number") return undefined;
  if (now - since >= MINUTES[step] * 60_000) return undefined;
  if (step === "code") return { step, loginId, since };
  const suggested = typeof suggestedUsername === "string" ? suggestedUsername : null;
  return { step, loginId, since, suggestedUsername: suggested };
}

export const keepPendingLogin = (session: KeyValueStorage, pending: PendingLogin): void =>
  void writeJson(session, PENDING_LOGIN_KEY, pending);

export const forgetPendingLogin = (session: KeyValueStorage): void =>
  removeKey(session, PENDING_LOGIN_KEY);

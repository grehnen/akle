import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";

/** The query parameter an invite link carries its token in. */
export const INVITE_PARAMETER = "van";

/** Where the browser session keeps the invite a link opened, until it is answered or put away. */
const PENDING_INVITE_KEY = "akle:invite";

export function readPendingInvite(session: KeyValueStorage): string | undefined {
  const stored = readJson(session, PENDING_INVITE_KEY);
  return typeof stored === "string" ? stored : undefined;
}

export const keepPendingInvite = (session: KeyValueStorage, token: string): void =>
  void writeJson(session, PENDING_INVITE_KEY, token);

export const forgetPendingInvite = (session: KeyValueStorage): void =>
  removeKey(session, PENDING_INVITE_KEY);

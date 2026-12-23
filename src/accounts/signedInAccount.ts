import type { AccountName } from "../api/accountContract";
import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";
import { SIGNED_IN_ACCOUNT_KEY } from "./accountsShown";

/** The account this device is signed in to, as kept on it. */
export type SignedInAccount = AccountName & {
  /** The history revision the device last got; null until its first sync after signing in. */
  historyRevision: number | null;
  /** Random and new for each sign-in, for `storedSignIn`; nothing on the server knows it. */
  signInId?: string;
  /** Set when the account is deleted but the browser had no room to make the device one without. */
  deleted?: true;
};

/**
 * The account the device is signed in to, read fresh each time so a tab notices at once that
 * another signed in or out. It stays while the server says the session is over, until the player
 * signs in again or goes on without the account.
 */
export function readSignedInAccount(storage: KeyValueStorage): SignedInAccount | undefined {
  const stored = readJson(storage, SIGNED_IN_ACCOUNT_KEY);
  if (!isAccountName(stored)) return undefined;
  const { id, username } = stored;
  const { historyRevision, signInId, deleted } = stored as Partial<
    Record<keyof SignedInAccount, unknown>
  >;
  return {
    id,
    username,
    historyRevision: isRevision(historyRevision) ? historyRevision : null,
    ...(typeof signInId === "string" && { signInId }),
    ...(deleted === true && { deleted }),
  };
}

/**
 * Which sign-in the device's account is from, to compare: another one means that the player has
 * signed in again, in any tab, since the server said that the session was over.
 */
export function storedSignIn(storage: KeyValueStorage): string | null {
  const account = readSignedInAccount(storage);
  return account ? (account.signInId ?? account.id) : null;
}

/** A revision as the server takes it: a whole number at least 0. */
const isRevision = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

/** Keeps the account the device is signed in to; false when the browser wouldn't store it. */
export const keepSignedInAccount = (storage: KeyValueStorage, account: SignedInAccount): boolean =>
  writeJson(storage, SIGNED_IN_ACCOUNT_KEY, account);

export const forgetSignedInAccount = (storage: KeyValueStorage): void =>
  removeKey(storage, SIGNED_IN_ACCOUNT_KEY);

/** Where the device keeps which account it last signed out from. */
const LAST_ACCOUNT_KEY = "akle:last-account";

/** The account the device last had; once that is deleted only that there was one. */
export type LastAccount = AccountName | { deleted: true };

export const isDeleted = (
  account: LastAccount | SignedInAccount,
): account is { deleted: true } | (SignedInAccount & { deleted: true }) =>
  "deleted" in account && account.deleted === true;

export function readLastAccount(storage: KeyValueStorage): LastAccount | undefined {
  const stored = readJson(storage, LAST_ACCOUNT_KEY);
  if (isAccountName(stored)) return { id: stored.id, username: stored.username };
  const deleted = (stored as { deleted?: unknown } | null | undefined)?.deleted === true;
  return deleted ? { deleted } : undefined;
}

/** Keeps the account last signed out from, or forgets it without one. */
export function keepLastAccount(storage: KeyValueStorage, account: LastAccount | undefined): void {
  if (!account) removeKey(storage, LAST_ACCOUNT_KEY);
  else if (isDeleted(account)) writeJson(storage, LAST_ACCOUNT_KEY, { deleted: true });
  else writeJson(storage, LAST_ACCOUNT_KEY, { id: account.id, username: account.username });
}

export function isAccountName(value: unknown): value is AccountName {
  if (typeof value !== "object" || value === null) return false;
  const { id, username } = value as Partial<Record<keyof AccountName, unknown>>;
  return typeof id === "string" && id !== "" && typeof username === "string";
}

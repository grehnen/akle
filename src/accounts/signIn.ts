import type { AccountName, AccountResponse } from "../api/accountContract";
import { finishedItinerarySaves, forgetCountedItinerarySends } from "../freePlay/itinerarySaves";
import { finishedTripSaves, forgetCountedTripSends } from "../freePlay/tripSaves";
import type { GlobalStats } from "../globalStats/globalStats";
import { isDailyResultKey } from "../globalStats/dailyResults";
import { readHistory, writeHistory } from "../progress/history";
import type { KeyValueStorage } from "../progress/storage";
import { endSession, eraseAccount, loadAccount } from "./accountClient";
import { unsyncedTrips } from "./accountSync";
import { isAnythingParked, parkDevice, unparkDevice } from "./parkedDevice";
import {
  forgetSignedInAccount,
  keepLastAccount,
  keepSignedInAccount,
  readLastAccount,
  readSignedInAccount,
  type SignedInAccount,
} from "./signedInAccount";

/*
 * Who the device is: signing in to an account, and leaving it. Every change holds the sync's lock
 * and then the sender's, so that nothing sent or fetched for one identity lands under another.
 */

/** This tab's way to the device and the server; a view's `GlobalStats` with the storage. */
export type AccountDevice = GlobalStats & { storage: KeyValueStorage };

/**
 * Whether signing in to `account` must first ask _Slå ihop_, _Håll isär_ or _Avbryt_: only when the
 * device last had another account, and has finished games to mix up.
 */
export function mergeQuestion(
  storage: KeyValueStorage,
  account: AccountName,
): { previousUsername: string } | undefined {
  const previous = readSignedInAccount(storage) ?? readLastAccount(storage);
  if (!previous || previous.id === account.id) return undefined;
  const hasFinishedGames =
    Object.keys(readHistory(storage)).length > 0 ||
    finishedTripSaves(storage).length > 0 ||
    finishedItinerarySaves(storage).length > 0;
  return hasFinishedGames ? { previousUsername: previous.username } : undefined;
}

/**
 * Signs the device in, once the browser has the account's session: after a login or a sign-up, and
 * after `mergeQuestion` is answered. `merge` brings the device's player and history into the
 * account, `keep-apart` (_Håll isär_) sets them aside until sign-out. Settles once a first sync has
 * been tried; what that didn't manage, the next one does. False when the browser had no room to
 * keep it, and then nothing has changed on the device: offer to try again, or `cancelSignIn`.
 */
export async function completeSignIn(
  device: AccountDevice,
  { id, username }: AccountName,
  how: "merge" | "keep-apart" = "merge",
): Promise<boolean> {
  const { storage, sender, accountSync } = device;
  const signedIn = await changeIdentity(device, async () => {
    if (how === "keep-apart" && !parkDevice(storage)) return false;
    if (!keepSignedInAccount(storage, { id, username, historyRevision: null })) {
      if (how === "keep-apart") unparkDevice(storage);
      return false;
    }
    // The player ID, if there is one, is merged by the sync, however often it takes.
    keepLastAccount(storage, undefined);
    forgetSyncMarks(storage);
    return true;
  });
  if (!signedIn) return false;
  if ((await accountSync.sync("sign-in")) !== "signed-out") void sender.sweep("join");
  return true;
}

/** _Avbryt_ on the merge question: ends the new session. False when the server wasn't reached. */
export async function cancelSignIn({ fetch }: AccountDevice, account: AccountName) {
  const reply = await endSession(fetch, account.id);
  return reply.kind === "ok" || reply.kind === "signed-out";
}

/** What `/konto` opens on, as the browser's session and the device say. */
export type SessionCheck =
  | { kind: "signed-in"; account: AccountResponse }
  /** Logged in, but cut short before `completeSignIn`: ask `mergeQuestion`, then finish it. */
  | { kind: "unfinished"; account: AccountResponse }
  /** _Du är utloggad_: the device has an account whose session is over. */
  | { kind: "ended"; account: SignedInAccount }
  | { kind: "signed-out" }
  | { kind: "unavailable" };

export async function checkSession({ fetch, storage }: AccountDevice): Promise<SessionCheck> {
  const reply = await loadAccount(fetch);
  const onDevice = readSignedInAccount(storage);
  if (reply.kind === "ok") {
    const account = reply.value;
    return { kind: account.id === onDevice?.id ? "signed-in" : "unfinished", account };
  }
  if (reply.kind !== "signed-out") return { kind: "unavailable" };
  return onDevice ? { kind: "ended", account: onDevice } : { kind: "signed-out" };
}

/**
 * Signs out. The history stays, unless the device's own was set aside: then that comes back, once
 * all that was finished as the account has reached the server. `failed` leaves the device signed in.
 */
export async function signOut(device: AccountDevice): Promise<"signed-out" | "failed"> {
  const { storage, fetch, sender, accountSync } = device;
  return accountSync.whileChangingIdentity(async (syncNow) => {
    if (isAnythingParked(storage)) {
      const synced = await syncNow();
      if (synced !== "synced" && synced !== "signed-out") return "failed";
      if (synced === "synced" && !(await sendDailyResults(device))) return "failed";
    }
    return sender.whileStopped(async () => {
      const account = readSignedInAccount(storage);
      if (!account) return "signed-out";
      const reply = await endSession(fetch, account.id);
      // A 401: the browser is no longer signed in to this account, which is as good.
      if (reply.kind !== "ok" && reply.kind !== "signed-out") return "failed";
      return leaveAccount(storage) ? "signed-out" : "failed";
    });
  });
}

/**
 * _Fortsätt utan konto_, once the session has ended: leaves the account as signing out does, without
 * the server. It also brings back what is still set aside on a device that is already signed out.
 * False when the browser had no room for that.
 */
export const continueWithoutAccount = (device: AccountDevice): Promise<boolean> =>
  changeIdentity(device, async () => leaveAccount(device.storage));

/**
 * Deletes the account and everything the server holds for it; the device's statistics stay.
 * `login-needed`: only a recent login may, so confirm who is there first.
 */
export async function deleteAccount(
  device: AccountDevice,
): Promise<"deleted" | "login-needed" | "signed-out" | "failed"> {
  const { storage, fetch } = device;
  return changeIdentity(device, async () => {
    const account = readSignedInAccount(storage);
    if (!account) return "signed-out";
    const reply = await eraseAccount(fetch, account.id);
    if (reply.kind === "signed-out") return "signed-out";
    if (reply.kind === "refused" && reply.status === 403) return "login-needed";
    if (reply.kind !== "ok") return "failed";
    leaveAccount(storage, { erased: true });
    return "deleted";
  });
}

const changeIdentity = <T>({ accountSync, sender }: AccountDevice, change: () => Promise<T>) =>
  accountSync.whileChangingIdentity(() => sender.whileStopped(change));

/**
 * Sends the daily results still unsent, which signing out would take off the device with the
 * account's history. True once none is left.
 */
async function sendDailyResults({ sender }: AccountDevice): Promise<boolean> {
  const unsent = () => sender.unsent().filter(({ key }) => isDailyResultKey(key));
  const [first] = unsent();
  // The rest follow in a sweep, which packs them into as many requests as it takes.
  if (first) await sender.sendNow([first]);
  return unsent().length === 0;
}

/**
 * Makes the device one without an account: as it was if that was set aside, else with the history
 * it has. False when there was no room to bring it back, and then nothing has changed.
 */
function leaveAccount(storage: KeyValueStorage, { erased = false } = {}): boolean {
  const account = readSignedInAccount(storage);
  if (isAnythingParked(storage)) {
    if (!unparkDevice(storage)) return false;
  } else if (account) {
    forgetSyncMarks(storage);
    keepLastAccount(storage, erased ? undefined : account);
    if (erased) {
      // As on _Lämna global statistik_: a later _Gå med_ sends them again. Daily results keep their
      // marks, as the counts they are in remain.
      forgetCountedTripSends(storage);
      forgetCountedItinerarySends(storage);
    }
  }
  forgetSignedInAccount(storage);
  return true;
}

/** Forgets what the last account's history had: the next account, or sign-in, has yet to say. */
function forgetSyncMarks(storage: KeyValueStorage): void {
  const history = readHistory(storage);
  if (unsyncedTrips(history).length === Object.keys(history).length) return;
  writeHistory(
    storage,
    Object.fromEntries(
      Object.entries(history).map(([trip, entry]) => {
        const { synced: _synced, ...rest } = entry ?? {};
        return [trip, entry && rest];
      }),
    ),
  );
}

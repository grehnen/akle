import type { AccountName, AccountResponse } from "../api/accountContract";
import {
  finishedItinerarySaves,
  forgetCountedItinerarySends,
  itinerarySaveList,
} from "../freePlay/itinerarySaves";
import { type SaveList, withSendState } from "../freePlay/savedGames";
import { finishedTripSaves, forgetCountedTripSends, tripSaveList } from "../freePlay/tripSaves";
import type { GlobalStats } from "../globalStats/globalStats";
import { type SendState, sendStateOf, sendStatus, settled } from "../globalStats/sentMarker";
import { allOrNothing } from "../progress/allOrNothing";
import { readHistory, writeHistory } from "../progress/history";
import { readGameSlot } from "../progress/savedGame";
import type { KeyValueStorage } from "../progress/storage";
import { endSession, eraseAccount, loadAccount } from "./accountClient";
import { unsyncedTrips } from "./accountSync";
import { isAnythingSetAside, setDeviceAside, bringDeviceBack } from "./setAsideDevice";
import {
  forgetSignedInAccount,
  isDeleted,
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

/** What there is to ask about before signing in. */
export type MergeQuestion = {
  /** The account the device last had; a deleted one has no username any more, so it is null. */
  previousUsername: string | null;
  /** Whether there are finished games to mix up. */
  statistics: boolean;
  /** Whether a daily trip is begun and can still be finished: it counts for whoever does. */
  unfinishedTrip: boolean;
};

/** The player's answer, with the question it was given to, for `completeSignIn` to check. */
export type MergeAnswer = {
  how: "merge" | "keep-apart";
  question: MergeQuestion | undefined;
  /** As `mergeQuestion` was given it. */
  openedTrip?: number;
};

export const isSameQuestion = (
  one: MergeQuestion | undefined,
  other: MergeQuestion | undefined,
): boolean =>
  one?.previousUsername === other?.previousUsername &&
  one?.statistics === other?.statistics &&
  one?.unfinishedTrip === other?.unfinishedTrip;

/**
 * Whether signing in to `account` must first ask _Slå ihop_, _Håll isär_ or _Avbryt_: only when the
 * device last had another account, and has games to mix up.
 *
 * `openedTrip` is the trip number of the day the page was opened, which is the trip it plays for as
 * long as it stays open. An unfinished trip from before that is over; a later one is from a tab
 * opened since. Without it, any unfinished trip is asked about.
 */
export function mergeQuestion(
  storage: KeyValueStorage,
  account: AccountName,
  openedTrip = 0,
): MergeQuestion | undefined {
  const previous = readSignedInAccount(storage) ?? readLastAccount(storage);
  if (!previous || (!isDeleted(previous) && previous.id === account.id)) return undefined;
  const history = readHistory(storage);
  const statistics =
    Object.keys(history).length > 0 ||
    finishedTripSaves(storage).length > 0 ||
    finishedItinerarySaves(storage).length > 0;
  const daily = readGameSlot(storage);
  const unfinishedTrip =
    daily !== undefined &&
    daily.tripNumber >= openedTrip &&
    (daily.guesses.length > 0 || daily.hintsTaken > 0) &&
    !history[daily.tripNumber];
  if (!statistics && !unfinishedTrip) return undefined;
  const previousUsername = isDeleted(previous) ? null : previous.username;
  return { previousUsername, statistics, unfinishedTrip };
}

/**
 * Signs the device in, once the browser has the account's session: after a login or a sign-up, and
 * after `mergeQuestion` is answered. `merge` brings the device's player and history into the
 * account, `keep-apart` (_Håll isär_) sets them aside until sign-out. Settles once a first sync has
 * been tried; what that didn't manage, the next one does.
 *
 * All but `signed-in` leave the device as it was. `ask-again`: another tab has ended the login or
 * changed the device since `mergeQuestion`, so the answer may be about someone else's
 * statistics; start over from `checkSession`. `unreachable`: the server couldn't say whether the
 * login still holds, and merging can't be undone. `no-room`: the browser couldn't keep the account.
 * After either, offer to try again, or `cancelSignIn`.
 */
export async function completeSignIn(
  device: AccountDevice,
  { id, username }: AccountName,
  { how, question, openedTrip }: MergeAnswer = { how: "merge", question: undefined },
): Promise<"signed-in" | "ask-again" | "unreachable" | "no-room"> {
  const { storage, fetch, sender, accountSync } = device;
  const outcome = await changeIdentity(device, async () => {
    const session = await loadAccount(fetch, id);
    const questionNow = mergeQuestion(storage, { id, username }, openedTrip);
    if (session.kind === "signed-out" || !isSameQuestion(questionNow, question)) return "ask-again";
    // With nothing asked, a player who lost the connection just after the login is still let in.
    if (session.kind !== "ok" && question) return "unreachable";
    const signedIn = allOrNothing(storage, (kept) => {
      const ended = readSignedInAccount(kept);
      if (how === "keep-apart") setDeviceAside(kept);
      else if (ended?.deleted) forgetCountedSends(kept);
      // What has counted for the account that was here stays there, and only that.
      else if (ended && ended.id !== id)
        settleSaves(kept, (save) => sendStatus(save) === "counted");
      // The player ID, if there is one, is merged by the sync, however often it takes.
      keepLastAccount(kept, undefined);
      forgetSyncMarks(kept);
      keepSignedInAccount(kept, {
        id,
        username,
        historyRevision: null,
        signInId: crypto.randomUUID(),
      });
    });
    return signedIn ? "signed-in" : "no-room";
  });
  if (outcome !== "signed-in") return outcome;
  if ((await accountSync.sync("sign-in")) !== "signed-out") void sender.sweep("join");
  return outcome;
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
 * Signs out, once all that was finished as the account has reached the server: the results can't
 * be sent as anyone else. The history and an unfinished daily trip stay, unless the device's own
 * were set aside: then those come back. The device stays signed in after the rest:
 *
 * - `unsent`: leaving now would lose results (`losesResults`). `losing` leaves all the same, once the
 *   player knows, so that a server that never takes them can't hold anyone.
 * - `session-over`: the server has ended the session with results still unsent, which only signing
 *   in again saves.
 * - `failed`: the server wasn't reached, or the browser had no room for what was to come back.
 */
export async function signOut(
  device: AccountDevice,
  { losing = false } = {},
): Promise<"signed-out" | "unsent" | "session-over" | "failed"> {
  const { storage, fetch, sender, accountSync } = device;
  return accountSync.whileChangingIdentity(async (syncNow) => {
    const synced = await syncNow();
    if (synced === "not-signed-in") return "signed-out";
    if (synced !== "signed-out") await sender.sendBeforeLeaving();
    return sender.whileStopped(async () => {
      const account = readSignedInAccount(storage);
      if (!account) return "signed-out";
      const lost = unsavedResults(device);
      if (lost.length > 0 && !losing) return synced === "signed-out" ? "session-over" : "unsent";
      const reply = await endSession(fetch, account.id);
      // A 401: the browser is no longer signed in to this account, which is as good.
      if (reply.kind !== "ok" && reply.kind !== "signed-out") return "failed";
      // Another tab may have finished a game meanwhile, which nobody has been told of.
      if (unsavedResults(device).some((key) => !lost.includes(key))) return "session-over";
      return leaveAccount(storage) ? "signed-out" : "failed";
    });
  });
}

/**
 * Whether leaving the account now would lose results that signing in to it again would save: those
 * not yet sent, and, when the device's own statistics are to take their place, daily trips not
 * yet synced.
 */
export const losesResults = (device: AccountDevice): boolean => unsavedResults(device).length > 0;

/** The results `losesResults` is about, by key. */
function unsavedResults({ storage, sender }: AccountDevice): string[] {
  const account = readSignedInAccount(storage);
  // Nobody can sign in to a deleted one again.
  if (!account || account.deleted) return [];
  const unsynced = isAnythingSetAside(storage) ? unsyncedTrips(readHistory(storage)) : [];
  return [
    ...unsynced.map(({ trip }) => `history:${trip}`),
    ...sender.unsent().map(({ key }) => key),
  ];
}

/**
 * Whether the account's history here has trips the server wouldn't take, so that they are nowhere
 * else and go when the device's own statistics come back.
 */
export const hasRefusedTrips = (storage: KeyValueStorage): boolean =>
  Object.values(readHistory(storage)).some((entry) => entry?.synced === "refused");

/**
 * _Fortsätt utan konto_, once the session has ended: leaves the account as signing out does, without
 * the server. It also brings back what is still set aside on a device that has no account.
 * Otherwise nothing changes. `losing`: it `losesResults`, and the player hasn't been told, which
 * the option of the same name says they have. `no-room`: the browser had none for what was to
 * come back.
 */
export const continueWithoutAccount = (
  device: AccountDevice,
  { losing = false } = {},
): Promise<"left" | "losing" | "no-room"> =>
  changeIdentity(device, async () => {
    if (!losing && losesResults(device)) return "losing";
    return leaveAccount(device.storage) ? "left" : "no-room";
  });

/**
 * Deletes the account and everything the server holds for it. The device's statistics stay, or
 * those set aside come back, and then the account's go, synced or not. Without room for that in the
 * browser, the device keeps the account marked as deleted, until _Fortsätt utan konto_.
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
    if (!leaveAccount(storage, { erased: true })) {
      const { id, username } = account;
      // Shorter than what it takes the place of, so there is room.
      keepSignedInAccount(storage, { id, username, historyRevision: null, deleted: true });
    }
    return "deleted";
  });
}

const changeIdentity = <T>({ accountSync, sender }: AccountDevice, change: () => Promise<T>) =>
  accountSync.whileChangingIdentity(() => sender.whileStopped(change));

/**
 * Makes the device one without an account: as it was if that was set aside, else with the history
 * it has. No result finished as the account can then be sent as anyone else, unless the account is
 * `erased` with nothing set aside: what is on the device is then all its own, as on _Lämna global
 * statistik_. False when there was no room, and then nothing has changed.
 */
function leaveAccount(storage: KeyValueStorage, { erased = false } = {}): boolean {
  return allOrNothing(storage, (kept) => {
    if (isAnythingSetAside(kept)) {
      bringDeviceBack(kept);
      return;
    }
    const account = readSignedInAccount(kept);
    if (!account) return;
    forgetSyncMarks(kept);
    if (erased || account.deleted) {
      keepLastAccount(kept, { deleted: true });
      forgetCountedSends(kept);
    } else {
      keepLastAccount(kept, account);
      settleDailyResults(kept);
      settleSaves(kept);
    }
    forgetSignedInAccount(kept);
  });
}

/**
 * Once the account they counted for is deleted: a later _Gå med_ sends them again. Daily results
 * keep their marks, as the counts they are in remain.
 */
function forgetCountedSends(storage: KeyValueStorage): void {
  forgetCountedTripSends(storage);
  forgetCountedItinerarySends(storage);
}

/** Settles the free-play trips and resplans finished on the device, or those that `which` says. */
function settleSaves(storage: KeyValueStorage, which: (save: SendState) => boolean = () => true) {
  const settleList = <Save extends SendState>(list: SaveList<Save>) =>
    list.rewrite(storage, (saves) =>
      saves.map((save) =>
        list.isFinished(save) && which(save)
          ? withSendState(save, settled(sendStateOf(save)))
          : save,
      ),
    );
  settleList(tripSaveList);
  settleList(itinerarySaveList);
}

/** Settles the daily results that never counted; nothing makes a counted one unsent. */
function settleDailyResults(storage: KeyValueStorage): void {
  const history = Object.entries(readHistory(storage));
  if (history.every(([, entry]) => !entry || sendStatus(entry) === "counted")) return;
  writeHistory(
    storage,
    Object.fromEntries(
      history.map(([trip, entry]) => [
        trip,
        !entry || sendStatus(entry) === "counted"
          ? entry
          : withSendState(entry, settled(sendStateOf(entry))),
      ]),
    ),
  );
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

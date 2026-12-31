import {
  MAX_SYNC_BODY_BYTES,
  MAX_SYNC_ENTRIES,
  type SyncedHistoryEntry,
  type SyncedTrip,
  type SyncRequest,
  type SyncResponse,
} from "../api/accountContract";
import type { ApiFetch } from "../globalStats/apiClient";
import { PLAYER_KEY, readPlayerId } from "../globalStats/playerId";
import type { ResultSender, SweepLocks } from "../globalStats/resultSender";
import { answered, forgetRejected } from "../globalStats/sentMarker";
import { itinerarySaveList } from "../freePlay/itinerarySaves";
import { tripSaveList } from "../freePlay/tripSaves";
import { type History, type HistoryEntry, readHistory, writeHistory } from "../progress/history";
import { readGameSlot, slotHolds } from "../progress/savedGame";
import { type KeyValueStorage, removeKey } from "../progress/storage";
import { mergeDevicePlayer, syncHistory } from "./accountClient";
import { SIGNED_IN_ACCOUNT_KEY } from "./accountsShown";
import {
  keepSignedInAccount,
  readSignedInAccount,
  type SignedInAccount,
  storedSignIn,
} from "./signedInAccount";

/** What starts a sync. A finish and a sign-in wait their turn; the others skip it if one runs. */
export type SyncTrigger = "load" | "online" | "finish" | "sign-in";

/**
 * How a sync went. `signed-out`: the server says the session is over; nothing more is asked until
 * the page loads again or the player signs in, here or in another tab. `failed`: tried again at the next trigger.
 * `busy`: another tab, or this one, is already at it.
 */
export type SyncOutcome = "synced" | "not-signed-in" | "signed-out" | "failed" | "busy";

export type AccountSync = {
  /**
   * Sends the daily trips finished since last time and takes in what other devices have finished;
   * the first game of each trip to reach the account stays. Before that, merges a player ID left
   * beside the account.
   * Without an account on the device it does nothing at all.
   */
  sync(trigger: SyncTrigger): Promise<SyncOutcome>;
  /** Whether the server has said that the session is over, and nobody has signed in since. */
  signedOut(): boolean;
  /** How many friend requests waited for an answer at the last sync; 0 before one. */
  friendRequests(): number;
  /**
   * Whether the account hadn't been asked about its profile at the last sync; false before one, and
   * when the server doesn't say.
   */
  asksAboutProfile(): boolean;
  /**
   * Called after each sync that got an answer, and when who the device is signed in as changes,
   * here or in another tab, so open views read the storage afresh.
   */
  subscribe(listener: () => void): () => void;
  /**
   * Runs `change`, which may change who the device is, while no tab syncs; it gets a sync to run
   * itself. Change it only inside the sender's `whileStopped`, always taken inside this.
   */
  whileChangingIdentity<T>(change: (syncNow: () => Promise<SyncOutcome>) => Promise<T>): Promise<T>;
};

const SYNC_LOCK = "akle:sync";

export function createAccountSync({
  storage,
  fetch,
  sender,
  locks = (globalThis.navigator?.locks as SweepLocks | undefined) ?? locksWithinTab(),
  otherTabs = globalThis.window,
}: {
  storage: KeyValueStorage;
  fetch: ApiFetch;
  sender: ResultSender;
  locks?: SweepLocks;
  /** Where the browser tells of other tabs' storage changes: the window's `storage` events. */
  otherTabs?: Pick<Window, "addEventListener" | "removeEventListener">;
}): AccountSync {
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  /** The sign-in the server said was over, as `storedSignIn`. */
  let overSignIn: string | undefined;
  const isOver = () =>
    readSignedInAccount(storage)?.deleted === true ||
    (overSignIn !== undefined && storedSignIn(storage) === overSignIn);
  /** What the last sync said waits for an answer, and whose account it was. */
  let waiting = { accountId: "", friendRequests: 0, askAboutProfile: false };
  const waitingNow = () =>
    readSignedInAccount(storage)?.id === waiting.accountId ? waiting : undefined;

  /** Whether the device still has the account a request was made for: else its reply is dropped. */
  const stillOn = (account: SignedInAccount) => readSignedInAccount(storage)?.id === account.id;

  function endedFor(account: SignedInAccount): SyncOutcome {
    if (!stillOn(account)) return "failed";
    overSignIn = storedSignIn(storage) ?? undefined;
    notify();
    return "signed-out";
  }

  /** Merges the player ID an old tab, or an interrupted sign-in, left beside the account. */
  async function mergeLeftoverPlayer(account: SignedInAccount): Promise<SyncOutcome> {
    const playerId = readPlayerId(storage);
    if (playerId === undefined) return "synced";
    return sender.whileStopped(async () => {
      const reply = await mergeDevicePlayer(fetch, account.id, playerId);
      if (reply.kind === "signed-out") return endedFor(account);
      // Another account has it (409), or no server ever could have (400): it's no use here.
      const useless = reply.kind === "refused" && (reply.status === 409 || reply.status === 400);
      if ((reply.kind !== "ok" && !useless) || !stillOn(account)) return "failed";
      if (readPlayerId(storage) === playerId) removeKey(storage, PLAYER_KEY);
      // The app before accounts took the 401 for a merged player as a refusal of the result.
      forgetRejectedSends(storage);
      return "synced";
    });
  }

  async function syncNow(): Promise<SyncOutcome> {
    const account = readSignedInAccount(storage);
    if (!account) return "not-signed-in";
    if (isOver()) return "signed-out";
    const merged = await mergeLeftoverPlayer(account);
    if (merged !== "synced") return merged;

    // Each trip goes out once in a run, so one the server says nothing about can't go on forever.
    const sentTrips = new Set<number>();
    for (;;) {
      const current = readSignedInAccount(storage);
      if (current?.id !== account.id) return "failed";
      const unsent = unsyncedTrips(readHistory(storage)).filter(({ trip }) => !sentTrips.has(trip));
      if (unsent.length === 0 && sentTrips.size > 0) return "synced";
      const entries = firstRequestful(withGuessesFromGameSlot(storage, unsent));
      for (const { trip } of entries) sentTrips.add(trip);
      const reply = await syncHistory(fetch, account.id, {
        revision: current.historyRevision,
        entries,
      });
      if (reply.kind === "signed-out") return endedFor(account);
      if (reply.kind !== "ok" || !stillOn(account)) return "failed";
      if (!takeIn(reply.value, entries, account)) return "failed";
      if (entries.length === 0) return "synced";
    }
  }

  /** Keeps what the server answered to `sent`; false when the browser wouldn't store it. */
  function takeIn(reply: SyncResponse, sent: SyncedTrip[], account: SignedInAccount): boolean {
    // Read afresh: a trip may have been finished while the reply was on its way.
    const history = readHistory(storage);
    if (!writeHistory(storage, withReply(history, reply, sent))) return false;
    const { signInId } = readSignedInAccount(storage) ?? {};
    waiting = {
      accountId: account.id,
      friendRequests: reply.friendRequests,
      // A Worker from before profiles leaves it out.
      askAboutProfile: reply.askAboutProfile === true,
    };
    keepSignedInAccount(storage, {
      id: account.id,
      username: reply.username,
      historyRevision: reply.revision,
      ...(signInId !== undefined && { signInId }),
    });
    notify();
    return true;
  }

  return {
    async sync(trigger) {
      if (!readSignedInAccount(storage)) return "not-signed-in";
      const waits = trigger === "finish" || trigger === "sign-in";
      return locks.request<SyncOutcome>(SYNC_LOCK, waits ? {} : { ifAvailable: true }, (lock) =>
        lock ? syncNow() : Promise.resolve("busy"),
      );
    },
    signedOut: isOver,
    friendRequests: () => waitingNow()?.friendRequests ?? 0,
    asksAboutProfile: () => waitingNow()?.askAboutProfile ?? false,
    subscribe(listener) {
      listeners.add(listener);
      const onStorage = (event: StorageEvent) => {
        const signedInOrOut = event.key === SIGNED_IN_ACCOUNT_KEY || event.key === null;
        if (signedInOrOut || readSignedInAccount(storage)) listener();
      };
      otherTabs?.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        otherTabs?.removeEventListener("storage", onStorage);
      };
    },
    whileChangingIdentity: (change) =>
      locks.request(SYNC_LOCK, {}, async () => {
        try {
          return await change(syncNow);
        } finally {
          overSignIn = undefined;
          notify();
        }
      }),
  };
}

/** Longer than any game's emoji line, far below what would crowd others out of a request. */
const LONGEST_EMOJI_LINE = 200;

/**
 * The finished trips the account hasn't answered for, as they're sent. Refused ones aren't sent
 * again, nor damaged ones, which no server could take.
 */
export function unsyncedTrips(history: History): SyncedTrip[] {
  return Object.entries(history)
    .filter(
      ([key, entry]) =>
        String(Number(key)) === key &&
        typeof entry?.emojiLine === "string" &&
        entry.emojiLine.length <= LONGEST_EMOJI_LINE &&
        !entry.synced,
    )
    .map(([key, { emojiLine, hintsUsed, guesses }]) => ({
      trip: Number(key),
      emojiLine,
      hints: hintsUsed,
      ...(guesses && { guesses }),
    }));
}

/**
 * The trips with today's guesses, for one finished before the device had an account: its entry has
 * none, but the game slot still does.
 */
function withGuessesFromGameSlot(storage: KeyValueStorage, trips: SyncedTrip[]): SyncedTrip[] {
  const slot = readGameSlot(storage);
  return trips.map((trip) =>
    !trip.guesses && slotHolds(slot, trip) ? { ...trip, guesses: slot.guesses } : trip,
  );
}

const utf8Bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;

/** As many of `trips`, from the first, as one request takes. */
function firstRequestful(trips: SyncedTrip[]): SyncedTrip[] {
  let bytes = utf8Bytes({ revision: Number.MAX_SAFE_INTEGER, entries: [] } satisfies SyncRequest);
  const over = trips.slice(0, MAX_SYNC_ENTRIES).findIndex((trip) => {
    bytes += utf8Bytes(trip) + 1;
    return bytes > MAX_SYNC_BODY_BYTES;
  });
  return trips.slice(0, over === -1 ? MAX_SYNC_ENTRIES : over);
}

/** The device's history with the server's answer to `sent` taken in: its games count, whatever is here. */
function withReply(history: History, reply: SyncResponse, sent: SyncedTrip[]): History {
  const updated = { ...history };
  const refused = new Set(reply.rejected);
  for (const trip of sent) {
    const entry = history[trip.trip];
    if (!entry || !isSameGame(entry, trip)) continue;
    if (refused.has(trip.trip)) updated[trip.trip] = { ...entry, synced: "refused" };
    else if (!reply.entries) updated[trip.trip] = { ...entry, synced: true };
  }
  for (const stored of reply.entries ?? []) {
    const entry = updated[stored.trip];
    updated[stored.trip] =
      entry && isSameGame(entry, stored)
        ? { ...(stored.guesses && { guesses: stored.guesses }), ...entry, synced: true }
        : accountEntry(stored);
  }
  return updated;
}

const isSameGame = (entry: HistoryEntry, trip: SyncedTrip) =>
  entry.emojiLine === trip.emojiLine && entry.hintsUsed === trip.hints;

/** A trip as the account has it. The device that finished it sends it to the pool, not this one. */
const accountEntry = ({
  won,
  extra,
  perfect,
  hints,
  emojiLine,
  guesses,
}: SyncedHistoryEntry): HistoryEntry => ({
  won,
  extra,
  perfect,
  hintsUsed: hints,
  emojiLine,
  ...(guesses && { guesses }),
  ...answered("duplicate"),
  synced: true,
});

/** Makes every result the server refused unsent again, of every kind of play. */
function forgetRejectedSends(storage: KeyValueStorage): void {
  const history = Object.entries(readHistory(storage));
  writeHistory(
    storage,
    Object.fromEntries(history.map(([trip, entry]) => [trip, entry && forgetRejected(entry)])),
  );
  tripSaveList.rewrite(storage, (saves) => saves.map(forgetRejected));
  itinerarySaveList.rewrite(storage, (saves) => saves.map(forgetRejected));
}

/** For a browser without `navigator.locks`: takes turns within the tab, which is all it can do. */
function locksWithinTab(): SweepLocks {
  const turns = new Map<string, Promise<unknown>>();
  return {
    async request(name, { ifAvailable }, callback) {
      const before = turns.get(name);
      if (before && ifAvailable) return callback(null);
      const turn = (before ?? Promise.resolve()).catch(() => {}).then(() => callback({ name }));
      turns.set(name, turn);
      try {
        return await turn;
      } finally {
        if (turns.get(name) === turn) turns.delete(name);
      }
    },
  };
}

import type { AccountName } from "../api/accountContract";
import { changeEveryItinerarySendState, isFinishedItinerary } from "../freePlay/itinerarySaves";
import { changeEveryTripSendState } from "../freePlay/tripSaves";
import { itineraryResultKey } from "../globalStats/itineraryResults";
import { PLAYER_KEY, readPlayerId } from "../globalStats/playerId";
import { answered, type SendState, sendStatus } from "../globalStats/sentMarker";
import { tripResultKey } from "../globalStats/tripResults";
import { type History, readHistory, writeHistory } from "../progress/history";
import { GAME_KEY, readGameSlot } from "../progress/savedGame";
import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";
import { keepLastAccount, readLastAccount, readSignedInAccount } from "./signedInAccount";

/*
 * What _Håll isär_ sets aside: the device as it was, so that another account can sign in without
 * the two mixing, brought back when that account leaves.
 */

/** Where the device keeps what is set aside, the latest last; usually nothing, or one. */
const PARKED_KEY = "akle:parked";

type ParkedDevice = {
  /** The player ID, for a device that had joined. */
  playerId?: string;
  /** The account the device had been signed in to, if any. */
  lastAccount?: AccountName;
  /** The whole history, marks and all. */
  history: History;
  /** The send state of each finished free-play trip and resplan that wasn't counted, by its key. */
  unsentSaves: Record<string, SendState>;
  /** The daily game slot, when its game is in `history`. */
  game?: unknown;
};

function readParked(storage: KeyValueStorage): ParkedDevice[] {
  const stored = readJson(storage, PARKED_KEY);
  return Array.isArray(stored) ? (stored as ParkedDevice[]) : [];
}

function writeParked(storage: KeyValueStorage, parked: ParkedDevice[]): boolean {
  if (parked.length > 0) return writeJson(storage, PARKED_KEY, parked);
  removeKey(storage, PARKED_KEY);
  return true;
}

/** Whether statistics of the device's own are set aside, to come back at sign-out. */
export const isAnythingParked = (storage: KeyValueStorage): boolean =>
  readParked(storage).length > 0;

/**
 * Sets the device's player, history and unsent results aside, leaving it with no history and
 * nothing to send. The free-play and resplan saves stay in their lists. False when there was no
 * room, and then nothing has changed.
 */
export function parkDevice(storage: KeyValueStorage): boolean {
  const others = readParked(storage);
  const playerId = readPlayerId(storage);
  const lastAccount = readSignedInAccount(storage) ?? readLastAccount(storage);
  const history = readHistory(storage);
  const slot = readGameSlot(storage);
  const slotIsRecorded = slot !== undefined && history[slot.tripNumber] !== undefined;
  const parked: ParkedDevice = {
    ...(playerId !== undefined && { playerId }),
    ...(lastAccount && { lastAccount: { id: lastAccount.id, username: lastAccount.username } }),
    history,
    unsentSaves: uncountedSaves(storage),
    ...(slotIsRecorded && { game: readJson(storage, GAME_KEY) }),
  };
  if (!writeParked(storage, [...others, parked])) return false;
  // Emptied first: that makes the room the marks may need.
  writeHistory(storage, {});
  changeSaves(storage, (key, state) => (key in parked.unsentSaves ? answered("duplicate") : state));
  if (Object.keys(uncountedSaves(storage)).length > 0) {
    writeParked(storage, others);
    restoreSaves(storage, parked);
    writeHistory(storage, history);
    return false;
  }
  // A finished game left in the slot would be recorded again, as the next account's.
  if (slotIsRecorded) removeKey(storage, GAME_KEY);
  removeKey(storage, PLAYER_KEY);
  return true;
}

/**
 * Brings back what was last set aside in place of the account's history, with the account's games
 * that are only on this device added where it has none of its own. False when there was no room, and
 * then nothing has changed.
 */
export function unparkDevice(storage: KeyValueStorage): boolean {
  const all = readParked(storage);
  const parked = all.at(-1);
  if (!parked) return true;
  const leaving = readHistory(storage);
  const onlyHere = Object.entries(leaving)
    .filter(([, entry]) => entry.synced !== true)
    .map(([trip, { synced: _synced, ...entry }]) => [trip, entry]);
  if (!writeHistory(storage, { ...Object.fromEntries(onlyHere), ...parked.history })) return false;

  const slot = readGameSlot(storage);
  if (parked.game !== undefined) writeJson(storage, GAME_KEY, parked.game);
  else if (slot && leaving[slot.tripNumber] !== undefined) removeKey(storage, GAME_KEY);
  restoreSaves(storage, parked);
  if (parked.playerId !== undefined) writeJson(storage, PLAYER_KEY, parked.playerId);
  keepLastAccount(storage, parked.lastAccount);
  writeParked(storage, all.slice(0, -1));
  return true;
}

/**
 * The finished saves the server hasn't counted, by result key, with where each stands. One from
 * before saves said whether they were finished is among them, as it may turn out to be.
 */
function uncountedSaves(storage: KeyValueStorage): Record<string, SendState> {
  const uncounted: Record<string, SendState> = {};
  changeSaves(storage, (key, state) => {
    if (sendStatus(state) !== "counted") uncounted[key] = state;
    return state;
  });
  return uncounted;
}

/** Gives the saves their send states back, but for any played, and answered, since. */
function restoreSaves(storage: KeyValueStorage, { unsentSaves }: ParkedDevice): void {
  changeSaves(storage, (key, state) =>
    state.sent?.answer === "duplicate" ? (unsentSaves[key] ?? state) : state,
  );
}

/** Replaces the send state of every free-play trip and resplan that isn't known to be unfinished. */
function changeSaves(
  storage: KeyValueStorage,
  change: (key: string, state: SendState) => SendState,
): void {
  changeEveryTripSendState(storage, (state, { versionOrdinal, trip, finished }) =>
    finished === false ? state : change(tripResultKey(versionOrdinal, trip), state),
  );
  changeEveryItinerarySendState(storage, (state, save) =>
    isFinishedItinerary(save) ? change(itineraryResultKey(save), state) : state,
  );
}

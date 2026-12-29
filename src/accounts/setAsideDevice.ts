import { itinerarySaveList, type StoredItinerarySave } from "../freePlay/itinerarySaves";
import { type SaveList, withSendState } from "../freePlay/savedGames";
import { type StoredTripSave, tripSaveList } from "../freePlay/tripSaves";
import { PLAYER_KEY, readPlayerId } from "../globalStats/playerId";
import {
  answered,
  type SendState,
  sendStateOf,
  sendStatus,
  settled,
} from "../globalStats/sentMarker";
import { type History, readHistory, writeHistory } from "../progress/history";
import { GAME_KEY } from "../progress/savedGame";
import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";
import {
  forgetSignedInAccount,
  keepLastAccount,
  keepSignedInAccount,
  type LastAccount,
  readLastAccount,
  readSignedInAccount,
  type SignedInAccount,
} from "./signedInAccount";

/*
 * What _Håll isär_ sets aside: the device as it was, so that another account can sign in without
 * the two mixing, brought back when that account leaves. Run these in `allOrNothing`: they don't
 * say whether the browser had room.
 */

/** Where the device keeps what is set aside, the latest last; usually nothing, or one. */
const SET_ASIDE_KEY = "akle:set-aside";

type SetAsideDevice = {
  /** The player ID, for a device that had joined. */
  playerId?: string;
  /** The account the device had, whose session was over. */
  account?: SignedInAccount;
  /** The account the device had last signed out from. */
  lastAccount?: LastAccount;
  /** The whole history, marks and all. */
  history: History;
  /**
   * The finished free-play trips and resplans the server hadn't counted. Whole, as playing on may
   * put another game in their place in the lists, or push them out.
   */
  trips: StoredTripSave[];
  itineraries: StoredItinerarySave[];
  /** The daily game slot as stored; its game is dropped as ever once its day is over. */
  game?: unknown;
};

function readSetAside(storage: KeyValueStorage): SetAsideDevice[] {
  const stored = readJson(storage, SET_ASIDE_KEY);
  return Array.isArray(stored) ? (stored as SetAsideDevice[]) : [];
}

function writeSetAside(storage: KeyValueStorage, aside: SetAsideDevice[]): void {
  if (aside.length > 0) writeJson(storage, SET_ASIDE_KEY, aside);
  else removeKey(storage, SET_ASIDE_KEY);
}

/** Whether statistics of the device's own are set aside, to come back at sign-out. */
export const isAnythingSetAside = (storage: KeyValueStorage): boolean =>
  readSetAside(storage).length > 0;

/**
 * Sets the device's player or account, its history, its daily game and its results aside, leaving
 * it with none of them and nothing to send. The free-play and resplan saves stay in their lists,
 * marked so that they are told from those of whoever plays next.
 */
export function setDeviceAside(storage: KeyValueStorage): void {
  const others = readSetAside(storage);
  const playerId = readPlayerId(storage);
  const account = readSignedInAccount(storage);
  const lastAccount = readLastAccount(storage);
  const game = readJson(storage, GAME_KEY);
  const depth = others.length + 1;
  const aside: SetAsideDevice = {
    ...(playerId !== undefined && { playerId }),
    ...(account && { account }),
    ...(lastAccount && { lastAccount }),
    history: readHistory(storage),
    trips: setSavesAside(storage, tripSaveList, depth),
    itineraries: setSavesAside(storage, itinerarySaveList, depth),
    ...(game !== undefined && { game }),
  };
  writeSetAside(storage, [...others, aside]);
  writeHistory(storage, {});
  removeKey(storage, GAME_KEY);
  removeKey(storage, PLAYER_KEY);
}

/**
 * Brings back what was last set aside, in place of all that the leaving account had; its
 * results in the lists are settled. A device that has no account by then keeps what it has
 * finished itself beside what comes back.
 */
export function bringDeviceBack(storage: KeyValueStorage): void {
  const all = readSetAside(storage);
  const aside = all.at(-1);
  if (!aside) return;
  const leaving = readSignedInAccount(storage) !== undefined;
  writeHistory(storage, { ...(!leaving && readHistory(storage)), ...aside.history });
  if (aside.game !== undefined) writeJson(storage, GAME_KEY, aside.game);
  else if (leaving) removeKey(storage, GAME_KEY);
  bringSavesBack(storage, tripSaveList, aside.trips, all.length, leaving);
  bringSavesBack(storage, itinerarySaveList, aside.itineraries, all.length, leaving);
  if (aside.playerId !== undefined) writeJson(storage, PLAYER_KEY, aside.playerId);
  keepLastAccount(storage, aside.lastAccount);
  writeSetAside(storage, all.slice(0, -1));
  // Last, as it is what other tabs go by.
  if (aside.account) keepSignedInAccount(storage, aside.account);
  else forgetSignedInAccount(storage);
}

/** Marks every finished save of the device's own, and gives those the server hasn't counted. */
function setSavesAside<Save extends SendState>(
  storage: KeyValueStorage,
  list: SaveList<Save>,
  depth: number,
): Save[] {
  const uncounted: Save[] = [];
  list.rewrite(storage, (saves) =>
    saves.map((save) => {
      if (!list.isFinished(save) || isSpokenFor(save)) return save;
      const counted = sendStatus(save) === "counted";
      if (!counted) uncounted.push(save);
      const { sent } = counted ? save : answered("duplicate");
      return withSendState(save, { sent: { ...sent!, setAside: depth } });
    }),
  );
  return uncounted;
}

/** Undoes `setSavesAside`, and settles the finished saves that came since if `settleOthers`. */
function bringSavesBack<Save extends SendState>(
  storage: KeyValueStorage,
  list: SaveList<Save>,
  uncounted: Save[],
  depth: number,
  settleOthers: boolean,
): void {
  list.rewrite(storage, (saves) => {
    const missing = new Set(uncounted);
    const back = saves.map((save) => {
      const own = uncounted.find((other) => list.isSameLink(save, other));
      if (own) missing.delete(own);
      if (save.sent?.setAside === depth) {
        const { setAside: _setAside, ...sent } = save.sent;
        return withSendState(save, own ? sendStateOf(own) : { sent });
      }
      // Another game has taken its place.
      if (own) return own;
      return settleOthers && list.isFinished(save) && !isSpokenFor(save)
        ? withSendState(save, settled(sendStateOf(save)))
        : save;
    });
    return [...missing, ...back];
  });
}

/** Whether a save is set aside, or is an account's that has left. */
const isSpokenFor = ({ sent }: SendState) => sent?.setAside !== undefined || sent?.settled === true;

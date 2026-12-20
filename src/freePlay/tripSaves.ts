import { type Game, reviewGame } from "../engine/game";
import type { GraphVersion } from "../graph/graphVersion";
import { forgetCounted, type SendState, sendStateOf } from "../globalStats/sentMarker";
import { type KeyValueStorage, readJson, writeJson } from "../progress/storage";
import type { PinnedVersion } from "./currentVersion";
import type { DistanceRange } from "./draw";
import type { LinkedTrip } from "./linkPayload";
import {
  markPlayed,
  putSave,
  readSaves,
  type SavedGameKind,
  updateEverySave,
  updateSave,
} from "./savedGames";
import {
  isCount,
  isDistanceRange,
  isRecord,
  readTrip,
  restoreStoredGame,
  sameTrip,
  type StoredGame,
  storeGame,
  storeRange,
  storeTrip,
} from "./storedGame";

/**
 * A trip's save as stored: a free-play trip, finished or not, on the version it's pinned to.
 * `game` holds the whole game state; a mode that keeps more (a give-up, a start time, timeouts)
 * adds its own optional fields there.
 */
export type StoredTripSave = {
  versionOrdinal: number;
  trip: LinkedTrip;
  drawn: boolean;
  range?: DistanceRange;
  game: StoredGame;
  /**
   * Whether the game is over, so finished saves can be told apart without the graph. Saves kept
   * before it was added lack it until {@link flagFinishedTripSaves} or playing again sets it.
   */
  finished?: boolean;
} & SendState;

/** The trips kept: the 100 most recently played, each its link's one save. */
const TRIP_SAVES: SavedGameKind<StoredTripSave> = {
  key: "akle:free-play-trips",
  legacySlotKey: "akle:free-play-trip",
  cap: 100,
  readSave: readTripSave,
};

/** A free-play trip as its save keeps it: its pinned version, its game and how it was set up. */
export type SavedTrip = {
  versionOrdinal: number;
  trip: LinkedTrip;
  game: Game;
  /** Drawn at random, so its result offers Slumpa ny resa. */
  drawn: boolean;
  /** The distance range a drawn trip was drawn from, which Slumpa ny resa draws from again. */
  range?: DistanceRange;
  /** Whether the game is over. */
  finished?: boolean;
};

/** A trip opened again from its save: its game and how it was set up. */
export type ResumedTrip = Pick<SavedTrip, "game" | "drawn" | "range">;

/**
 * Keeps a trip's save, replacing the one its link had and making it the most recently played;
 * other trips' saves stay, but for the least recently played past the cap.
 */
export function saveTrip(storage: KeyValueStorage, saved: SavedTrip): void {
  const { versionOrdinal, trip, game, drawn, range, finished } = saved;
  const isSave = (other: StoredTripSave) => isSaveOf(other, versionOrdinal, trip);
  const storedGame = storeGame(game);
  // What the server answered belongs to this very game; a new game of the link starts unsent.
  const previous = readSaves(storage, TRIP_SAVES).find(isSave);
  const sameGame = previous && JSON.stringify(previous.game) === JSON.stringify(storedGame);
  const stored: StoredTripSave = {
    versionOrdinal,
    trip: storeTrip(trip),
    drawn,
    ...(range && { range: storeRange(range) }),
    game: storedGame,
    finished: finished === true,
    ...(sameGame && sendStateOf(previous)),
  };
  putSave(storage, TRIP_SAVES, stored, isSave);
}

/** The finished trip saves, most recently played first. */
export function finishedTripSaves(storage: KeyValueStorage): StoredTripSave[] {
  return readSaves(storage, TRIP_SAVES).filter((save) => save.finished);
}

/**
 * Sets `finished` on every save kept before saves carried it, replaying each on the graph version
 * it's pinned to, so a finished one is sent like any other. A save whose version can't be
 * loaded keeps waiting; one that can't be restored there counts as unfinished.
 */
export async function flagFinishedTripSaves(
  storage: KeyValueStorage,
  loadVersion: (ordinal: number) => Promise<GraphVersion | undefined>,
): Promise<void> {
  const unflagged = readSaves(storage, TRIP_SAVES).filter((save) => save.finished === undefined);
  const graphs = new Map<number, Promise<GraphVersion | undefined>>();
  for (const save of unflagged) {
    const { versionOrdinal, trip } = save;
    if (!graphs.has(versionOrdinal)) {
      graphs.set(
        versionOrdinal,
        loadVersion(versionOrdinal).catch(() => undefined),
      );
    }
    const graph = await graphs.get(versionOrdinal);
    if (graph === undefined) continue;
    const game = restoreStoredGame(graph, trip, trip.mode, save.game);
    const finished = game !== undefined && reviewGame(graph, game).status !== "playing";
    updateSave(
      storage,
      TRIP_SAVES,
      (other) => isSaveOf(other, versionOrdinal, trip) && other.finished === undefined,
      (other) => ({ ...other, finished }),
    );
  }
}

/** The send state of this trip's save, or undefined without a save. */
export function tripSendState(
  storage: KeyValueStorage,
  versionOrdinal: number,
  trip: LinkedTrip,
): SendState | undefined {
  const save = readSaves(storage, TRIP_SAVES).find((other) =>
    isSaveOf(other, versionOrdinal, trip),
  );
  return save && sendStateOf(save);
}

/**
 * Replaces the send state of this trip's save with `change` of the state stored now, leaving
 * the save's place in the list and its other fields as they are.
 */
export function updateTripSendState(
  storage: KeyValueStorage,
  versionOrdinal: number,
  trip: LinkedTrip,
  change: (state: SendState) => SendState,
): void {
  updateSave(
    storage,
    TRIP_SAVES,
    (save) => isSaveOf(save, versionOrdinal, trip),
    (save) => {
      const { sent: _sent, failedSends: _failed, ...rest } = save;
      return { ...rest, ...change(sendStateOf(save)) };
    },
  );
}

/**
 * The most recently played trip and the version ordinal it's pinned to; undefined with no
 * readable save.
 */
export function latestTrip(
  storage: KeyValueStorage,
): { versionOrdinal: number; trip: LinkedTrip } | undefined {
  const [latest] = readSaves(storage, TRIP_SAVES);
  return latest && { versionOrdinal: latest.versionOrdinal, trip: latest.trip };
}

/**
 * The saved game of exactly this trip on this version: the same endpoints, mode, thinking time
 * and version, however its link was spelled, played under its mode's rules. Its guesses, hints
 * and give-up are checked against the version's graph; a range out of shape is dropped. Opening
 * it makes it the most recently played. Undefined for a trip with no readable save.
 */
export function resumeTrip(
  storage: KeyValueStorage,
  version: PinnedVersion,
  trip: LinkedTrip,
): ResumedTrip | undefined {
  const isSave = (save: StoredTripSave) => isSaveOf(save, version.ordinal, trip);
  const save = readSaves(storage, TRIP_SAVES).find(isSave);
  if (save === undefined) return undefined;
  const game = restoreStoredGame(version.graph, trip, trip.mode, save.game);
  if (game === undefined) return undefined;
  markPlayed(storage, TRIP_SAVES, isSave);
  return { game, drawn: save.drawn, ...(save.range && { range: save.range }) };
}

function isSaveOf(save: StoredTripSave, versionOrdinal: number, trip: LinkedTrip): boolean {
  return save.versionOrdinal === versionOrdinal && sameTrip(save.trip, trip);
}

const DRAWN_AT_STARTA_KEY = "akle:free-play-drawn-at-starta";

/**
 * Notes, for this browser session, the range the trip behind Starta at `link` was drawn from:
 * a trip gets its save only at Starta, so a reload or Back and Forward over the gate would
 * otherwise forget that it was drawn.
 */
export function noteDrawnAtStarta(
  sessionStorage: KeyValueStorage,
  link: string,
  range: DistanceRange,
): void {
  writeJson(sessionStorage, DRAWN_AT_STARTA_KEY, { link, range: storeRange(range) });
}

/** The range the trip behind Starta at `link` was drawn from, when noted this session. */
export function drawnAtStarta(
  sessionStorage: KeyValueStorage,
  link: string,
): DistanceRange | undefined {
  const noted = readJson(sessionStorage, DRAWN_AT_STARTA_KEY);
  if (!isRecord(noted) || noted.link !== link || !isDistanceRange(noted.range)) return undefined;
  return storeRange(noted.range);
}

/** A trip's save, when it's whole; any part out of shape makes it unreadable. */
function readTripSave(stored: unknown): StoredTripSave | undefined {
  if (!isRecord(stored)) return undefined;
  const { versionOrdinal, trip, drawn, range, game, finished, sent, failedSends } = stored;
  if (!isCount(versionOrdinal)) return undefined;
  if (typeof drawn !== "boolean" || !isRecord(game) || !Array.isArray(game.guesses)) {
    return undefined;
  }
  const linkedTrip = readTrip(trip);
  if (linkedTrip === undefined) return undefined;
  return {
    versionOrdinal,
    trip: linkedTrip,
    drawn,
    // Only a convenience for Slumpa ny resa, so one out of shape is dropped, not the trip.
    ...(isDistanceRange(range) && { range: storeRange(range) }),
    game: game as StoredGame,
    ...(typeof finished === "boolean" && { finished }),
    ...(sent !== undefined && { sent: sent as SendState["sent"] }),
    ...(typeof failedSends === "number" && { failedSends }),
  };
}

/**
 * Makes every save the server counted unsent again, for a player who left global statistik:
 * a later _Gå med_ sends them under the new ID. Rejected and given-up marks stay.
 */
export function forgetCountedTripSends(storage: KeyValueStorage): void {
  updateEverySave(storage, TRIP_SAVES, (save) => forgetCounted(save));
}

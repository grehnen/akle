import { type FreePlayTripItem, RESULTS_FORMAT } from "../api/contract";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import type { StoredGame } from "../freePlay/storedGame";
import { finishedTripSaves, updateTripSendState } from "../freePlay/tripSaves";
import type { KeyValueStorage } from "../progress/storage";
import type { ResultSource, UnsentResult } from "./resultSender";
import { awaitsSending } from "./sentMarker";

/** A free-play trip link's payload, which the server keys its board by. */
export const tripLinkPayload = (versionOrdinal: number, trip: LinkedTrip) =>
  encodeLinkPayload({ versionOrdinal, trips: [trip] });

export const tripResultKey = (versionOrdinal: number, trip: LinkedTrip) =>
  `trip:${tripLinkPayload(versionOrdinal, trip)}`;

/** A finished free-play trip as the server takes it: its link and the game, never its outcome. */
export function tripItem(
  versionOrdinal: number,
  trip: LinkedTrip,
  game: StoredGame,
): FreePlayTripItem {
  return {
    format: RESULTS_FORMAT,
    kind: "trip",
    link: tripLinkPayload(versionOrdinal, trip),
    guesses: game.guesses,
    hints: game.hints?.taken ?? 0,
    ...(game.givenUp && { givenUp: true }),
    ...(game.startedAt !== undefined && { startedAt: game.startedAt }),
    ...(game.wonAt !== undefined && { wonAt: game.wonAt }),
    ...(game.guessedAt !== undefined && { guessedAt: game.guessedAt }),
    ...(game.endedAt !== undefined && { endedAt: game.endedAt }),
  };
}

/** A free-play trip's result, kept on its save, which its marker goes with. */
function tripResult(versionOrdinal: number, trip: LinkedTrip, game: StoredGame): UnsentResult {
  return {
    key: tripResultKey(versionOrdinal, trip),
    item: tripItem(versionOrdinal, trip, game),
    guesses: game.guesses.length,
    record(storage, change) {
      updateTripSendState(storage, versionOrdinal, trip, change);
    },
  };
}

/** The finished free-play trips awaiting sending, most recently played first. */
export const unsentTripResults: ResultSource = (storage: KeyValueStorage) =>
  finishedTripSaves(storage)
    .filter(awaitsSending)
    .map(({ versionOrdinal, trip, game }) => tripResult(versionOrdinal, trip, game));

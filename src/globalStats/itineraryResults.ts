import { type ItineraryItem, type ItineraryTripGame, RESULTS_FORMAT } from "../api/contract";
import {
  finishedItinerarySaves,
  type ItineraryIdentity,
  updateItinerarySendState,
} from "../freePlay/itinerarySaves";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import type { StoredGame } from "../freePlay/storedGame";
import type { KeyValueStorage } from "../progress/storage";
import type { ResultSource, UnsentResult } from "./resultSender";
import { awaitsSending } from "./sentMarker";

/** An itinerary link's payload without its title, which the server keys its board by. */
export const itineraryLinkPayload = (versionOrdinal: number, trips: readonly LinkedTrip[]) =>
  encodeLinkPayload({ versionOrdinal, trips: [...trips] });

/**
 * Tells an itinerary's save apart from every other: by its payload and its title, as each title
 * keeps a save of its own, though saves that differ only by title share a board.
 */
export const itineraryResultKey = ({ versionOrdinal, title, trips }: ItineraryIdentity) =>
  `itinerary:${itineraryLinkPayload(versionOrdinal, trips)}:${title ?? ""}`;

/**
 * A finished itinerary as the server takes it: its trips payload, never its title, and each
 * trip's game, never an outcome.
 */
export function itineraryItem(
  versionOrdinal: number,
  trips: readonly LinkedTrip[],
  games: readonly StoredGame[],
): ItineraryItem {
  return {
    format: RESULTS_FORMAT,
    kind: "itinerary",
    link: itineraryLinkPayload(versionOrdinal, trips),
    trips: games.map(tripGame),
  };
}

function tripGame(game: StoredGame): ItineraryTripGame {
  return {
    guesses: game.guesses,
    hints: game.hints?.taken ?? 0,
    ...(game.givenUp && { givenUp: true }),
    // Every trip of an itinerary is stored with its start.
    startedAt: game.startedAt ?? 0,
    ...(game.wonAt !== undefined && { wonAt: game.wonAt }),
    ...(game.guessedAt !== undefined && { guessedAt: game.guessedAt }),
    ...(game.endedAt !== undefined && { endedAt: game.endedAt }),
  };
}

/** How many guesses an itinerary's games hold together, as the server counts them. */
export const itineraryGuesses = (games: readonly { guesses: readonly unknown[] }[]) =>
  games.reduce((total, game) => total + game.guesses.length, 0);

/** A finished itinerary's result, kept on its save, which its marker goes with. */
function itineraryResult(itinerary: ItineraryIdentity, games: readonly StoredGame[]): UnsentResult {
  return {
    key: itineraryResultKey(itinerary),
    item: itineraryItem(itinerary.versionOrdinal, itinerary.trips, games),
    guesses: itineraryGuesses(games),
    record(storage, change) {
      updateItinerarySendState(storage, itinerary, change);
    },
  };
}

/** The finished itineraries awaiting sending, most recently played first. */
export const unsentItineraryResults: ResultSource = (storage: KeyValueStorage) =>
  finishedItinerarySaves(storage)
    .filter(awaitsSending)
    .map(({ versionOrdinal, title, trips, play }) =>
      itineraryResult({ versionOrdinal, ...(title !== undefined && { title }), trips }, play.games),
    );

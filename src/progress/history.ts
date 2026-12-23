import type { DailyTrip } from "../daily/dailyTrip";
import { type Game, type GuessCard, reviewGame } from "../engine/game";
import type { SendState } from "../globalStats/sentMarker";
import type { GraphVersion } from "../graph/graphVersion";
import { betterHistoryEntry } from "./historyMerge";
import { type KeyValueStorage, readJson, writeJson } from "./storage";

const HISTORY_KEY = "akle:history";

/** One finished daily trip, as the stats are derived from it. */
export type HistoryEntry = {
  won: boolean;
  /** Guesses beyond the shortest route on a win; null on a loss. */
  extra: number | null;
  perfect: boolean;
  hintsUsed: number;
  /** One ✅/🟩/🟧/🟥 per counted guess, in guess order. */
  emojiLine: string;
  /**
   * Set while signed in, once the account's history has this game or a better one of the trip;
   * `refused` when the server wouldn't take it, so that it is only here. Unset is yet to be synced.
   */
  synced?: true | "refused";
} & SendState;

export type History = Record<number, HistoryEntry>;

export function emojiLine(cards: readonly Pick<GuessCard, "feedback">[]): string {
  return cards.map((card) => card.feedback).join("");
}

export function readHistory(storage: KeyValueStorage): History {
  const stored = readJson(storage, HISTORY_KEY);
  return typeof stored === "object" && stored !== null && !Array.isArray(stored)
    ? (stored as History)
    : {};
}

/**
 * The history with a finished game's entry added once; an unfinished game or an already recorded
 * trip is left alone. Only a synced entry, which may be another device's game, gives way to a
 * better one, which is then sent and synced anew.
 */
export function withFinishedGame(
  history: History,
  graph: GraphVersion,
  game: Game<DailyTrip>,
): History {
  const review = reviewGame(graph, game);
  if (review.status === "playing") return history;
  const entry: HistoryEntry = {
    won: review.status === "won",
    extra: review.extra ?? null,
    perfect: review.perfect,
    hintsUsed: review.hintsUsed,
    emojiLine: emojiLine(review.cards),
  };
  const recorded = history[game.trip.number];
  if (recorded && !(recorded.synced && betterHistoryEntry(entry, recorded))) return history;
  return { ...history, [game.trip.number]: entry };
}

/** Writes a finished game's entry, as `withFinishedGame` adds it. */
export function recordFinishedGame(
  storage: KeyValueStorage,
  graph: GraphVersion,
  game: Game<DailyTrip>,
): void {
  const history = readHistory(storage);
  const updated = withFinishedGame(history, graph, game);
  if (updated !== history) writeHistory(storage, updated);
}

/** Replaces the whole history; false when the browser wouldn't store it, and the old one stays. */
export const writeHistory = (storage: KeyValueStorage, history: History): boolean =>
  writeJson(storage, HISTORY_KEY, history);

/** Rewrites a recorded trip's entry in place; a trip not recorded is left alone. */
export function updateHistoryEntry(
  storage: KeyValueStorage,
  tripNumber: number,
  update: (entry: HistoryEntry) => HistoryEntry,
): void {
  const history = readHistory(storage);
  const entry = history[tripNumber];
  if (entry !== undefined) writeHistory(storage, { ...history, [tripNumber]: update(entry) });
}

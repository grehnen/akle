import type { DailyTrip } from "../daily/dailyTrip";
import { type Game, type GuessCard, newGame, reviewGame } from "../engine/game";
import type { SendState } from "../globalStats/sentMarker";
import type { GraphVersion } from "../graph/graphVersion";
import { loadSavedGame, restoreGame } from "./savedGame";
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
  /** Kommun codes in guess order: kept for a trip finished while signed in, or synced from an account. */
  guesses?: string[];
  /**
   * Set while signed in, once the account's history has the trip, by this game or an earlier one;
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
 * trip, which may be another device's game, is left alone.
 */
export function withFinishedGame(
  history: History,
  graph: GraphVersion,
  game: Game<DailyTrip>,
): History {
  const review = reviewGame(graph, game);
  if (review.status === "playing" || history[game.trip.number] !== undefined) return history;
  const entry: HistoryEntry = {
    won: review.status === "won",
    extra: review.extra ?? null,
    perfect: review.perfect,
    hintsUsed: review.hintsUsed,
    emojiLine: emojiLine(review.cards),
  };
  return { ...history, [game.trip.number]: entry };
}

/**
 * Writes a finished game's entry, as `withFinishedGame` adds it. `withGuesses` keeps the guesses in
 * it, for an account's other devices: the game slot has them only until the next trip.
 */
export function recordFinishedGame(
  storage: KeyValueStorage,
  graph: GraphVersion,
  game: Game<DailyTrip>,
  { withGuesses = false } = {},
): void {
  const history = readHistory(storage);
  const updated = withFinishedGame(history, graph, game);
  if (updated === history) return;
  const { number } = game.trip;
  const guesses = withGuesses && { guesses: [...game.guesses] };
  writeHistory(storage, { ...updated, [number]: { ...updated[number]!, ...guesses } });
}

/**
 * The daily trip's game to show: the one saved here, unless that isn't finished and the history has
 * one that is, with its guesses, as from another of the account's devices.
 */
export function loadDailyGame(
  storage: KeyValueStorage,
  graph: GraphVersion,
  trip: DailyTrip,
): Game<DailyTrip> {
  const saved = loadSavedGame(storage, graph, trip);
  if (reviewGame(graph, saved).status !== "playing") return saved;
  const entry = readHistory(storage)[trip.number];
  return (entry && gameOfEntry(entry, graph, trip)) ?? saved;
}

/** The game an entry was recorded from; undefined when its guesses are missing or give another. */
function gameOfEntry(
  { guesses, hintsUsed, emojiLine: line }: HistoryEntry,
  graph: GraphVersion,
  trip: DailyTrip,
): Game<DailyTrip> | undefined {
  if (!guesses) return undefined;
  const hints = hintsUsed > 0 ? { taken: hintsUsed } : undefined;
  const game = restoreGame(graph, newGame(trip), { guesses, hints });
  const review = reviewGame(graph, game);
  return review.status !== "playing" && emojiLine(review.cards) === line ? game : undefined;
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

import { RESULTS_FORMAT, type ResultItem } from "../api/contract";
import { readHistory, updateHistoryEntry } from "../progress/history";
import { readGameSlot, slotHolds } from "../progress/savedGame";
import type { KeyValueStorage } from "../progress/storage";
import type { ResultSource, UnsentResult } from "./resultSender";
import { awaitsSending } from "./sentMarker";

export const dailyResultKey = (tripNumber: number) => `daily:${tripNumber}`;

/** A daily trip's result, kept on its history entry. */
export function dailyResult(tripNumber: number, item: ResultItem): UnsentResult {
  return {
    key: dailyResultKey(tripNumber),
    item,
    record(storage, change) {
      updateHistoryEntry(storage, tripNumber, ({ sent, failedSends, ...entry }) => ({
        ...entry,
        ...change({ sent, failedSends }),
      }));
    },
  };
}

/**
 * The daily trips awaiting sending, newest first. Today's trip goes out as a full game while
 * the game slot still holds it; any other goes out in the short form backfill sends, with its emoji
 * line and not the guesses an account's history may have. So does today's when another tab has played it again since: the slot
 * then has that game, and the history the first.
 */
export const unsentDailyResults: ResultSource = (storage: KeyValueStorage) => {
  const slot = readGameSlot(storage);
  return Object.entries(readHistory(storage))
    .filter(([, entry]) => awaitsSending(entry))
    .map(([tripNumber, entry]) => ({ tripNumber: Number(tripNumber), entry }))
    .sort((a, b) => b.tripNumber - a.tripNumber)
    .map(({ tripNumber, entry }) =>
      dailyResult(
        tripNumber,
        slotHolds(slot, {
          trip: tripNumber,
          emojiLine: entry.emojiLine,
          hints: entry.hintsUsed,
        })
          ? {
              format: RESULTS_FORMAT,
              kind: "daily",
              trip: tripNumber,
              guesses: slot.guesses,
              hints: slot.hintsTaken,
            }
          : {
              format: RESULTS_FORMAT,
              kind: "daily-backfill",
              trip: tripNumber,
              emojiLine: entry.emojiLine,
              hints: entry.hintsUsed,
            },
      ),
    );
};

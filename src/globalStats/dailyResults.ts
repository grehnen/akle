import { RESULTS_FORMAT, type ResultItem } from "../api/contract";
import { readHistory, updateHistoryEntry } from "../progress/history";
import { readGameSlot } from "../progress/savedGame";
import type { KeyValueStorage } from "../progress/storage";
import type { ResultSource, UnsentResult } from "./resultSender";
import { awaitsSending, type SendState } from "./sentMarker";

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
 * the game slot still holds it; older entries have only their emoji line, and wait for the
 * short form backfill brings (#238).
 */
export const unsentDailyResults: ResultSource = (storage: KeyValueStorage) => {
  const slot = readGameSlot(storage);
  return Object.entries(readHistory(storage))
    .filter(([, entry]) => awaitsSending(entry as SendState))
    .map(([tripNumber]) => Number(tripNumber))
    .sort((a, b) => b - a)
    .flatMap((tripNumber) =>
      slot?.tripNumber === tripNumber
        ? [
            dailyResult(tripNumber, {
              format: RESULTS_FORMAT,
              kind: "daily",
              trip: tripNumber,
              guesses: slot.guesses,
              hints: slot.hintsTaken,
            }),
          ]
        : [],
    );
};

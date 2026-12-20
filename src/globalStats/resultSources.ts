import { unsentDailyResults } from "./dailyResults";
import { unsentItineraryResults } from "./itineraryResults";
import type { ResultSource } from "./resultSender";
import { unsentTripResults } from "./tripResults";

/**
 * Where unsent results are found, in send order: daily entries newest first, then free-play
 * trips most recently played first, then itineraries most recently played first.
 */
export const RESULT_SOURCES: ResultSource[] = [
  unsentDailyResults,
  unsentTripResults,
  unsentItineraryResults,
];

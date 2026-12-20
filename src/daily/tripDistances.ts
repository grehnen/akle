import type { TripDistances } from "../progress/stats";
import { findScheduledTrip, parseScheduleChunk, scheduleChunkFor } from "../schedule/schedule";
import type { DailyTripSource } from "./loadDailyTrip";

/**
 * The distances of daily trips, read from the schedule, whose `n` is checked against each trip's
 * graph version. Each chunk is fetched once; a trip outside the schedule is left out.
 */
export async function loadTripDistances(
  source: Pick<DailyTripSource, "scheduleChunk">,
  tripNumbers: readonly number[],
): Promise<TripDistances> {
  const chunks = [...new Set(tripNumbers.map(scheduleChunkFor))];
  const rows = await Promise.all(
    chunks.map(async (chunk) => {
      const csv = await source.scheduleChunk(chunk);
      return csv === undefined ? [] : parseScheduleChunk(csv);
    }),
  );
  const distances: Record<number, number> = {};
  for (const tripNumber of tripNumbers) {
    const trip = findScheduledTrip(rows[chunks.indexOf(scheduleChunkFor(tripNumber))], tripNumber);
    if (trip !== undefined) distances[tripNumber] = trip.n;
  }
  return distances;
}

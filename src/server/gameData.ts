import type { DailyTripSource } from "../daily/loadDailyTrip";
import { loadGraphVersion } from "../daily/loadDailyTrip";
import type { GraphVersion } from "../graph/graphVersion";
import { graphVersionFor } from "../graph/graphVersionFiles";
import {
  findScheduledTrip,
  parseScheduleChunk,
  scheduleChunkFor,
  type ScheduledTrip,
} from "../schedule/schedule";

/** The committed data the server replays games against: the schedule and the graph versions. */
export interface GameData {
  /** The schedule's epoch, the day of trip #1, as YYYY-MM-DD. */
  epoch(): Promise<string>;
  /** A daily trip and the graph version it's played on, or undefined when it isn't scheduled. */
  dailyTrip(tripNumber: number): Promise<{ trip: ScheduledTrip; graph: GraphVersion } | undefined>;
  /** A daily trip's distance from the schedule alone, or undefined when it isn't scheduled. */
  tripDistance(tripNumber: number): Promise<number | undefined>;
  /**
   * The graph version a free-play link pins by its ordinal (its place among versions ordered by
   * start trip, ADR 0007), once it has started by `latestTripNumber`; undefined otherwise.
   */
  pinnedVersion(ordinal: number, latestTripNumber: number): Promise<GraphVersion | undefined>;
}

/**
 * Game data read from `source` once per isolate: each schedule chunk and graph version is parsed
 * on first use and kept, so later requests don't pay for parsing or route-search indexing.
 */
export function gameDataFrom(source: DailyTripSource): GameData {
  const config = once(() => source.scheduleConfig());
  const headers = once(() => source.graphVersions());
  const chunks = new Map<number, Promise<ScheduledTrip[] | undefined>>();
  const graphs = new Map<string, Promise<GraphVersion>>();

  const chunk = (number: number) =>
    kept(chunks, number, async () => {
      const csv = await source.scheduleChunk(number);
      return csv === undefined ? undefined : parseScheduleChunk(csv);
    });

  const scheduledTrip = async (tripNumber: number) => {
    const rows = await chunk(scheduleChunkFor(tripNumber));
    return rows && findScheduledTrip(rows, tripNumber);
  };

  return {
    epoch: async () => (await config()).epoch,
    async dailyTrip(tripNumber) {
      const trip = await scheduledTrip(tripNumber);
      const header = graphVersionFor(await headers(), tripNumber);
      if (!trip || !header) return undefined;
      const graph = await kept(graphs, header.id, () => loadGraphVersion(source, header));
      return { trip, graph };
    },
    tripDistance: async (tripNumber) => (await scheduledTrip(tripNumber))?.n,
    async pinnedVersion(ordinal, latestTripNumber) {
      const byStart = [...(await headers())].sort((a, b) => a.startsAtTrip - b.startsAtTrip);
      const header = byStart[ordinal];
      if (!header || header.startsAtTrip > latestTripNumber) return undefined;
      return kept(graphs, header.id, () => loadGraphVersion(source, header));
    },
  };
}

function once<Value>(load: () => Promise<Value>): () => Promise<Value> {
  const cache = new Map<"value", Promise<Value>>();
  return () => kept(cache, "value", load);
}

/** The cached promise for `key`, loading it on first use; a failed load is forgotten. */
function kept<Key, Value>(
  cache: Map<Key, Promise<Value>>,
  key: Key,
  load: () => Promise<Value>,
): Promise<Value> {
  let value = cache.get(key);
  if (!value) {
    value = load();
    cache.set(key, value);
    value.catch(() => cache.delete(key));
  }
  return value;
}

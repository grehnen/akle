import type { DailyPool } from "../api/contract";
import { type ApiFetch, type ApiReply, loadDailyPool } from "./apiClient";
import type { Caller } from "./caller";

/** How long a loaded pool is shown without asking the server again. */
export const POOL_MAX_AGE_MS = 60_000;

/** How many trips before the shown one are loaded ahead, besides the trip on either side. */
export const PRELOAD_TRIPS_BACK = 5;

/** How long a trip whose load failed isn't loaded ahead again; showing it still asks at once. */
export const PRELOAD_RETRY_MS = 30_000;

/** A pool as last loaded, and when. */
export type CachedPool = { pool: DailyPool; loadedAt: number };

/**
 * Daily pools loaded in this page session, in memory only: pools are never kept for offline
 * viewing. A pool on screen can show at once while a fresher copy loads, and stepping between
 * trips can show the trips around the shown one without waiting.
 */
export type PoolCache = {
  /** The pool last loaded for a trip, however old; none if it was never loaded. */
  peek(tripNumber: number): CachedPool | undefined;
  /**
   * A trip's pool: the cached one while it's younger than `POOL_MAX_AGE_MS`, else loaded with
   * the caller, sharing a load already on its way. `fresh` always loads anew, as when the
   * player's own result was just counted. A loaded pool replaces the cached one, unless a load
   * started later has already replaced it.
   */
  load(
    tripNumber: number,
    caller: Caller | undefined,
    options?: { fresh?: boolean },
  ): Promise<ApiReply<DailyPool>>;
  /**
   * Loads, without a caller, every trip in `tripNumbers` never loaded, not on its way and
   * not failed in the last `PRELOAD_RETRY_MS`, so loading ahead costs the server only cheap reads and never counts against the player's
   * request limit or marks them seen.
   */
  preload(tripNumbers: number[]): void;
};

/** A cache over `fetch`; `now` tells the time, for tests. */
export function createPoolCache(fetch: ApiFetch, now: () => number = Date.now): PoolCache {
  const loaded = new Map<number, CachedPool & { started: number }>();
  const onTheirWay = new Map<number, Promise<ApiReply<DailyPool>>>();
  const failedAt = new Map<number, number>();
  // Requests are numbered as they start, so one answered late never replaces a newer pool.
  let requestsStarted = 0;

  const request = (tripNumber: number, caller: Caller | undefined) => {
    const started = ++requestsStarted;
    const reply = loadDailyPool(fetch, caller, tripNumber).then((answer) => {
      if (answer.kind === "ok") {
        failedAt.delete(tripNumber);
        const stored = loaded.get(tripNumber);
        if (!stored || stored.started < started) {
          loaded.set(tripNumber, { pool: answer.value, loadedAt: now(), started });
        }
      } else {
        failedAt.set(tripNumber, now());
      }
      if (onTheirWay.get(tripNumber) === reply) onTheirWay.delete(tripNumber);
      return answer;
    });
    onTheirWay.set(tripNumber, reply);
    return reply;
  };

  return {
    peek(tripNumber) {
      const stored = loaded.get(tripNumber);
      return stored && { pool: stored.pool, loadedAt: stored.loadedAt };
    },
    load(tripNumber, caller, { fresh = false } = {}) {
      if (!fresh) {
        const cached = loaded.get(tripNumber);
        if (cached && now() - cached.loadedAt < POOL_MAX_AGE_MS) {
          return Promise.resolve({ kind: "ok", value: cached.pool });
        }
        const pending = onTheirWay.get(tripNumber);
        if (pending) return pending;
      }
      return request(tripNumber, caller);
    },
    preload(tripNumbers) {
      for (const tripNumber of tripNumbers) {
        const failed = failedAt.get(tripNumber);
        const failedLately = failed !== undefined && now() - failed < PRELOAD_RETRY_MS;
        if (!loaded.has(tripNumber) && !onTheirWay.has(tripNumber) && !failedLately) {
          request(tripNumber, undefined);
        }
      }
    },
  };
}

const cachesByFetch = new WeakMap<ApiFetch, PoolCache>();

/** The page session's cache for the results API reached by `fetch`. */
export function poolCacheFor(fetch: ApiFetch): PoolCache {
  let cache = cachesByFetch.get(fetch);
  if (!cache) {
    cache = createPoolCache(fetch);
    cachesByFetch.set(fetch, cache);
  }
  return cache;
}

/**
 * The trips to load ahead around the shown one: the trip before and the one after (never past
 * today) first, then up to `PRELOAD_TRIPS_BACK` back, the nearest first.
 */
export function tripsAround(tripNumber: number, today: number): number[] {
  const around = [tripNumber - 1, tripNumber + 1];
  for (let back = 2; back <= PRELOAD_TRIPS_BACK; back++) around.push(tripNumber - back);
  return around.filter((trip) => trip >= 1 && trip <= today);
}

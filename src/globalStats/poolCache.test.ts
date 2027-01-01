import { describe, expect, test } from "bun:test";
import { type DailyPool, PLAYER_ID_HEADER } from "../api/contract";
import type { ApiFetch } from "./apiClient";
import { createPoolCache, POOL_MAX_AGE_MS, PRELOAD_RETRY_MS, tripsAround } from "./poolCache";
import { settleWithoutPage } from "../testSupport/settle";

const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";

const poolOf = (players: number): DailyPool => ({ players, wins: players, rows: [] });

/** A server whose trip N pool has N players times the request count; it records every request. */
function countingServer() {
  const requests: Array<{ trip: number; withPlayerId: boolean }> = [];
  const fetch: ApiFetch = async (path, init) => {
    const trip = Number(path.split("/").at(-1));
    requests.push({ trip, withPlayerId: new Headers(init?.headers).has(PLAYER_ID_HEADER) });
    return Response.json(poolOf(trip * requests.length));
  };
  return { fetch, requests };
}

describe("the pool cache", () => {
  test("a pool younger than the max age shows again without a request", async () => {
    const { fetch, requests } = countingServer();
    let now = 0;
    const cache = createPoolCache(fetch, () => now);

    await cache.load(5, PLAYER_ID);
    now = POOL_MAX_AGE_MS - 1;
    const again = await cache.load(5, PLAYER_ID);

    expect(again).toEqual({ kind: "ok", value: poolOf(5) });
    expect(requests).toEqual([{ trip: 5, withPlayerId: true }]);
  });

  test("an older pool, or a fresh one asked for, loads again and replaces it", async () => {
    const { fetch, requests } = countingServer();
    let now = 0;
    const cache = createPoolCache(fetch, () => now);
    await cache.load(5, PLAYER_ID);

    now = POOL_MAX_AGE_MS;
    expect(await cache.load(5, PLAYER_ID)).toEqual({ kind: "ok", value: poolOf(10) });
    expect(await cache.load(5, PLAYER_ID, { fresh: true })).toEqual({
      kind: "ok",
      value: poolOf(15),
    });
    expect(cache.peek(5)?.pool).toEqual(poolOf(15));
    expect(requests).toHaveLength(3);
  });

  test("loads of a trip on its way share one request", async () => {
    const { fetch, requests } = countingServer();
    const cache = createPoolCache(fetch);

    cache.preload([5]);
    const [first, second] = await Promise.all([cache.load(5, PLAYER_ID), cache.load(5, PLAYER_ID)]);

    expect(first).toEqual(second);
    expect(requests).toEqual([{ trip: 5, withPlayerId: false }]);
  });

  test("loading ahead goes without the player ID and skips trips already loaded", async () => {
    const { fetch, requests } = countingServer();
    let now = 0;
    const cache = createPoolCache(fetch, () => now);
    await cache.load(4, PLAYER_ID);
    now = 10 * POOL_MAX_AGE_MS;

    cache.preload([3, 4, 5]);
    await cache.load(5, PLAYER_ID);

    expect(requests).toEqual([
      { trip: 4, withPlayerId: true },
      { trip: 3, withPlayerId: false },
      { trip: 5, withPlayerId: false },
    ]);
  });

  test("an older load answered late never replaces a newer one", async () => {
    let releaseFirst = () => {};
    const firstHeld = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let requests = 0;
    const fetch: ApiFetch = async () => {
      const request = ++requests;
      if (request === 1) await firstHeld;
      return Response.json(poolOf(request));
    };
    const cache = createPoolCache(fetch);

    cache.preload([5]);
    await cache.load(5, PLAYER_ID, { fresh: true });
    releaseFirst();
    await settleWithoutPage();

    expect(cache.peek(5)?.pool).toEqual(poolOf(2));
  });

  test("a trip that failed isn't loaded ahead again for a while, though loading it still asks", async () => {
    let requests = 0;
    const fetch: ApiFetch = async () => {
      requests++;
      return new Response(null, { status: 503 });
    };
    let now = 0;
    const cache = createPoolCache(fetch, () => now);
    cache.preload([5]);
    await settleWithoutPage();

    cache.preload([5]);
    expect(requests).toBe(1);
    await cache.load(5, PLAYER_ID);
    expect(requests).toBe(2);

    now = PRELOAD_RETRY_MS;
    cache.preload([5]);
    expect(requests).toBe(3);
  });

  test("a failed load is never cached", async () => {
    const cache = createPoolCache(async () => new Response(null, { status: 503 }));

    expect((await cache.load(5, PLAYER_ID)).kind).toBe("retry-later");
    expect(cache.peek(5)).toBeUndefined();
  });
});

describe("the trips loaded ahead", () => {
  test("are the trip before, the one after, then up to five back", () => {
    expect(tripsAround(50, 56)).toEqual([49, 51, 48, 47, 46, 45]);
  });

  test("never pass today or go before trip #1", () => {
    expect(tripsAround(56, 56)).toEqual([55, 54, 53, 52, 51]);
    expect(tripsAround(2, 56)).toEqual([1, 3]);
  });
});

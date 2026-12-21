import { useEffect, useRef, useState } from "react";
import type { DailyPool } from "../api/contract";
import { type PoolCache, tripsAround } from "../globalStats/poolCache";

/**
 * What the Global statistik tab shows: the _Gå med_ card until the player joins, then a pool, or
 * that it can't be shown. A pool may be another trip's while the shown trip's loads (`updating`),
 * so stepping between trips never empties the chart.
 */
export type PoolState =
  | { kind: "not-joined" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "loaded"; tripNumber: number; pool: DailyPool; updating: boolean };

type Request = [tripNumber: number, playerId: string | undefined, sending: unknown, reload: string];

const sameRequest = (one: Request, other: Request) =>
  one.every((part, index) => part === other[index]);

/**
 * The pool of `tripNumber` for a joined player, loaded once their own result's send has settled.
 * A pool already in `cache` shows at once, and a younger one isn't loaded again; `reload` changing
 * on the same trip loads it anew, as when the player's own result is answered or on _Försök igen_.
 * Once a pool shows, the trips around it load ahead.
 */
export function useDailyPool({
  cache,
  tripNumber,
  today,
  playerId,
  sending,
  reload,
}: {
  cache: PoolCache;
  tripNumber: number;
  /** Today's trip: nothing past it loads ahead. */
  today: number;
  playerId: string | undefined;
  sending: Promise<unknown> | undefined;
  reload: string;
}): PoolState {
  const [shown, setShown] = useState<{ request: Request; tripNumber: number; pool: DailyPool }>();
  const [failed, setFailed] = useState<Request>();
  const previous = useRef<Request>(undefined);
  const request: Request = [tripNumber, playerId, sending, reload];

  useEffect(() => {
    const asked: Request = [tripNumber, playerId, sending, reload];
    const before = previous.current;
    previous.current = asked;
    if (!playerId) return;
    // The same trip asked for again means its pool has changed since it was loaded.
    const fresh = before?.[0] === tripNumber && !sameRequest(before, asked);
    let current = true;
    const run = async () => {
      await sending;
      const reply = await cache.load(tripNumber, playerId, { fresh });
      if (!current) return;
      if (reply.kind !== "ok") {
        setFailed(asked);
        return;
      }
      setShown({ request: asked, tripNumber, pool: reply.value });
      cache.preload(tripsAround(tripNumber, today));
    };
    void run();
    return () => {
      current = false;
    };
  }, [cache, tripNumber, today, playerId, sending, reload]);

  // A failure holds only while its request does: asked again later, the pool loads anew.
  if (failed && !sameRequest(failed, request)) setFailed(undefined);

  if (!playerId) return { kind: "not-joined" };
  if (shown && sameRequest(shown.request, request)) {
    return { kind: "loaded", tripNumber, pool: shown.pool, updating: false };
  }
  if (failed && sameRequest(failed, request)) return { kind: "unavailable" };
  const cached = cache.peek(tripNumber);
  // The shown trip asked for again keeps its pool until the fresh one is in.
  const reloading = shown?.tripNumber === tripNumber;
  if (cached) return { kind: "loaded", tripNumber, pool: cached.pool, updating: reloading };
  if (shown)
    return { kind: "loaded", tripNumber: shown.tripNumber, pool: shown.pool, updating: true };
  return { kind: "loading" };
}

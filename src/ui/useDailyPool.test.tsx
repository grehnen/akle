import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { DailyPool } from "../api/contract";
import type { ApiReply } from "../globalStats/apiClient";
import type { CachedPool, PoolCache } from "../globalStats/poolCache";
import { type PoolState, useDailyPool } from "./useDailyPool";

const dom = new JSDOM("<!doctype html><html><body></body></html>");
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
// Imported only now: react-dom checks for a DOM once, when it loads, to pick its event handling.
const { createRoot } = await import("react-dom/client");
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
const poolOf = (players: number): DailyPool => ({ players, wins: players, rows: [] });

/** A cache whose every load waits until the test answers it, ok or failed. */
function answeringCache() {
  const loaded = new Map<number, CachedPool>();
  const waiting: Array<{ trip: number; answer: (reply: ApiReply<DailyPool>) => void }> = [];
  const cache: PoolCache = {
    peek: (trip) => loaded.get(trip),
    load: (trip) =>
      new Promise((resolve) => {
        waiting.push({
          trip,
          answer: (reply) => {
            if (reply.kind === "ok") loaded.set(trip, { pool: reply.value, loadedAt: 0 });
            resolve(reply);
          },
        });
      }),
    preload() {},
  };
  /** Answers the oldest load still waiting, which must be of `trip`. */
  const answer = async (trip: number, reply: ApiReply<DailyPool>) => {
    const next = waiting.shift();
    expect(next?.trip).toBe(trip);
    await act(async () => next?.answer(reply));
  };
  return { cache, answer };
}

let mounted: Root | undefined;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = undefined;
});

/** Renders the hook; `rerender` asks again with other props, `state` is what it last returned. */
async function renderPool(cache: PoolCache, props: { tripNumber: number; reload: string }) {
  let state: PoolState | undefined;
  function Probe(current: { tripNumber: number; reload: string }) {
    state = useDailyPool({
      cache,
      today: 10,
      caller: PLAYER_ID,
      signIn: null,
      sending: undefined,
      ...current,
    });
    return null;
  }
  mounted = createRoot(document.createElement("div"));
  await act(async () => mounted?.render(<Probe {...props} />));
  return {
    state: () => state,
    rerender: (next: { tripNumber: number; reload: string }) =>
      act(async () => mounted?.render(<Probe {...next} />)),
  };
}

describe("the daily pool's state", () => {
  test("a trip that failed loads again once stepped back to, and shows when it's answered", async () => {
    const { cache, answer } = answeringCache();
    const hook = await renderPool(cache, { tripNumber: 5, reload: "a" });
    await answer(5, { kind: "retry-later", status: 503 });
    expect(hook.state()).toEqual({ kind: "unavailable" });

    await hook.rerender({ tripNumber: 4, reload: "a" });
    await answer(4, { kind: "ok", value: poolOf(4) });
    await hook.rerender({ tripNumber: 5, reload: "a" });

    expect(hook.state()).toEqual({
      kind: "loaded",
      tripNumber: 4,
      pool: poolOf(4),
      updating: true,
    });
    await answer(5, { kind: "ok", value: poolOf(5) });
    expect(hook.state()).toEqual({
      kind: "loaded",
      tripNumber: 5,
      pool: poolOf(5),
      updating: false,
    });
  });

  test("the shown trip asked for anew keeps its pool, updating, until the fresh one is in", async () => {
    const { cache, answer } = answeringCache();
    const hook = await renderPool(cache, { tripNumber: 5, reload: "sent" });
    await answer(5, { kind: "ok", value: poolOf(5) });

    await hook.rerender({ tripNumber: 5, reload: "counted" });

    expect(hook.state()).toEqual({
      kind: "loaded",
      tripNumber: 5,
      pool: poolOf(5),
      updating: true,
    });
    await answer(5, { kind: "ok", value: poolOf(6) });
    expect(hook.state()).toEqual({
      kind: "loaded",
      tripNumber: 5,
      pool: poolOf(6),
      updating: false,
    });
  });
});

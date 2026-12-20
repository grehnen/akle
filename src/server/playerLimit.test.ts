import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { migratedD1 } from "../testSupport/sqliteD1";
import type { RateLimit } from "./env";
import { gameDataFrom } from "./gameData";
import { testSource } from "./testApi";
import { createWorker } from "./worker";

const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
const OTHER_PLAYER_ID = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
// SHA-256 of each ID, worked out with `printf %s <id> | sha256sum`.
const PLAYER_HASH = "9ef0d8ece16599940c60087dc8443fcfb973a5be652e2d680eef7c77cb7b59cb";
const OTHER_PLAYER_HASH = "0f31c54ea4d93ff409d3e1500420a722b6a2e4c22c59dcdb99ee1e5c6aa7b64d";

/** Stands in for the Rate Limiting binding: a fixed window of `limit` calls per key. */
function fixedWindowLimit(limit: number) {
  const calls = new Map<string, number>();
  const binding: RateLimit = {
    async limit({ key }) {
      const count = (calls.get(key) ?? 0) + 1;
      calls.set(key, count);
      return { success: count <= limit };
    },
  };
  return { binding, keys: () => [...calls.keys()], newWindow: () => calls.clear() };
}

function limitedApi() {
  const { d1 } = migratedD1();
  const limit = fixedWindowLimit(60);
  const worker = createWorker({
    clock: () => Date.UTC(2026, 11, 20, 12, 0),
    gameData: gameDataFrom(testSource()),
  });
  const get = (path: string, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`https://akle.example${path}`, { headers }), {
      DB: d1,
      PLAYER_LIMIT: limit.binding,
    });
  return { get, limit };
}

async function sendTimes(times: number, send: () => Promise<Response>) {
  for (let i = 0; i < times; i++) await send();
}

describe("the per-player rate limit", () => {
  test("answers the 61st request in a window with 429 and Retry-After: 60", async () => {
    const { get } = limitedApi();
    const asPlayer = () => get("/api/daily/12", { [PLAYER_ID_HEADER]: PLAYER_ID });

    await sendTimes(59, asPlayer);
    expect((await asPlayer()).status).toBe(200);
    const over = await asPlayer();

    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe("60");
    expect(await over.text()).toBe("");
  });

  test("leaves requests without a player ID to the per-IP limit alone", async () => {
    const { get, limit } = limitedApi();

    await sendTimes(60, () => get("/api/daily/12"));
    const response = await get("/api/daily/12");

    expect(response.status).toBe(200);
    expect(limit.keys()).toEqual([]);
  });

  test("counts each player apart, keyed on the hashed ID", async () => {
    const { get, limit } = limitedApi();
    await sendTimes(61, () => get("/api/daily/12", { [PLAYER_ID_HEADER]: PLAYER_ID }));

    const other = await get("/api/daily/12", { [PLAYER_ID_HEADER]: OTHER_PLAYER_ID });

    expect(other.status).toBe(200);
    expect(limit.keys()).toEqual([PLAYER_HASH, OTHER_PLAYER_HASH]);
  });

  test("lets the player in again in the next window", async () => {
    const { get, limit } = limitedApi();
    const asPlayer = () => get("/api/daily/12", { [PLAYER_ID_HEADER]: PLAYER_ID });
    await sendTimes(61, asPlayer);

    limit.newWindow();

    expect((await asPlayer()).status).toBe(200);
  });
});

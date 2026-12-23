import { describe, expect, test } from "bun:test";
import { api, PLAYER_ID, testEnv } from "../server/testApi";
import {
  type ApiFetch,
  clearNickname,
  loadDailyPool,
  loadPlayerData,
  saveNickname,
} from "./apiClient";
import { accountCaller, playerCaller } from "./caller";

const PLAYER = playerCaller(PLAYER_ID);

/** The app's client talking to the Worker in-process. */
function serverFetch(): ApiFetch {
  const server = api();
  return (path, init) =>
    server.worker.fetch(
      new Request(new URL(path, "https://akle.example"), init),
      testEnv(server.d1),
    );
}

const savedNickname = async (fetch: ApiFetch) => {
  const reply = await loadPlayerData(fetch, PLAYER);
  return reply.kind === "ok" ? reply.value.player?.nickname : reply;
};

describe("saveNickname and clearNickname", () => {
  test("save the name as the server cleaned it, and clear it", async () => {
    const fetch = serverFetch();

    expect(await saveNickname(fetch, PLAYER, " Snabb  Älg7 ")).toEqual({
      kind: "ok",
      value: "Snabb Älg7",
    });
    expect(await savedNickname(fetch)).toBe("Snabb Älg7");

    expect(await clearNickname(fetch, PLAYER)).toEqual({ kind: "ok", value: undefined });
    expect(await savedNickname(fetch)).toBeNull();
  });

  test("tell a name against the rules (400) from a blocked one (422)", async () => {
    const fetch = serverFetch();

    expect(await saveNickname(fetch, PLAYER, "O'Brien")).toEqual({
      kind: "refused",
      status: 400,
    });
    expect(await saveNickname(fetch, PLAYER, "Fitta")).toEqual({
      kind: "refused",
      status: 422,
    });
  });
});

describe("a device that is no longer signed in", () => {
  test("is told apart from a request that can never succeed", async () => {
    expect(await loadDailyPool(serverFetch(), accountCaller("acc-1"), 56)).toEqual({
      kind: "signed-out",
    });
  });
});

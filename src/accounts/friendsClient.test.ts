import { describe, expect, test } from "bun:test";
import {
  loadDailyLeaderboard,
  loadItineraryLeaderboard,
  loadTripLeaderboard,
} from "../globalStats/apiClient";
import { accountCaller, playerCaller } from "../globalStats/caller";
import { api, PLAYER_ID } from "../server/testApi";
import { recordingFetch } from "../testSupport/appPage";
import { acceptFriendRequest, askToBeFriends, loadFriends, removeFriend } from "./accountClient";

const finished = { format: 1, kind: "daily", trip: 56, guesses: ["B", "C", "D", "E"], hints: 0 };

describe("friends, through the client", () => {
  test("become friends, share a board, and part again", async () => {
    const server = api();
    const [ada, bo] = [await server.signIn("Ada"), await server.signIn("Bo")];
    for (const { gameHeaders } of [ada, bo]) {
      await server.post("/api/results", JSON.stringify({ items: [finished] }), gameHeaders);
    }
    await server.submit([finished]);
    const { fetch: adas } = recordingFetch(server, { cookie: ada.cookie });
    const { fetch: bos } = recordingFetch(server, { cookie: bo.cookie });
    const adasBoard = async (friends: boolean) => {
      const reply = await loadDailyLeaderboard(adas, accountCaller(ada.id), "56", { friends });
      return reply.kind === "ok" ? reply.value.rows.map(({ name }) => name).sort() : reply;
    };
    const known = async (fetch: typeof adas, id: string) => {
      const reply = await loadFriends(fetch, id);
      if (reply.kind !== "ok") throw new Error(reply.kind);
      return reply.value;
    };

    expect(await askToBeFriends(adas, ada.id, "bo")).toEqual({
      kind: "ok",
      value: { status: "requested" },
    });
    expect(await adasBoard(true)).toEqual(["Ada"]);
    const [request] = (await known(bos, bo.id)).incoming;
    expect((await acceptFriendRequest(bos, bo.id, request!.id)).kind).toBe("ok");
    expect(await adasBoard(true)).toEqual(["Ada", "Bo"]);
    expect(await adasBoard(false)).toHaveLength(3);

    const [friend] = (await known(adas, ada.id)).friends;
    expect((await removeFriend(adas, ada.id, friend!.id)).kind).toBe("ok");
    expect(await adasBoard(true)).toEqual(["Ada"]);
  });
});

describe("a board among friends", () => {
  test("is asked for by its own path, for every kind of play", async () => {
    const recorder = recordingFetch(api());
    recorder.intercept = () => Response.json({});
    const caller = accountCaller("ada");

    await loadTripLeaderboard(recorder.fetch, caller, "abc", { friends: true });
    await loadItineraryLeaderboard(recorder.fetch, caller, "abc", { friends: true, all: true });
    await loadDailyLeaderboard(recorder.fetch, caller, "56", { friends: true, all: true });

    expect(recorder.calls()).toEqual([
      "GET /api/boards/trip/abc/friends",
      "GET /api/boards/itinerary/abc/friends/all",
      "GET /api/boards/daily/56/friends/all",
    ]);
  });

  test("needs an account", async () => {
    const { fetch } = recordingFetch(api());
    const board = await loadDailyLeaderboard(fetch, playerCaller(PLAYER_ID), "56", {
      friends: true,
    });
    expect(board).toEqual({ kind: "signed-out" });
  });
});

import { describe, expect, test } from "bun:test";
import { type HistoryEntry, readHistory } from "../progress/history";
import { GAME_KEY } from "../progress/savedGame";
import { api, PLAYER_ID } from "../server/testApi";
import {
  type Browser,
  browser,
  GUESSES,
  keep,
  PERFEKT,
  PLUS_ONE,
  type Server,
  settle,
  signIn,
} from "../testSupport/accountBrowser";
import { signOut } from "./signIn";

/*
 * An account's leaderboards and its personal stats come from two tables, filled by two requests
 * that can fail and arrive on their own. For each trip they must hold the same game all the same.
 */

const TRIP = 55;

/** What the account's leaderboard row and its history hold for the trip, as extra guesses. */
function stored({ sqlite }: Server, username: string) {
  const extraIn = (from: string) =>
    sqlite
      .query<{ extra: number }, [string, number]>(
        `SELECT extra FROM ${from} JOIN players ON players.id_hash = accounts.player_hash
         WHERE players.nickname = ? AND trip_number = ?`,
      )
      .get(username, TRIP)?.extra ?? null;
  return {
    board: extraIn(
      "daily_results JOIN accounts ON accounts.player_hash = daily_results.player_hash",
    ),
    history: extraIn("history_entries JOIN accounts ON accounts.id = history_entries.account_id"),
  };
}

const counted = ({ sqlite }: Server) =>
  sqlite
    .query("SELECT outcome, results FROM daily_histogram WHERE trip_number = ? AND results > 0")
    .values(TRIP);

const finish = ({ storage }: Browser, entry: HistoryEntry) =>
  keep(storage, "akle:history", { ...readHistory(storage), [TRIP]: entry });

/** Makes the device's requests to `path` fail until it is called again without one. */
const failing = ({ recorder }: Browser, path?: string) => {
  recorder.intercept =
    path === undefined
      ? undefined
      : (request) => (request.path === path ? new Response(null, { status: 500 }) : undefined);
};

describe("an account's leaderboards and history hold the same game", () => {
  test("when a result got through but its sync didn't, and another device then plays", async () => {
    const server = api();
    const phone = browser(server);
    await signIn(server, phone, "Ada");
    failing(phone, "/api/account/sync");
    finish(phone, PERFEKT);
    expect(await signOut(phone)).toBe("signed-out");
    const laptop = browser(server);
    await signIn(server, laptop, "Ada");

    finish(laptop, PLUS_ONE);
    await laptop.sender.sweep("load");
    await laptop.accountSync.sync("finish");

    expect(stored(server, "Ada")).toEqual({ board: 0, history: 0 });
    expect(laptop.history()[TRIP]).toMatchObject(PERFEKT);
  });

  test("when a sync got through but its result didn't, until the result does", async () => {
    const server = api();
    const phone = browser(server);
    const laptop = browser(server);
    await signIn(server, phone, "Ada");
    await signIn(server, laptop, "Ada");
    failing(phone, "/api/results");
    finish(phone, PERFEKT);
    await phone.accountSync.sync("finish");

    finish(laptop, PLUS_ONE);
    await laptop.sender.sweep("load");
    expect(stored(server, "Ada")).toEqual({ board: null, history: 0 });
    failing(phone);
    await phone.sender.sweep("load");

    expect(stored(server, "Ada")).toEqual({ board: 0, history: 0 });
    expect(counted(server)).toEqual([["Perfekt", 1]]);
  });

  test("when the history came from another account, and a third device brings its own", async () => {
    const server = api();
    const phone = browser(server, { history: { [TRIP]: PERFEKT } });
    await signIn(server, phone, "Ada");
    await signOut(phone);
    await signIn(server, phone, "Bo");
    const laptop = browser(server, { playerId: PLAYER_ID, history: { [TRIP]: PLUS_ONE } });
    await laptop.sender.sweep("load");
    expect(counted(server)).toEqual([
      ["+1", 1],
      ["Perfekt", 1],
    ]);

    await signIn(server, laptop, "Bo");

    expect(stored(server, "Bo")).toEqual({ board: null, history: 0 });
    expect(stored(server, "Ada")).toEqual({ board: 0, history: 0 });
    expect(counted(server)).toEqual([["Perfekt", 1]]);
  });

  test("when a merged player's own history comes after another device's game", async () => {
    const server = api();
    const phone = browser(server, { playerId: PLAYER_ID, history: { [TRIP]: PLUS_ONE } });
    await phone.sender.sweep("load");
    failing(phone, "/api/account/sync");
    await signIn(server, phone, "Ada");
    const laptop = browser(server);
    await signIn(server, laptop, "Ada");

    finish(laptop, PERFEKT);
    await laptop.accountSync.sync("finish");
    await laptop.sender.sweep("load");
    expect(stored(server, "Ada")).toEqual({ board: 1, history: null });
    failing(phone);
    await phone.accountSync.sync("online");
    await laptop.accountSync.sync("online");

    expect(stored(server, "Ada")).toEqual({ board: 1, history: 1 });
    expect(laptop.history()[TRIP]).toMatchObject(PLUS_ONE);
  });

  test("when a false Perfekt from before accounts is merged with its own history", async () => {
    const server = api();
    const outOfOrder = { ...PERFEKT, perfect: false, emojiLine: "🟩✅✅✅" };
    const phone = browser(server, { playerId: PLAYER_ID, history: { [TRIP]: outOfOrder } });
    await phone.sender.sweep("load");
    server.sqlite.run("UPDATE daily_results SET perfect = 1");

    await signIn(server, phone, "Ada");

    expect(stored(server, "Ada")).toEqual({ board: 0, history: 0 });
    expect(phone.history()[TRIP]).toMatchObject({ ...outOfOrder, synced: true });
  });

  test.each(["sync first", "result first"])(
    "when another tab finished today's trip again, offline: %s",
    async (order) => {
      const server = api();
      const phone = browser(server);
      await signIn(server, phone, "Ada");
      finish(phone, PERFEKT);
      keep(phone.storage, GAME_KEY, { tripNumber: TRIP, guesses: ["X1", ...GUESSES] });

      if (order === "sync first") await phone.accountSync.sync("online");
      await phone.sender.sweep("online");
      await phone.accountSync.sync("online");
      await settle();

      expect(stored(server, "Ada")).toEqual({ board: 0, history: 0 });
      expect(phone.history()[TRIP]).toMatchObject({ ...PERFEKT, sent: { answer: "accepted" } });
    },
  );
});

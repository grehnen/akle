import { describe, expect, test } from "bun:test";
import { MAX_SYNC_ENTRIES, type SyncRequest } from "../api/accountContract";
import { globalStatsOver } from "../globalStats/globalStats";
import { type History, readHistory } from "../progress/history";
import { deriveStats } from "../progress/stats";
import { type KeyValueStorage, memoryStorage } from "../progress/storage";
import { api, PLAYER_ID, type SignedInDevice } from "../server/testApi";
import { recordingFetch, sharedLocks } from "../testSupport/appPage";
import { createAccountSync } from "./accountSync";

type Server = ReturnType<typeof api>;

const PERFEKT = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };
const PLUS_ONE = { won: true, extra: 1, perfect: false, hintsUsed: 0, emojiLine: "🟥✅✅✅✅" };
const FROM_SERVER = { sent: { answer: "duplicate" as const }, synced: true as const };

const keep = (storage: KeyValueStorage, key: string, value: unknown) =>
  storage.setItem(key, JSON.stringify(value));
const read = (storage: KeyValueStorage, key: string) => JSON.parse(storage.getItem(key) ?? "null");

/** A device signed in to the account with `history` finished on it, and one of its tabs. */
function deviceOf(server: Server, account: SignedInDevice, history: History = {}) {
  const storage = memoryStorage();
  keep(storage, "akle:account", {
    id: account.id,
    username: account.username,
    historyRevision: null,
  });
  keep(storage, "akle:history", history);
  const recorder = recordingFetch(server, { cookie: account.cookie });
  const locks = sharedLocks();
  const openTab = () => {
    const { sender } = globalStatsOver(storage, recorder.fetch);
    const accountSync = createAccountSync({ storage, fetch: recorder.fetch, sender, locks });
    return { sender, accountSync };
  };
  const syncs = () =>
    recorder.requests
      .filter(({ path }) => path === "/api/account/sync")
      .map(({ body }) => body as SyncRequest);
  return { storage, recorder, openTab, ...openTab(), syncs, history: () => readHistory(storage) };
}

describe("syncing the history", () => {
  test("a device that isn't signed in makes no request and changes nothing", async () => {
    const storage = memoryStorage();
    keep(storage, "akle:player", PLAYER_ID);
    keep(storage, "akle:history", { 50: PERFEKT });
    const recorder = recordingFetch(api());
    const { sender } = globalStatsOver(storage, recorder.fetch);

    const sync = createAccountSync({ storage, fetch: recorder.fetch, sender });

    expect(await sync.sync("load")).toBe("not-signed-in");
    expect(recorder.requests).toEqual([]);
    expect(readHistory(storage)).toEqual({ 50: PERFEKT });
  });

  test("two devices end up with each other's trips, the first of each, and one streak", async () => {
    const server = api();
    const phone = deviceOf(server, await server.signIn(), { 53: PERFEKT, 55: PLUS_ONE });
    const laptop = deviceOf(server, await server.signIn(), { 54: PLUS_ONE, 55: PERFEKT });

    expect(await phone.accountSync.sync("load")).toBe("synced");
    expect(await laptop.accountSync.sync("load")).toBe("synced");
    await phone.accountSync.sync("online");

    expect(phone.history()).toEqual({
      53: { ...PERFEKT, synced: true },
      54: { ...PLUS_ONE, ...FROM_SERVER },
      55: { ...PLUS_ONE, synced: true },
    });
    expect(laptop.history()).toEqual({
      53: { ...PERFEKT, ...FROM_SERVER },
      54: { ...PLUS_ONE, synced: true },
      55: { ...PLUS_ONE, ...FROM_SERVER },
    });
    for (const device of [phone, laptop]) {
      expect(deriveStats(device.history(), 56, {}).currentStreak).toBe(3);
    }
  });

  test("a trip finished offline takes its guesses along, also once its day is over", async () => {
    const server = api();
    const guesses = ["B", "C", "D", "E"];
    const phone = deviceOf(server, await server.signIn(), { 55: { ...PERFEKT, guesses } });
    keep(phone.storage, "akle:game", { tripNumber: 56, guesses: ["X1"] });
    const laptop = deviceOf(server, await server.signIn());

    await phone.accountSync.sync("load");
    await laptop.accountSync.sync("load");

    expect(laptop.history()).toEqual({ 55: { ...PERFEKT, guesses, ...FROM_SERVER } });
  });

  test("a device that has the trip without its guesses takes them in", async () => {
    const server = api();
    const guesses = ["B", "C", "D", "E"];
    const phone = deviceOf(server, await server.signIn(), { 55: { ...PERFEKT, guesses } });
    const laptop = deviceOf(server, await server.signIn(), {
      55: { ...PERFEKT, ...FROM_SERVER },
    });

    await phone.accountSync.sync("load");
    await laptop.accountSync.sync("load");

    expect(laptop.history()).toEqual({ 55: { ...PERFEKT, ...FROM_SERVER, guesses } });
  });

  test("once everything is synced, only what's new goes out, from the revision last got", async () => {
    const server = api();
    const device = deviceOf(server, await server.signIn(), { 54: PERFEKT });
    await device.accountSync.sync("load");
    keep(device.storage, "akle:history", { ...device.history(), 55: PLUS_ONE });

    await device.accountSync.sync("finish");

    expect(device.syncs()).toEqual([
      { revision: null, entries: [{ trip: 54, emojiLine: "✅✅✅✅", hints: 0 }] },
      { revision: 1, entries: [{ trip: 55, emojiLine: "🟥✅✅✅✅", hints: 0 }] },
    ]);
    expect(device.history()[55]).toEqual({ ...PLUS_ONE, synced: true });
    expect(read(device.storage, "akle:account").historyRevision).toBe(2);
  });

  test("a finish that couldn't be synced offline goes at the next chance", async () => {
    const server = api();
    const device = deviceOf(server, await server.signIn(), { 55: PERFEKT });
    device.recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await device.accountSync.sync("finish")).toBe("failed");
    expect(device.history()).toEqual({ 55: PERFEKT });

    device.recorder.intercept = undefined;
    expect(await device.accountSync.sync("online")).toBe("synced");
    expect(device.history()[55]?.synced).toBe(true);
  });

  test("a trip the server refuses stays on the device, isn't sent again and is told apart", async () => {
    const server = api();
    const tooLong = { ...PERFEKT, emojiLine: "✅✅✅✅✅✅" };
    const device = deviceOf(server, await server.signIn(), { 54: tooLong, 55: PERFEKT });

    await device.accountSync.sync("load");
    await device.accountSync.sync("online");

    expect(device.history()).toEqual({
      54: { ...tooLong, synced: "refused" },
      55: { ...PERFEKT, synced: true },
    });
    expect(device.syncs().map(({ entries }) => entries.length)).toEqual([2, 0]);
  });

  test("a history of more than one request's worth goes in several", async () => {
    const server = api();
    const ada = await server.signIn();
    // Trips the test world hasn't opened are refused, which is an answer like any other.
    const trips = Array.from({ length: MAX_SYNC_ENTRIES + 20 }, (_, index) => index + 1);
    const device = deviceOf(server, ada, Object.fromEntries(trips.map((trip) => [trip, PERFEKT])));

    expect(await device.accountSync.sync("load")).toBe("synced");

    expect(device.syncs().map(({ entries }) => entries.length)).toEqual([MAX_SYNC_ENTRIES, 20]);
    expect(Object.keys(device.history())).toHaveLength(trips.length);
    expect(Object.values(device.history()).every(({ synced }) => synced)).toBe(true);
  });

  test("a damaged entry is passed over, and holds nothing else back", async () => {
    const server = api();
    const device = deviceOf(server, await server.signIn(), { 55: PERFEKT });
    const huge = { ...PERFEKT, emojiLine: "✅".repeat(50_000) };
    const damaged = { ...device.history(), 53: null, 54: huge, x: PERFEKT };
    keep(device.storage, "akle:history", damaged);

    expect(await device.accountSync.sync("load")).toBe("synced");

    expect(device.history()).toEqual({
      ...damaged,
      55: { ...PERFEKT, synced: true },
    } as unknown as History);
  });

  test("a finish while the reply is on its way isn't lost, and is synced too", async () => {
    const server = api();
    const device = deviceOf(server, await server.signIn(), { 54: PLUS_ONE });
    device.recorder.intercept = () => {
      device.recorder.intercept = undefined;
      keep(device.storage, "akle:history", { 54: PLUS_ONE, 55: PERFEKT });
      return undefined;
    };

    await device.accountSync.sync("load");

    expect(device.history()).toEqual({
      54: { ...PLUS_ONE, synced: true },
      55: { ...PERFEKT, synced: true },
    });
  });

  test("the revision isn't kept when the history couldn't be, so nothing goes missing", async () => {
    const server = api();
    const other = deviceOf(server, await server.signIn(), { 54: PERFEKT });
    await other.accountSync.sync("load");
    const device = deviceOf(server, await server.signIn());
    const { setItem } = device.storage;
    device.storage.setItem = (key, value) => {
      if (key === "akle:history") throw new Error("QuotaExceededError");
      setItem(key, value);
    };

    expect(await device.accountSync.sync("load")).toBe("failed");
    expect(read(device.storage, "akle:account").historyRevision).toBeNull();

    device.storage.setItem = setItem;
    await device.accountSync.sync("online");
    expect(device.history()[54]).toEqual({ ...PERFEKT, ...FROM_SERVER });
  });

  test("keeps the username as changed on another device, and tells of friend requests", async () => {
    const server = api();
    const ada = await server.signIn();
    const bo = await server.signIn("Bo");
    server.sqlite.run("INSERT INTO friend_requests VALUES (?, ?, 1, NULL)", [bo.id, ada.id]);
    server.sqlite.run("UPDATE players SET nickname = 'Ada2' WHERE id_hash = ?", [ada.playerHash]);
    const device = deviceOf(server, ada);
    let told = 0;
    device.accountSync.subscribe(() => told++);
    expect(device.accountSync.friendRequests()).toBe(0);

    await device.accountSync.sync("load");

    expect(read(device.storage, "akle:account").username).toBe("Ada2");
    expect(device.accountSync.friendRequests()).toBe(1);
    expect(told).toBe(1);
  });
});

describe("the question about the profile", () => {
  test("is known after a sync, for that account only", async () => {
    const server = api();
    const ada = await server.signIn();
    server.sqlite.run("DELETE FROM profile_visibility");
    const device = deviceOf(server, ada);
    expect(device.accountSync.asksAboutProfile()).toBe(false);

    await device.accountSync.sync("load");
    expect(device.accountSync.asksAboutProfile()).toBe(true);

    keep(device.storage, "akle:account", { ...read(device.storage, "akle:account"), id: "other" });
    expect(device.accountSync.asksAboutProfile()).toBe(false);
  });

  test("goes with the answer, and isn't asked by a server that doesn't know of it", async () => {
    const server = api();
    const ada = await server.signIn();
    const device = deviceOf(server, ada);
    await device.accountSync.sync("load");
    expect(device.accountSync.asksAboutProfile()).toBe(false);

    const older = createAccountSync({
      storage: device.storage,
      sender: device.sender,
      fetch: async () =>
        Response.json({ username: "Ada", revision: 0, friendRequests: 0, rejected: [] }),
    });
    expect(await older.sync("load")).toBe("synced");
    expect(older.asksAboutProfile()).toBe(false);
  });
});

describe("a session that has ended", () => {
  test("changes nothing on the device, and stops the syncs", async () => {
    const server = api();
    const ada = await server.signIn();
    const device = deviceOf(server, ada, { 55: PERFEKT });
    server.sqlite.run("DELETE FROM sessions");

    expect(await device.accountSync.sync("load")).toBe("signed-out");
    expect(await device.accountSync.sync("online")).toBe("signed-out");

    expect(device.syncs()).toHaveLength(1);
    expect(device.accountSync.signedOut()).toBe(true);
    expect(device.history()).toEqual({ 55: PERFEKT });
    expect(read(device.storage, "akle:account").id).toBe(ada.id);
  });
});

describe("two tabs", () => {
  test("only one syncs at a time", async () => {
    const server = api();
    const device = deviceOf(server, await server.signIn(), { 55: PERFEKT });
    const other = device.openTab();

    const outcomes = await Promise.all([
      device.accountSync.sync("load"),
      other.accountSync.sync("load"),
    ]);

    expect(outcomes).toEqual(["synced", "busy"]);
    expect(device.syncs()).toHaveLength(1);
  });

  test("a finish waits for the other tab's sync, then goes out", async () => {
    const server = api();
    const device = deviceOf(server, await server.signIn(), { 54: PERFEKT });
    const other = device.openTab();

    const first = device.accountSync.sync("load");
    keep(device.storage, "akle:history", { ...device.history(), 55: PERFEKT });
    expect(await other.accountSync.sync("finish")).toBe("synced");
    await first;

    expect(device.history()[55]?.synced).toBe(true);
  });

  test("one account's history never lands on a device that changed account meanwhile", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const adasPhone = deviceOf(server, ada, { 53: PERFEKT });
    await adasPhone.accountSync.sync("load");
    const bo = await server.signIn("Bo");
    const device = deviceOf(server, ada, { 54: PLUS_ONE });
    // A browser without locks: another tab signs in to Bo while Ada's reply is on its way.
    const signsIn = (account: SignedInDevice) => {
      device.recorder.intercept = async () => {
        device.recorder.intercept = undefined;
        const answer = await server.post(
          "/api/account/sync",
          JSON.stringify({ revision: null, entries: [] }),
          { ...ada.gameHeaders, ...ada.accountHeaders },
        );
        keep(device.storage, "akle:account", {
          id: account.id,
          username: account.username,
          historyRevision: null,
        });
        return answer;
      };
    };
    signsIn(bo);

    expect(await device.accountSync.sync("load")).toBe("failed");

    expect(device.history()).toEqual({ 54: PLUS_ONE });
    expect(read(device.storage, "akle:account")).toEqual({
      id: bo.id,
      username: "Bo",
      historyRevision: null,
    });
  });

  test("a tab still on Ada can't push into the account Bo signed in to", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    const device = deviceOf(server, ada, { 54: PERFEKT });
    device.recorder.cookie = bo.cookie;

    expect(await device.accountSync.sync("load")).toBe("signed-out");

    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM history_entries").get()).toEqual({
      n: 0,
    });
    expect(device.history()).toEqual({ 54: PERFEKT });
  });
});

describe("a player ID left beside the account by an old tab", () => {
  const finished = { format: 1, kind: "daily", trip: 56, guesses: ["B", "C", "D", "E"], hints: 0 };
  const claimedBy = (server: Server) =>
    server.sqlite.query("SELECT account_id FROM claimed_players").all();

  test("is merged at the next sync, results and all, and refused marks are cleared", async () => {
    const server = api();
    const ada = await server.signIn();
    await server.submit([finished]);
    const device = deviceOf(server, ada, {
      55: { ...PERFEKT, sent: { answer: "rejected", version: 1 } },
      54: { ...PERFEKT, sent: { answer: "accepted" } },
    });
    keep(device.storage, "akle:player", PLAYER_ID);

    expect(await device.accountSync.sync("load")).toBe("synced");

    expect(device.storage.getItem("akle:player")).toBeNull();
    expect(claimedBy(server)).toEqual([{ account_id: ada.id }]);
    expect(device.history()).toEqual({
      54: { ...PERFEKT, sent: { answer: "accepted" }, synced: true },
      55: { ...PERFEKT, synced: true },
    });
    await device.sender.sweep("load");
    expect(device.history()[55]?.sent).toEqual({ answer: "accepted" });
    const pool = await (await server.get("/api/daily/56")).json();
    expect(pool.players).toBe(1);
  });

  test("is dropped when another account has it, losing nothing on the device", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    const bosDevice = deviceOf(server, bo);
    keep(bosDevice.storage, "akle:player", PLAYER_ID);
    await bosDevice.accountSync.sync("load");
    const device = deviceOf(server, ada, {
      55: { ...PERFEKT, sent: { answer: "rejected", version: 1 } },
    });
    keep(device.storage, "akle:player", PLAYER_ID);

    expect(await device.accountSync.sync("load")).toBe("synced");

    expect(device.storage.getItem("akle:player")).toBeNull();
    expect(claimedBy(server)).toEqual([{ account_id: bo.id }]);
    expect(device.history()[55]).toEqual({ ...PERFEKT, synced: true });
  });

  test("is kept while it can't be merged yet", async () => {
    const server = api();
    const device = deviceOf(server, await server.signIn(), { 55: PERFEKT });
    keep(device.storage, "akle:player", PLAYER_ID);
    device.recorder.intercept = () => new Response(null, { status: 503 });

    expect(await device.accountSync.sync("load")).toBe("failed");
    expect(read(device.storage, "akle:player")).toBe(PLAYER_ID);

    device.recorder.intercept = undefined;
    expect(await device.accountSync.sync("online")).toBe("synced");
    expect(device.storage.getItem("akle:player")).toBeNull();
  });
});

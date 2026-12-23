import { describe, expect, test } from "bun:test";
import type { AccountName } from "../api/accountContract";
import { newGame } from "../engine/game";
import type { LinkedTrip } from "../freePlay/linkPayload";
import { freePlayRules } from "../freePlay/modeRules";
import { finishedItinerarySaves, saveItinerary } from "../freePlay/itinerarySaves";
import { finishedTripSaves, saveTrip } from "../freePlay/tripSaves";
import { loadPlayerData } from "../globalStats/apiClient";
import { playerCaller, readCaller } from "../globalStats/caller";
import { joinGlobalStats } from "../globalStats/playerId";
import { createResultSender } from "../globalStats/resultSender";
import { RESULT_SOURCES } from "../globalStats/resultSources";
import type { SendState } from "../globalStats/sentMarker";
import { withdrawFromGlobalStats } from "../globalStats/withdraw";
import { type History, readHistory } from "../progress/history";
import { type KeyValueStorage, memoryStorage } from "../progress/storage";
import { api, DEC_20, PLAYER_ID } from "../server/testApi";
import { recordingFetch, sharedLocks } from "../testSupport/appPage";
import { askForLoginCode, signUp, verifyLoginCode } from "./accountClient";
import { createAccountSync } from "./accountSync";
import { isAnythingParked } from "./parkedDevice";
import {
  cancelSignIn,
  checkSession,
  completeSignIn,
  continueWithoutAccount,
  deleteAccount,
  mergeQuestion,
  signOut,
} from "./signIn";

type Server = ReturnType<typeof api>;

const PERFEKT = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };
const PLUS_ONE = { won: true, extra: 1, perfect: false, hintsUsed: 0, emojiLine: "🟥✅✅✅✅" };
const COUNTED = { sent: { answer: "accepted" as const } };
const GUESSES = ["B", "C", "D", "E"];
const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];

const keep = (storage: KeyValueStorage, key: string, value: unknown) =>
  storage.setItem(key, JSON.stringify(value));
const read = (storage: KeyValueStorage, key: string) => JSON.parse(storage.getItem(key) ?? "null");

/** Everything the device keeps, by key. */
function browserStorage() {
  const contents = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (key) => contents.get(key) ?? null,
    setItem: (key, value) => void contents.set(key, value),
    removeItem: (key) => void contents.delete(key),
  };
  const everything = () =>
    Object.fromEntries([...contents].map(([key, text]) => [key, JSON.parse(text)]));
  return { storage, everything };
}

/** A browser with `history` finished on it, joined as `playerId` if given, and one of its tabs. */
function browser(
  server: Server,
  { playerId, history = {} }: { playerId?: string; history?: History } = {},
) {
  const { storage, everything } = browserStorage();
  if (playerId !== undefined) keep(storage, "akle:player", playerId);
  if (Object.keys(history).length > 0) keep(storage, "akle:history", history);
  const recorder = recordingFetch(server);
  const { fetch } = recorder;
  const locks = sharedLocks();
  const openTab = () => {
    const sender = createResultSender({ storage, fetch, sources: RESULT_SOURCES, locks });
    const accountSync = createAccountSync({ storage, fetch, sender, locks });
    return { storage, fetch, sender, accountSync };
  };
  return { ...openTab(), openTab, recorder, everything, history: () => readHistory(storage) };
}
type Browser = ReturnType<typeof browser>;

/** Sends what a finish sets going to its end. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Logs in by an emailed code, creating the account the first time, but leaves the device as is. */
async function logIn(server: Server, { fetch, storage }: Browser, name: string) {
  const asked = await askForLoginCode(fetch, `${name}@example.com`);
  if (asked.kind !== "ok") throw new Error(`No code: ${asked.kind}`);
  const { loginId } = asked.value;
  const code = server.mailbox.sent.at(-1)!.code;
  const playerId = read(storage, "akle:player") ?? undefined;
  const verified = await verifyLoginCode(fetch, playerId, { loginId, code });
  if (verified.kind !== "ok") throw new Error(`Not verified: ${verified.kind}`);
  if (verified.value.kind === "signed-in") return verified.value.account;
  const created = await signUp(fetch, { loginId, username: name, noticeDate: "2026-12-23" });
  if (created.kind !== "ok") throw new Error(`No account: ${created.kind}`);
  return created.value;
}

async function signIn(
  server: Server,
  device: Browser,
  name: string,
  how?: Parameters<typeof completeSignIn>[2],
): Promise<AccountName> {
  const account = await logIn(server, device, name);
  expect(await completeSignIn(device, account, how)).toBe(true);
  await settle();
  return account;
}

const game = (trip: LinkedTrip, guesses: string[]) => ({
  ...newGame(trip, freePlayRules(trip.mode)),
  guesses,
});
/** A resplan's games carry when each trip started. */
const started = (trip: LinkedTrip, guesses: string[]) => ({
  ...game(trip, guesses),
  startedAt: DEC_20 - 60_000,
});

/** A finished free-play trip on the device, unsent. */
const finishTrip = (storage: KeyValueStorage) =>
  saveTrip(storage, {
    versionOrdinal: 0,
    trip: THERE,
    game: game(THERE, ROUTE),
    drawn: false,
    finished: true,
  });

/** A finished resplan on the device, unsent. */
const finishItinerary = (storage: KeyValueStorage) =>
  saveItinerary(storage, {
    versionOrdinal: 0,
    trips: [THERE, BACK],
    play: {
      begun: true,
      current: 2,
      games: [started(THERE, ROUTE), started(BACK, [...ROUTE].reverse())],
    },
  });

const sentStates = (storage: KeyValueStorage) =>
  [...finishedTripSaves(storage), ...finishedItinerarySaves(storage)].map(
    ({ sent }: SendState) => sent?.answer ?? null,
  );

const poolPlayers = async (server: Server, trip: number): Promise<number> =>
  (await (await server.get(`/api/daily/${trip}`)).json()).players;

describe("signing in", () => {
  test("a joined player signs up: their results become the account's, counted once", async () => {
    const server = api();
    const device = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
    await device.sender.sweep("load");
    finishTrip(device.storage);

    const ada = await signIn(server, device, "Ada");

    expect(read(device.storage, "akle:player")).toBeNull();
    expect(read(device.storage, "akle:account")).toEqual({ ...ada, historyRevision: 1 });
    expect(device.history()).toEqual({ 55: { ...PERFEKT, ...COUNTED, synced: true } });
    expect(sentStates(device.storage)).toEqual(["accepted"]);
    expect(await poolPlayers(server, 55)).toBe(1);
    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM players").get()).toEqual({ n: 1 });
  });

  test("a device that never joined signs up: everything finished on it goes out", async () => {
    const server = api();
    const device = browser(server, { history: { 54: PERFEKT, 55: PLUS_ONE } });
    finishTrip(device.storage);
    finishItinerary(device.storage);

    await signIn(server, device, "Ada");

    expect(await poolPlayers(server, 54)).toBe(1);
    expect(await poolPlayers(server, 55)).toBe(1);
    expect(sentStates(device.storage)).toEqual(["accepted", "accepted"]);
  });

  test("a second device brings its own player and history, and gets the first's", async () => {
    const server = api();
    const phone = browser(server, { playerId: PLAYER_ID, history: { 54: PERFEKT, 55: PLUS_ONE } });
    await phone.sender.sweep("load");
    await signIn(server, phone, "Ada");
    const laptop = browser(server, {
      playerId: "11111111-7a4d-4e9f-b1c2-5d6e7f8a9b0c",
      history: { 55: PERFEKT },
    });
    await laptop.sender.sweep("load");
    expect(await poolPlayers(server, 55)).toBe(2);

    await signIn(server, laptop, "Ada");
    await phone.accountSync.sync("online");

    expect(await poolPlayers(server, 55)).toBe(1);
    for (const device of [phone, laptop]) {
      expect(device.history()).toMatchObject({ 54: PERFEKT, 55: PERFEKT });
    }
  });

  test("offline right after logging in, the device is signed in and catches up later", async () => {
    const server = api();
    const device = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
    await device.sender.sweep("load");
    const ada = await logIn(server, device, "Ada");
    device.recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };

    expect(await completeSignIn(device, ada)).toBe(true);
    expect(read(device.storage, "akle:player")).toBe(PLAYER_ID);
    expect(readCaller(device.storage)).toBe(`account:${ada.id}`);

    device.recorder.intercept = undefined;
    // The next page load.
    expect(await device.openTab().accountSync.sync("load")).toBe("synced");
    expect(read(device.storage, "akle:player")).toBeNull();
    expect(await poolPlayers(server, 55)).toBe(1);
  });

  test("a sign-in cut short before the device knew of it is found by its session", async () => {
    const server = api();
    const device = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
    expect(await checkSession(device)).toEqual({ kind: "signed-out" });
    const ada = await logIn(server, device, "Ada");

    const found = await checkSession(device);

    expect(found).toMatchObject({ kind: "unfinished", account: ada });
    // Until it's finished the device plays on as the player it was.
    expect(readCaller(device.storage)).toBe(playerCaller(PLAYER_ID));
    await completeSignIn(device, ada);
    expect(await checkSession(device)).toMatchObject({ kind: "signed-in", account: ada });
  });

  test("storage that can't keep the account leaves the device as it was", async () => {
    const server = api();
    const device = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
    const ada = await logIn(server, device, "Ada");
    const before = device.everything();
    const { setItem } = device.storage;
    device.storage.setItem = (key, value) => {
      if (key === "akle:account") throw new Error("QuotaExceededError");
      setItem(key, value);
    };

    expect(await completeSignIn(device, ada, "keep-apart")).toBe(false);

    expect(device.everything()).toEqual(before);
  });
});

describe("the merge question", () => {
  const ADA = { id: "ada", username: "Ada" };
  const BO = { id: "bo", username: "Bo" };
  const device = (contents: Record<string, unknown>) => {
    const storage = memoryStorage();
    for (const [key, value] of Object.entries(contents)) keep(storage, key, value);
    return storage;
  };

  test("is asked for another account than the device last had, once it has finished games", () => {
    const history = { 55: PERFEKT };
    expect(
      mergeQuestion(device({ "akle:last-account": ADA, "akle:history": history }), BO),
    ).toEqual({ previousUsername: "Ada" });
    expect(
      mergeQuestion(
        device({
          "akle:account": { ...ADA, historyRevision: 1 },
          "akle:last-account": BO,
          "akle:history": history,
        }),
        BO,
      ),
    ).toEqual({ previousUsername: "Ada" });
    const played = device({ "akle:last-account": ADA });
    finishTrip(played);
    expect(mergeQuestion(played, BO)).toEqual({ previousUsername: "Ada" });
  });

  test("isn't asked for the same account, a first one, or with nothing finished", () => {
    const history = { 55: PERFEKT };
    expect(
      mergeQuestion(device({ "akle:last-account": BO, "akle:history": history }), BO),
    ).toBeUndefined();
    expect(mergeQuestion(device({ "akle:history": history }), BO)).toBeUndefined();
    expect(mergeQuestion(device({ "akle:last-account": ADA }), BO)).toBeUndefined();
  });

  test("Avbryt ends the new session and leaves the device as it was", async () => {
    const server = api();
    const tab = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
    const before = tab.everything();
    const ada = await logIn(server, tab, "Ada");

    expect(await cancelSignIn(tab, ada)).toBe(true);

    expect(tab.everything()).toEqual(before);
    expect(await checkSession(tab)).toEqual({ kind: "signed-out" });
  });
});

describe("signing out", () => {
  test("keeps the statistics, un-joins the device, and signing in again asks nothing", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    const ada = await signIn(server, device, "Ada");

    expect(await signOut(device)).toBe("signed-out");

    expect(device.everything()).toEqual({
      "akle:history": { 55: { ...PERFEKT, ...COUNTED } },
      "akle:last-account": ada,
    });
    expect(await checkSession(device)).toEqual({ kind: "signed-out" });
    expect(mergeQuestion(device.storage, ada)).toBeUndefined();
  });

  test("a later Gå med sends only what was never sent", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    await signIn(server, device, "Ada");
    await signOut(device);
    keep(device.storage, "akle:history", { ...device.history(), 56: PERFEKT });

    joinGlobalStats(device.storage);
    await device.sender.sweep("join");

    expect(await poolPlayers(server, 55)).toBe(1);
    expect(await poolPlayers(server, 56)).toBe(1);
  });

  test("fails without the server, and the device stays signed in", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    await signIn(server, device, "Ada");
    const before = device.everything();
    device.recorder.intercept = () => new Response(null, { status: 503 });

    expect(await signOut(device)).toBe("failed");

    expect(device.everything()).toEqual(before);
  });

  test("once another account has the browser's session, only this device is signed out", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    await signIn(server, device, "Ada");
    const bo = await logIn(server, device, "Bo");

    expect(await signOut(device)).toBe("signed-out");

    expect(read(device.storage, "akle:account")).toBeNull();
    expect(await checkSession(device)).toMatchObject({ kind: "unfinished", account: bo });
  });

  test("results finished after the session ended stay, and count once signed in again", async () => {
    const server = api();
    const device = browser(server, { history: { 54: PERFEKT } });
    await signIn(server, device, "Ada");
    server.sqlite.run("DELETE FROM sessions");
    keep(device.storage, "akle:history", { ...device.history(), 55: PERFEKT });
    const tab = device.openTab();
    expect(await tab.accountSync.sync("load")).toBe("signed-out");
    await tab.sender.sweep("load");
    expect(await checkSession(device)).toMatchObject({
      kind: "ended",
      account: { username: "Ada" },
    });
    expect(device.history()[55]).toEqual(PERFEKT);

    const ada = await logIn(server, device, "Ada");
    await completeSignIn(tab, ada);
    await settle();

    expect(device.history()[55]).toEqual({ ...PERFEKT, ...COUNTED, synced: true });
    expect(tab.accountSync.signedOut()).toBe(false);
  });

  test("Fortsätt utan konto leaves the account behind without asking the server", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    const ada = await signIn(server, device, "Ada");
    device.recorder.requests = [];

    expect(await continueWithoutAccount(device)).toBe(true);

    expect(device.recorder.requests).toEqual([]);
    expect(device.everything()).toEqual({
      "akle:history": { 55: { ...PERFEKT, ...COUNTED } },
      "akle:last-account": ada,
    });
  });
});

describe("Slå ihop", () => {
  test("adds the earlier account's history to the new one, counting nothing twice", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    await signIn(server, device, "Ada");
    await signOut(device);

    await signIn(server, device, "Bo", "merge");

    const other = browser(server);
    await signIn(server, other, "Bo");
    expect(other.history()[55]).toMatchObject(PERFEKT);
    expect(await poolPlayers(server, 55)).toBe(1);
  });
});

describe("Håll isär", () => {
  /** A device last signed in to Ada, joined since as a player of its own, with games unsent. */
  async function adasDevice(server: Server) {
    const device = browser(server, { history: { 53: PERFEKT } });
    const ada = await signIn(server, device, "Ada");
    await signOut(device);
    const playerId = joinGlobalStats(device.storage)!;
    keep(device.storage, "akle:history", {
      ...device.history(),
      54: PLUS_ONE,
      55: { ...PERFEKT, sent: { answer: "rejected", version: 1 } },
    });
    await device.sender.sweep("join");
    finishTrip(device.storage);
    finishItinerary(device.storage);
    keep(device.storage, "akle:history", { ...device.history(), 56: PERFEKT });
    keep(device.storage, "akle:game", { tripNumber: 56, guesses: GUESSES });
    return { device, ada, playerId };
  }

  test("shows only the new account's statistics, and sends nothing of the device's own", async () => {
    const server = api();
    const bosPhone = browser(server, { history: { 50: PLUS_ONE } });
    await signIn(server, bosPhone, "Bo");
    const { device } = await adasDevice(server);
    device.recorder.requests = [];

    await signIn(server, device, "Bo", "keep-apart");

    expect(Object.keys(device.history())).toEqual(["50"]);
    expect(isAnythingParked(device.storage)).toBe(true);
    expect(device.storage.getItem("akle:game")).toBeNull();
    expect(device.recorder.calls()).not.toContain("POST /api/results");
    expect(device.recorder.calls()).not.toContain("POST /api/account/device");
    // The saves stay in the device's lists.
    expect(finishedTripSaves(device.storage)).toHaveLength(1);
    expect(await poolPlayers(server, 56)).toBe(0);
  });

  test("signing out brings back everything as it was, and the player still has their data", async () => {
    const server = api();
    const { device, playerId } = await adasDevice(server);
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");

    expect(await signOut(device)).toBe("signed-out");

    expect(device.everything()).toEqual(before);
    const data = await loadPlayerData(device.fetch, playerCaller(playerId));
    expect(data).toMatchObject({ kind: "ok", value: { dailyResults: [{ trip: 54 }] } });
    await device.sender.sweep("load");
    expect(sentStates(device.storage)).toEqual(["accepted", "accepted"]);
    expect(await withdrawFromGlobalStats(device)).toBe(true);
    expect(await loadPlayerData(device.fetch, playerCaller(playerId))).toMatchObject({
      value: { player: null },
    });
  });

  test("a game played as the account is sent to it first, and doesn't stay on the device", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    keep(device.storage, "akle:history", { ...device.history(), 52: PERFEKT });
    keep(device.storage, "akle:game", { tripNumber: 52, guesses: GUESSES });

    expect(await signOut(device)).toBe("signed-out");

    expect(device.everything()).toEqual(before);
    expect(await poolPlayers(server, 52)).toBe(1);
    const elsewhere = browser(server);
    await signIn(server, elsewhere, "Bo");
    expect(elsewhere.history()[52]).toMatchObject(PERFEKT);
  });

  test("signing out waits until such a game has reached the server", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    await signIn(server, device, "Bo", "keep-apart");
    keep(device.storage, "akle:history", { ...device.history(), 52: PERFEKT });
    const before = device.everything();
    for (const failing of ["/api/account/sync", "/api/results"]) {
      device.recorder.intercept = ({ path }) =>
        path === failing ? new Response(null, { status: 503 }) : undefined;
      expect(await signOut(device)).toBe("failed");
      expect(read(device.storage, "akle:account").username).toBe("Bo");
      expect(isAnythingParked(device.storage)).toBe(true);
      expect(device.history()[52]).toMatchObject(PERFEKT);
    }
    expect(read(device.storage, "akle:parked")).toEqual(before["akle:parked"]);

    device.recorder.intercept = undefined;
    expect(await signOut(device)).toBe("signed-out");
    expect(await poolPlayers(server, 52)).toBe(1);
  });

  test("when the session ended elsewhere, unsynced games join the restored statistics", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    server.sqlite.run("DELETE FROM sessions");
    keep(device.storage, "akle:history", { ...device.history(), 52: PERFEKT, 53: PLUS_ONE });

    expect(await continueWithoutAccount(device)).toBe(true);

    expect(device.everything()).toEqual({
      ...before,
      "akle:history": { ...before["akle:history"], 52: PERFEKT },
    });
  });

  test("a game the server refused joins them too, as it is only here", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const { "akle:history": own } = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    const refused = { ...PERFEKT, emojiLine: "✅✅✅✅✅✅" };
    keep(device.storage, "akle:history", { ...device.history(), 51: refused });

    expect(await signOut(device)).toBe("signed-out");

    expect(device.history()).toEqual({
      ...own,
      51: { ...refused, sent: { answer: "rejected", version: 1 } },
    });
  });

  test("two set aside come back one at a time, the last first", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const adas = device.everything();
    const bo = await signIn(server, device, "Bo", "keep-apart");
    keep(device.storage, "akle:history", { ...device.history(), 52: PERFEKT });
    server.sqlite.run("DELETE FROM sessions");
    const { "akle:history": bos } = device.everything();
    await signIn(server, device, "Cia", "keep-apart");
    expect(device.history()).toEqual({});

    expect(await signOut(device)).toBe("signed-out");
    expect(device.history()).toEqual(bos);
    expect(read(device.storage, "akle:last-account")).toEqual(bo);
    expect(isAnythingParked(device.storage)).toBe(true);

    expect(await continueWithoutAccount(device)).toBe(true);
    expect(device.everything()).toEqual({
      ...adas,
      "akle:history": { ...adas["akle:history"], 52: PERFEKT },
    });
  });

  test("a tab still syncing as Ada finishes first, and nothing of hers reaches Bo", async () => {
    const server = api();
    const phone = browser(server, { history: { 50: PLUS_ONE } });
    await signIn(server, phone, "Ada");
    const device = browser(server, { history: { 53: PERFEKT } });
    await signIn(server, device, "Ada");
    const otherTab = device.openTab();
    const adaSyncs = otherTab.accountSync.sync("load");
    const bo = await logIn(server, device, "Bo");

    await completeSignIn(device, bo, "keep-apart");
    await adaSyncs;
    await otherTab.accountSync.sync("online");
    await settle();

    expect(device.history()).toEqual({});
    const [parked] = read(device.storage, "akle:parked");
    expect(Object.keys(parked.history)).toEqual(["50", "53"]);
    const bosEntries = server.sqlite
      .query("SELECT COUNT(*) AS n FROM history_entries WHERE account_id = ?")
      .get(bo.id);
    expect(bosEntries).toEqual({ n: 0 });
  });

  test("without room to set the statistics aside, nothing changes", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const bo = await logIn(server, device, "Bo");
    const before = device.everything();
    const { setItem } = device.storage;
    device.storage.setItem = (key, value) => {
      if (key === "akle:parked") throw new Error("QuotaExceededError");
      setItem(key, value);
    };

    expect(await completeSignIn(device, bo, "keep-apart")).toBe(false);

    expect(device.everything()).toEqual(before);
  });
});

describe("deleting the account", () => {
  test("leaves the device's statistics, with free play and resplan to send anew", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    finishTrip(device.storage);
    await signIn(server, device, "Ada");
    expect(sentStates(device.storage)).toEqual(["accepted"]);

    expect(await deleteAccount(device)).toBe("deleted");

    expect(device.history()).toEqual({ 55: { ...PERFEKT, ...COUNTED } });
    expect(sentStates(device.storage)).toEqual([null]);
    expect(read(device.storage, "akle:account")).toBeNull();
    // Gone, so signing up again asks nothing about it.
    expect(read(device.storage, "akle:last-account")).toBeNull();
    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM accounts").get()).toEqual({ n: 0 });
  });

  test("needs a recent login, and changes nothing without one", async () => {
    const server = api();
    const device = browser(server, { history: { 55: PERFEKT } });
    await signIn(server, device, "Ada");
    const before = device.everything();
    server.passTime(11 * 60_000);

    expect(await deleteAccount(device)).toBe("login-needed");

    expect(device.everything()).toEqual(before);
  });

  test("brings back what was set aside, leaving that player's own marks alone", async () => {
    const server = api();
    const device = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
    finishTrip(device.storage);
    keep(device.storage, "akle:last-account", { id: "ada", username: "Ada" });
    await device.sender.sweep("load");
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");

    expect(await deleteAccount(device)).toBe("deleted");

    expect(device.everything()).toEqual(before);
  });
});

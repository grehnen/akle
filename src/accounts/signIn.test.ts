import { describe, expect, test } from "bun:test";
import type { LinkedTrip } from "../freePlay/linkPayload";
import { finishedTripSaves } from "../freePlay/tripSaves";
import { loadPlayerData } from "../globalStats/apiClient";
import { playerCaller, readCaller } from "../globalStats/caller";
import { joinGlobalStats } from "../globalStats/playerId";
import { withdrawFromGlobalStats } from "../globalStats/withdraw";
import { memoryStorage } from "../progress/storage";
import { api, PLAYER_ID } from "../server/testApi";
import {
  browser,
  COUNTED,
  finishItinerary,
  finishTrip,
  GUESSES,
  keep,
  logIn,
  PERFEKT,
  PLUS_ONE,
  poolPlayers,
  read,
  sentStates,
  type Server,
  settle,
  signIn,
  THERE,
} from "../testSupport/accountBrowser";
import { isAnythingSetAside } from "./setAsideDevice";
import {
  cancelSignIn,
  checkSession,
  completeSignIn,
  continueWithoutAccount,
  deleteAccount,
  hasRefusedTrips,
  losesResults,
  mergeQuestion,
  signOut,
} from "./signIn";

const UNLIMITED: LinkedTrip = { ...THERE, mode: { kind: "unlimited" } };

describe("signing in", () => {
  test("a joined player signs up: their results become the account's, counted once", async () => {
    const server = api();
    const device = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
    await device.sender.sweep("load");
    finishTrip(device.storage);

    const ada = await signIn(server, device, "Ada");

    expect(read(device.storage, "akle:player")).toBeNull();
    expect(read(device.storage, "akle:account")).toMatchObject({ ...ada, historyRevision: 1 });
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
      expect(device.history()).toMatchObject({ 54: PERFEKT, 55: PLUS_ONE });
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

    expect(await completeSignIn(device, ada)).toBe("signed-in");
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

    expect(await completeSignIn(device, ada)).toBe("no-room");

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
    ).toMatchObject({ previousUsername: "Ada" });
    expect(
      mergeQuestion(
        device({
          "akle:account": { ...ADA, historyRevision: 1 },
          "akle:last-account": BO,
          "akle:history": history,
        }),
        BO,
      ),
    ).toMatchObject({ previousUsername: "Ada" });
    const played = device({ "akle:last-account": ADA });
    finishTrip(played);
    expect(mergeQuestion(played, BO)).toMatchObject({ previousUsername: "Ada" });
  });

  test("is asked for a deleted account's statistics, which no longer say whose they were", () => {
    const deleted = { "akle:last-account": { deleted: true } };
    expect(
      mergeQuestion(device({ ...deleted, "akle:history": { 55: PERFEKT } }), BO),
    ).toMatchObject({ previousUsername: null });
    expect(mergeQuestion(device(deleted), BO)).toBeUndefined();
  });

  test("isn't asked for the same account, a first one, or with nothing finished", () => {
    const history = { 55: PERFEKT };
    expect(
      mergeQuestion(device({ "akle:last-account": BO, "akle:history": history }), BO),
    ).toBeUndefined();
    expect(mergeQuestion(device({ "akle:history": history }), BO)).toBeUndefined();
    expect(mergeQuestion(device({ "akle:last-account": ADA }), BO)).toBeUndefined();
  });

  test("is asked for a daily trip left unfinished, even with nothing finished", () => {
    const game = { tripNumber: 56, guesses: ["B"] };
    const ada = { "akle:last-account": ADA, "akle:game": game };
    expect(mergeQuestion(device(ada), BO)).toEqual({
      previousUsername: "Ada",
      statistics: false,
      unfinishedTrip: true,
    });
    expect(mergeQuestion(device({ ...ada, "akle:history": { 55: PERFEKT } }), BO)).toEqual({
      previousUsername: "Ada",
      statistics: true,
      unfinishedTrip: true,
    });
    const hinted = { tripNumber: 56, guesses: [], hints: { taken: 1, nextKommun: "B" } };
    expect(mergeQuestion(device({ ...ada, "akle:game": hinted }), BO)).toBeDefined();
    // Opened but not begun, finished, or nobody else's.
    const opened = { tripNumber: 56, guesses: [] };
    expect(mergeQuestion(device({ ...ada, "akle:game": opened }), BO)).toBeUndefined();
    expect(mergeQuestion(device({ ...ada, "akle:history": { 56: PERFEKT } }), BO)).toMatchObject({
      unfinishedTrip: false,
    });
    expect(mergeQuestion(device(ada), ADA)).toBeUndefined();
    expect(mergeQuestion(device({ "akle:game": game }), BO)).toBeUndefined();
  });

  test("leaves out a daily trip from a day before the page was opened", () => {
    const ada = { "akle:last-account": ADA, "akle:game": { tripNumber: 56, guesses: ["B"] } };
    expect(mergeQuestion(device(ada), BO, 57)).toBeUndefined();
    expect(
      mergeQuestion(device({ ...ada, "akle:history": { 55: PERFEKT } }), BO, 57),
    ).toMatchObject({ statistics: true, unfinishedTrip: false });
    expect(mergeQuestion(device(ada), BO, 56)).toMatchObject({ unfinishedTrip: true });
    // Begun in a tab opened later than this one.
    expect(mergeQuestion(device(ada), BO, 55)).toMatchObject({ unfinishedTrip: true });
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

describe("an answer to a merge question that no longer holds", () => {
  /** The device last had Ada's account, and a tab asks about her statistics for Bo. */
  async function askedForBo() {
    const server = api();
    const device = browser(server, { history: { 41: PERFEKT } });
    await signIn(server, device, "Ada");
    await signOut(device);
    const bo = await logIn(server, device, "Bo");
    const question = mergeQuestion(device.storage, bo)!;
    expect(question).toMatchObject({ previousUsername: "Ada" });
    return { server, device, bo, question };
  }
  const historyOf = (server: Server, { id }: { id: string }) =>
    server.sqlite.query("SELECT trip_number FROM history_entries WHERE account_id = ?").all(id);

  test.each(["merge", "keep-apart"] as const)(
    "%s: another account has signed in, in another tab",
    async (how) => {
      const { server, device, bo, question } = await askedForBo();
      await cancelSignIn(device, bo);
      await signIn(server, device, "Cia", "keep-apart");
      keep(device.storage, "akle:history", { 45: PERFEKT });
      await device.accountSync.sync("finish");
      const before = device.everything();

      expect(await completeSignIn(device, bo, { how, question })).toBe("ask-again");

      expect(device.everything()).toEqual(before);
      // With Bo's session back the question is another one, and Cia's game isn't in it.
      await logIn(server, device, "Bo");
      expect(await completeSignIn(device, bo, { how, question })).toBe("ask-again");
      expect(device.everything()).toEqual(before);
      expect(historyOf(server, bo)).toEqual([]);
      expect(mergeQuestion(device.storage, bo)).toMatchObject({ previousUsername: "Cia" });
    },
  );

  test("the login was only cancelled in another tab", async () => {
    const { device, bo, question } = await askedForBo();
    finishTrip(device.storage);
    await cancelSignIn(device, bo);
    const before = device.everything();

    expect(await completeSignIn(device, bo, { how: "merge", question })).toBe("ask-again");

    expect(device.everything()).toEqual(before);
  });

  test("another tab has signed the same account in already", async () => {
    const { server, device, bo, question } = await askedForBo();
    await signIn(server, device, "Bo", "keep-apart");
    const before = device.everything();

    expect(await completeSignIn(device, bo, { how: "merge", question })).toBe("ask-again");

    expect(device.everything()).toEqual(before);
  });

  test("without the server nothing is merged, as nothing says that the login still holds", async () => {
    const { device, bo, question } = await askedForBo();
    const before = device.everything();
    device.recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };

    expect(await completeSignIn(device, bo, { how: "merge", question })).toBe("unreachable");

    expect(device.everything()).toEqual(before);
  });

  test("a device that got something to ask about while the login was checked asks", async () => {
    const server = api();
    const device = browser(server);
    const bo = await logIn(server, device, "Bo");
    expect(mergeQuestion(device.storage, bo)).toBeUndefined();
    keep(device.storage, "akle:last-account", { id: "ada", username: "Ada" });
    keep(device.storage, "akle:history", { 41: PERFEKT });

    expect(await completeSignIn(device, bo)).toBe("ask-again");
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

    expect(await continueWithoutAccount(device, { losing: true })).toBe("left");

    expect(device.recorder.requests).toEqual([]);
    expect(device.everything()).toEqual({
      "akle:history": { 55: { ...PERFEKT, ...COUNTED } },
      "akle:last-account": ada,
    });
  });
});

describe("signing out when something can't be sent", () => {
  /** The server answers `path` with a 500 until told otherwise. */
  const failing = (device: ReturnType<typeof browser>, path: string) => {
    device.recorder.intercept = (request) =>
      request.path === path ? new Response(null, { status: 500 }) : undefined;
  };

  test("however often it's tried, no result is given up without a word", async () => {
    const server = api();
    const device = browser(server);
    await signIn(server, device, "Ada");
    finishTrip(device.storage);
    keep(device.storage, "akle:history", { 55: PERFEKT });
    failing(device, "/api/results");

    for (let press = 0; press < 7; press++) expect(await signOut(device)).toBe("unsent");

    expect(device.sender.unsent()).toHaveLength(2);
    expect(read(device.storage, "akle:account").username).toBe("Ada");
    device.recorder.intercept = undefined;
    expect(await signOut(device)).toBe("signed-out");
    expect(sentStates(device.storage)).toEqual(["accepted"]);
    expect(await poolPlayers(server, 55)).toBe(1);
  });

  test("the player can leave all the same, and then it is sent as nobody", async () => {
    const server = api();
    const device = browser(server);
    await signIn(server, device, "Ada");
    finishTrip(device.storage);
    failing(device, "/api/results");
    expect(await signOut(device)).toBe("unsent");

    expect(await signOut(device, { losing: true })).toBe("signed-out");

    expect(await checkSession(device)).toEqual({ kind: "signed-out" });
    device.recorder.intercept = undefined;
    joinGlobalStats(device.storage);
    await device.openTab().sender.sweep("join");
    expect(sentStates(device.storage)).toEqual(["given-up"]);
  });

  test("a history that never syncs holds nobody: it stays, or they choose to lose it", async () => {
    const server = api();
    const device = browser(server);
    await signIn(server, device, "Ada");
    keep(device.storage, "akle:history", { 55: PERFEKT });
    failing(device, "/api/account/sync");
    // Counted, and still on the device: nothing is lost.
    expect(await signOut(device)).toBe("signed-out");
    expect(device.history()).toEqual({ 55: { ...PERFEKT, ...COUNTED } });

    device.recorder.intercept = undefined;
    await signIn(server, device, "Bo", "keep-apart");
    keep(device.storage, "akle:history", { 54: PLUS_ONE });
    failing(device, "/api/account/sync");
    expect(await signOut(device)).toBe("unsent");
    expect(device.history()[54]).toMatchObject(PLUS_ONE);
    expect(await signOut(device, { losing: true })).toBe("signed-out");
    expect(Object.keys(device.history())).toEqual(["55"]);
  });
});

describe("a game finished in another tab while this one leaves the account", () => {
  /** Runs `finish` as the sign-out reaches the server. */
  const duringSignOut = (device: ReturnType<typeof browser>, finish: () => void) => {
    device.recorder.intercept = ({ method, path }) => {
      if (method === "DELETE" && path === "/api/account/session") finish();
      return undefined;
    };
  };

  test.each(["merge", "keep-apart"] as const)(
    "waits for the player to sign in again, after %s",
    async (how) => {
      const server = api();
      const device = browser(server, { history: { 41: PERFEKT } });
      await signIn(server, device, "Ada");
      await signOut(device);
      await signIn(server, device, "Bo", how);
      duringSignOut(device, () => {
        finishTrip(device.storage);
        keep(device.storage, "akle:history", { ...device.history(), 55: PLUS_ONE });
      });

      expect(await signOut(device)).toBe("session-over");

      device.recorder.intercept = undefined;
      expect(await checkSession(device)).toMatchObject({
        kind: "ended",
        account: { username: "Bo" },
      });
      expect(losesResults(device)).toBe(true);
      await signIn(server, device, "Bo");
      expect(sentStates(device.storage)).toEqual(["accepted"]);
      expect(await poolPlayers(server, 55)).toBe(1);
      expect(await signOut(device)).toBe("signed-out");
    },
  );

  test("isn't lost by leaving what was already said to be lost", async () => {
    const server = api();
    const device = browser(server);
    await signIn(server, device, "Ada");
    finishTrip(device.storage);
    device.recorder.intercept = ({ method, path }) => {
      if (method === "DELETE") finishTrip(device.storage, UNLIMITED);
      return path === "/api/results" ? new Response(null, { status: 500 }) : undefined;
    };

    expect(await signOut(device, { losing: true })).toBe("session-over");

    expect(sentStates(device.storage)).toEqual([null, null]);
  });

  test("is told of before Fortsätt utan konto, if the page didn't know of it", async () => {
    const server = api();
    const device = browser(server);
    await signIn(server, device, "Ada");
    server.sqlite.run("DELETE FROM sessions");
    finishTrip(device.storage);
    const before = device.everything();

    expect(await continueWithoutAccount(device)).toBe("losing");

    expect(device.everything()).toEqual(before);
  });
});

describe("a daily trip left unfinished with nothing set aside", () => {
  const GAME = { tripNumber: 56, guesses: ["B", "C"] };

  test.each(["Logga ut", "Fortsätt utan konto"])("stays on the device after %s", async (leave) => {
    const server = api();
    const device = browser(server);
    await signIn(server, device, "Ada");
    keep(device.storage, "akle:game", GAME);
    if (leave === "Logga ut") expect(await signOut(device)).toBe("signed-out");
    else {
      server.sqlite.run("DELETE FROM sessions");
      expect(await continueWithoutAccount(device, { losing: true })).toBe("left");
    }

    expect(read(device.storage, "akle:game")).toEqual(GAME);
    // Another account is asked about it, and may take it over or set it aside.
    const bo = await logIn(server, device, "Bo");
    expect(mergeQuestion(device.storage, bo)).toMatchObject({ unfinishedTrip: true });
    expect(await completeSignIn(device, bo)).toBe("ask-again");
    await signIn(server, device, "Bo", "keep-apart");
    expect(device.storage.getItem("akle:game")).toBeNull();
    expect(await signOut(device)).toBe("signed-out");
    expect(read(device.storage, "akle:game")).toEqual(GAME);
  });
});

describe("a tab that found the session over", () => {
  test("goes on once another tab has signed in to the account again", async () => {
    const server = api();
    const device = browser(server, { history: { 54: PERFEKT } });
    await signIn(server, device, "Ada");
    server.sqlite.run("DELETE FROM sessions");
    keep(device.storage, "akle:history", { ...device.history(), 55: PERFEKT });
    const [syncing, sending] = [device.openTab(), device.openTab()];
    expect(await syncing.accountSync.sync("load")).toBe("signed-out");
    await sending.sender.sweep("load");
    expect(syncing.accountSync.signedOut()).toBe(true);
    // Until then neither asks the server again.
    device.recorder.requests = [];
    await syncing.accountSync.sync("online");
    await sending.sender.sweep("online");
    expect(device.recorder.calls()).toEqual([]);

    await signIn(server, device, "Ada");
    expect(syncing.accountSync.signedOut()).toBe(false);
    keep(device.storage, "akle:history", { ...device.history(), 56: PLUS_ONE });
    await sending.sender.sweep("online");
    await syncing.accountSync.sync("online");

    expect(device.history()[56]).toEqual({ ...PLUS_ONE, ...COUNTED, synced: true });
  });

  test("goes on even when the new login leaves the account stored as it was", async () => {
    const server = api();
    const device = browser(server, { history: { 54: PERFEKT } });
    await signIn(server, device, "Ada");
    const synced = read(device.storage, "akle:account");
    server.sqlite.run("DELETE FROM sessions");
    const [syncing, sending] = [device.openTab(), device.openTab()];
    expect(await syncing.accountSync.sync("load")).toBe("signed-out");
    finishTrip(device.storage);
    await sending.sender.sweep("load");

    await signIn(server, device, "Ada");
    expect(read(device.storage, "akle:account")).toMatchObject({
      id: synced.id,
      username: synced.username,
      historyRevision: synced.historyRevision,
    });

    expect(syncing.accountSync.signedOut()).toBe(false);
    expect(await syncing.accountSync.sync("online")).toBe("synced");
    finishTrip(device.storage, UNLIMITED);
    await sending.sender.sweep("load");
    expect(sentStates(device.storage)).toEqual(["accepted", "accepted"]);
  });

  test("a refusal still on its way when another tab signs in doesn't hold the new sign-in", async () => {
    const server = api();
    const device = browser(server);
    await signIn(server, device, "Ada");
    server.sqlite.run("DELETE FROM sessions");
    finishTrip(device.storage);
    const tab = device.openTab();
    let refuse = () => {};
    device.recorder.intercept = ({ path }) =>
      path === "/api/results"
        ? new Promise((resolve) => {
            refuse = () => resolve(new Response(null, { status: 401 }));
          })
        : undefined;
    const sending = tab.sender.sendNow(tab.sender.unsent());
    device.recorder.intercept = undefined;
    await signIn(server, device, "Ada");
    refuse();
    await sending;

    finishTrip(device.storage, UNLIMITED);
    await tab.sender.sweep("load");
    expect(sentStates(device.storage)).toEqual(["accepted", "accepted"]);
  });
});

test("a tab forgets the account's friend requests when another tab signs out of it", async () => {
  const server = api();
  const device = browser(server);
  const ada = await signIn(server, device, "Ada");
  const bo = await server.signIn("Bo");
  server.sqlite.run("INSERT INTO friend_requests VALUES (?, ?, 1, NULL)", [bo.id, ada.id]);
  const otherTab = device.openTab();
  await otherTab.accountSync.sync("load");
  expect(otherTab.accountSync.friendRequests()).toBe(1);

  await signOut(device);

  expect(otherTab.accountSync.friendRequests()).toBe(0);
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
    expect(isAnythingSetAside(device.storage)).toBe(true);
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
    const before = device.everything();
    for (const failing of ["/api/results", "/api/account/sync"]) {
      device.recorder.intercept = ({ path }) =>
        path === failing ? new Response(null, { status: 503 }) : undefined;
      keep(device.storage, "akle:history", { ...device.history(), 52: PERFEKT });
      expect(await signOut(device)).toBe("unsent");
      expect(read(device.storage, "akle:account").username).toBe("Bo");
      expect(isAnythingSetAside(device.storage)).toBe(true);
      expect(device.history()[52]).toMatchObject(PERFEKT);
    }
    expect(read(device.storage, "akle:set-aside")).toEqual(before["akle:set-aside"]);

    device.recorder.intercept = undefined;
    expect(await signOut(device)).toBe("signed-out");
    expect(await poolPlayers(server, 52)).toBe(1);
  });

  test("signing out waits for free play and resplans too, and sends them as the account", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const bo = await signIn(server, device, "Bo", "keep-apart");
    finishTrip(device.storage, UNLIMITED);
    device.recorder.intercept = ({ path }) =>
      path === "/api/results" ? new Response(null, { status: 503 }) : undefined;
    expect(await signOut(device)).toBe("unsent");
    expect(read(device.storage, "akle:account").username).toBe("Bo");

    device.recorder.intercept = undefined;
    device.recorder.requests = [];
    expect(await signOut(device)).toBe("signed-out");

    const sent = device.recorder.requests.filter(({ path }) => path === "/api/results");
    expect(sent.map(({ headers }) => headers["akle-account"])).toEqual([bo.id]);
  });

  test("signing out once the session is over loses no result without a word", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    await signIn(server, device, "Bo", "keep-apart");
    expect(losesResults(device)).toBe(false);
    finishTrip(device.storage, UNLIMITED);
    server.sqlite.run("DELETE FROM sessions");
    const before = device.everything();

    expect(await signOut(device)).toBe("session-over");

    expect(losesResults(device)).toBe(true);
    expect(device.everything()).toEqual(before);
    // Signed in again, nothing is lost.
    await signIn(server, device, "Bo");
    expect(losesResults(device)).toBe(false);
    expect(await signOut(device)).toBe("signed-out");
  });

  test("when the session ended elsewhere, unsynced games don't join the restored statistics", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    server.sqlite.run("DELETE FROM sessions");
    keep(device.storage, "akle:history", { ...device.history(), 52: PERFEKT, 53: PLUS_ONE });
    expect(losesResults(device)).toBe(true);

    expect(await continueWithoutAccount(device, { losing: true })).toBe("left");

    expect(device.everything()).toEqual(before);
  });

  test("a game the server refused doesn't join them either", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    const refused = { ...PERFEKT, emojiLine: "✅✅✅✅✅✅" };
    keep(device.storage, "akle:history", { ...device.history(), 51: refused });
    expect(hasRefusedTrips(device.storage)).toBe(false);
    await device.accountSync.sync("finish");
    expect(hasRefusedTrips(device.storage)).toBe(true);

    expect(await signOut(device)).toBe("signed-out");

    expect(device.everything()).toEqual(before);
  });

  test("a daily game left unfinished waits for its player, and the account's goes", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    keep(device.storage, "akle:game", { tripNumber: 57, guesses: ["X1"] });
    const before = device.everything();

    await signIn(server, device, "Bo", "keep-apart");
    expect(device.storage.getItem("akle:game")).toBeNull();
    keep(device.storage, "akle:game", { tripNumber: 57, guesses: ["B", "C"] });
    expect(await signOut(device)).toBe("signed-out");

    expect(device.everything()).toEqual(before);
  });

  test("an unsent game whose link the account has played too comes back in its place", async () => {
    const server = api();
    const elsewhere = browser(server);
    await signIn(server, elsewhere, "Bo");
    finishTrip(elsewhere.storage);
    await elsewhere.sender.sweep("load");
    const { device, playerId } = await adasDevice(server);
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    // A worse game, so the server says it has Bo's already.
    finishTrip(device.storage, THERE, ["0191", "0102", "0103", "0104"]);
    await device.sender.sweep("load");
    expect(sentStates(device.storage)[0]).toBe("duplicate");

    expect(await signOut(device)).toBe("signed-out");

    expect(device.everything()).toEqual(before);
    await device.sender.sweep("load");
    const data = await loadPlayerData(device.fetch, playerCaller(playerId));
    expect(data).toMatchObject({ value: { tripResults: [{ won: true, extra: 0 }] } });
  });

  test("two set aside come back one at a time, the last first", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const adas = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    keep(device.storage, "akle:history", { ...device.history(), 52: PERFEKT });
    server.sqlite.run("DELETE FROM sessions");
    const bos = device.everything();
    await signIn(server, device, "Cia", "keep-apart");
    expect(device.history()).toEqual({});

    expect(await signOut(device)).toBe("signed-out");
    // Bo's session is still over, so the game not yet sent waits for Bo.
    expect(device.everything()).toEqual(bos);
    expect(isAnythingSetAside(device.storage)).toBe(true);

    expect(await continueWithoutAccount(device, { losing: true })).toBe("left");
    expect(device.everything()).toEqual(adas);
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

    const question = mergeQuestion(device.storage, bo);
    const signedIn = completeSignIn(device, bo, { how: "keep-apart", question });
    await adaSyncs;
    // What Ada's sync brought in may have changed the question; it hasn't here.
    expect(await signedIn).toBe("signed-in");
    await otherTab.accountSync.sync("online");
    await settle();

    expect(device.history()).toEqual({});
    const [aside] = read(device.storage, "akle:set-aside");
    expect(Object.keys(aside.history)).toEqual(["50", "53"]);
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
      if (key === "akle:set-aside") throw new Error("QuotaExceededError");
      setItem(key, value);
    };

    const question = mergeQuestion(device.storage, bo);
    expect(await completeSignIn(device, bo, { how: "keep-apart", question })).toBe("no-room");

    expect(device.everything()).toEqual(before);
  });

  test("without room to bring them back, the device keeps the account", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    await signIn(server, device, "Bo", "keep-apart");
    const before = device.everything();
    const { setItem } = device.storage;
    device.storage.setItem = (key, value) => {
      if (key === "akle:itineraries") throw new Error("QuotaExceededError");
      setItem(key, value);
    };

    expect(await continueWithoutAccount(device)).toBe("no-room");

    expect(device.everything()).toEqual(before);
  });

  test("what a device without any account finished meanwhile is its own, and stays", async () => {
    const server = api();
    const { device } = await adasDevice(server);
    const before = device.everything();
    await signIn(server, device, "Bo", "keep-apart");
    // As if the browser had dropped the account.
    device.storage.removeItem("akle:account");
    keep(device.storage, "akle:history", { 52: PLUS_ONE });

    expect(await continueWithoutAccount(device, { losing: true })).toBe("left");

    expect(device.history()).toEqual({ ...before["akle:history"], 52: PLUS_ONE });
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
    // Whoever signs in next is asked before it is merged, though nothing says whose it was.
    expect(read(device.storage, "akle:last-account")).toEqual({ deleted: true });
    expect(mergeQuestion(device.storage, { id: "bo", username: "Bo" })).toMatchObject({
      previousUsername: null,
    });
    expect(server.sqlite.query("SELECT COUNT(*) AS n FROM accounts").get()).toEqual({ n: 0 });
  });

  describe("without room on the device for what comes after", () => {
    /** Refuses to store `key` until the returned function is called. */
    function refuseToStore({ storage }: ReturnType<typeof browser>, key: string) {
      const { setItem } = storage;
      storage.setItem = (name, value) => {
        if (name === key) throw new Error("QuotaExceededError");
        setItem(name, value);
      };
      return () => void (storage.setItem = setItem);
    }

    test("the device knows that the account is gone, and finishes later", async () => {
      const server = api();
      const device = browser(server, { history: { 55: PERFEKT } });
      await signIn(server, device, "Ada");
      finishTrip(device.storage);
      const makeRoom = refuseToStore(device, "akle:last-account");

      expect(await deleteAccount(device)).toBe("deleted");

      expect(await checkSession(device)).toMatchObject({
        kind: "ended",
        account: { deleted: true },
      });
      device.recorder.requests = [];
      expect(await device.openTab().accountSync.sync("load")).toBe("signed-out");
      expect(device.recorder.calls()).toEqual([]);
      // What is on the device becomes its own, so there is nothing to warn about.
      expect(losesResults(device)).toBe(false);
      expect(mergeQuestion(device.storage, { id: "bo", username: "Bo" })).toMatchObject({
        previousUsername: null,
      });
      expect(await continueWithoutAccount(device)).toBe("no-room");
      makeRoom();
      expect(await continueWithoutAccount(device)).toBe("left");
      expect(read(device.storage, "akle:account")).toBeNull();
      expect(read(device.storage, "akle:last-account")).toEqual({ deleted: true });
      expect(sentStates(device.storage)).toEqual([null]);
    });

    test("another account that signs in first is asked, and takes over what was there", async () => {
      const server = api();
      const device = browser(server);
      await signIn(server, device, "Ada");
      finishTrip(device.storage);
      await device.sender.sweep("load");
      const makeRoom = refuseToStore(device, "akle:last-account");
      expect(await deleteAccount(device)).toBe("deleted");
      makeRoom();

      const bo = await signIn(server, device, "Bo", "merge");

      expect(sentStates(device.storage)).toEqual(["accepted"]);
      expect(read(device.storage, "akle:account")).toMatchObject(bo);
      expect(read(device.storage, "akle:account").deleted).toBeUndefined();
      expect(server.sqlite.query("SELECT COUNT(*) AS n FROM trip_results").get()).toEqual({ n: 1 });
    });

    test("what was set aside comes back later, and the account's games never join it", async () => {
      const server = api();
      const device = browser(server, { playerId: PLAYER_ID, history: { 55: PERFEKT } });
      keep(device.storage, "akle:last-account", { id: "ada", username: "Ada" });
      const before = device.everything();
      await signIn(server, device, "Bo", "keep-apart");
      keep(device.storage, "akle:history", { 54: PLUS_ONE });
      const makeRoom = refuseToStore(device, "akle:last-account");

      expect(await deleteAccount(device)).toBe("deleted");

      expect(isAnythingSetAside(device.storage)).toBe(true);
      makeRoom();
      expect(await continueWithoutAccount(device)).toBe("left");
      expect(device.everything()).toEqual(before);
    });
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

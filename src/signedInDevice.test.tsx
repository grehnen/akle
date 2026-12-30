import { describe, expect, test } from "bun:test";
import { completeSignIn, mergeQuestion, signOut } from "./accounts/signIn";
import { globalStatsOver } from "./globalStats/globalStats";
import { memoryStorage } from "./progress/storage";
import { api, PLAYER_ID, type SignedInDevice } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

const { openTab, click, play, comeBackOnline, settle, tellOtherTabs } = await setUpAppPage();

type Server = ReturnType<typeof api>;

const PERFECT = ["B", "C", "D", "E"];
const PERFEKT = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };

/** A browser's storage signed in to the account, its history not yet fetched. */
function signedInTo({ id, username }: Pick<SignedInDevice, "id" | "username">) {
  const storage = memoryStorage();
  storage.setItem("akle:account", JSON.stringify({ id, username, historyRevision: null }));
  return storage;
}

const read = (storage: ReturnType<typeof memoryStorage>, key: string) =>
  JSON.parse(storage.getItem(key) ?? "null");

describe("playing on a signed-in device", () => {
  test("a finish counts for the account, whose pool marks it", async () => {
    const server = api();
    const ada = await server.signIn();
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const storage = signedInTo(ada);

    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);
    await click(buttonNamed(tab, "Global statistik"));

    expect(read(storage, "akle:history")[56].sent).toEqual({ answer: "accepted" });
    expect(tab.querySelector("#result-panel-global li[aria-current]")?.textContent).toContain("Du");
    expect(storage.getItem("akle:player")).toBeNull();
  });
});

describe("syncing", () => {
  /** Has another device of the account finish the trips, all Perfekt. */
  async function finishedElsewhere(server: Server, account: SignedInDevice, trips: number[]) {
    const entries = trips.map((trip) => ({ trip, emojiLine: "✅✅✅✅", hints: 0 }));
    const headers = { ...account.gameHeaders, ...account.accountHeaders };
    await server.post("/api/account/sync", JSON.stringify({ revision: null, entries }), headers);
  }
  const syncsAndSends = (recorder: ReturnType<typeof recordingFetch>) =>
    recorder.calls().filter((call) => call.startsWith("POST"));

  test("on load the history syncs before the results go out", async () => {
    const server = api();
    const ada = await server.signIn();
    await finishedElsewhere(server, ada, [54]);
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const storage = signedInTo(ada);
    storage.setItem("akle:history", JSON.stringify({ 55: PERFEKT }));

    await openTab(storage, recorder.fetch);

    expect(syncsAndSends(recorder)).toEqual(["POST /api/account/sync", "POST /api/results"]);
    expect(recorder.requests[1]?.body).toMatchObject({ items: [{ trip: 55 }] });
    expect(read(storage, "akle:history")).toEqual({
      54: { ...PERFEKT, sent: { answer: "duplicate" }, synced: true },
      55: { ...PERFEKT, sent: { answer: "accepted" }, synced: true },
    });
  });

  test("a finish is synced at once, and on coming back online if that failed", async () => {
    const server = api();
    const ada = await server.signIn();
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const storage = signedInTo(ada);
    const tab = await openTab(storage, recorder.fetch);
    recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };
    recorder.requests = [];

    await play(tab, PERFECT);
    expect([...syncsAndSends(recorder)].sort()).toEqual([
      "POST /api/account/sync",
      "POST /api/results",
    ]);
    expect(read(storage, "akle:history")[56].synced).toBeUndefined();

    recorder.intercept = undefined;
    await comeBackOnline();
    expect(read(storage, "akle:history")[56]).toEqual({
      ...PERFEKT,
      guesses: PERFECT,
      sent: { answer: "accepted" },
      synced: true,
    });
  });

  test("open statistics show what another device finished once the sync is in", async () => {
    const server = api();
    const ada = await server.signIn();
    const storage = signedInTo(ada);
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const tab = await openTab(storage, recorder.fetch);
    await click(tab.querySelector<HTMLElement>('[aria-label="Visa statistik"]')!);
    const played = () => tab.querySelector("dialog .stats-figures")?.textContent;
    expect(played()).toStartWith("Spelade0");

    await finishedElsewhere(server, ada, [54, 55]);
    await comeBackOnline();

    expect(played()).toStartWith("Spelade2");
  });

  test("a loss from another device finds its row in the statistics", async () => {
    const server = api();
    const ada = await server.signIn();
    const headers = { ...ada.gameHeaders, ...ada.accountHeaders };
    const loss = { trip: 55, emojiLine: "🟧".repeat(9), hints: 0 };
    await server.post(
      "/api/account/sync",
      JSON.stringify({ revision: null, entries: [loss] }),
      headers,
    );
    const storage = signedInTo(ada);
    const tab = await openTab(storage, recordingFetch(server, { cookie: ada.cookie }).fetch);

    await click(tab.querySelector<HTMLElement>('[aria-label="Visa statistik"]')!);

    expect(tab.querySelector("dialog")?.textContent).toContain("3+ ifrån1");
  });

  test("once the session is over, a page load asks once and sends no results", async () => {
    const recorder = recordingFetch(api());
    const storage = signedInTo({ id: "acc-1", username: "Ada" });
    storage.setItem("akle:history", JSON.stringify({ 55: PERFEKT }));

    await openTab(storage, recorder.fetch);
    await comeBackOnline();

    expect(recorder.calls()).toEqual(["POST /api/account/sync"]);
    expect(read(storage, "akle:history")).toEqual({ 55: PERFEKT });
  });
});

describe("today's trip, already finished on another device", () => {
  const PLUS_TWO = {
    won: true,
    extra: 2,
    perfect: false,
    hintsUsed: 0,
    emojiLine: "🟥🟥✅✅✅✅",
    sent: { answer: "duplicate" },
    synced: true,
  };
  /** The result as shared, after its heading. */
  async function shared(tab: HTMLElement) {
    let copied = "";
    Object.assign(globalThis.navigator, {
      clipboard: { writeText: async (text: string) => void (copied = text) },
    });
    await click(buttonNamed(tab, "Dela resultat"));
    Reflect.deleteProperty(globalThis.navigator, "clipboard");
    return copied;
  }

  /** Two signed-in browsers of one account, as phone and laptop. */
  async function twoDevices() {
    const server = api();
    const phone = await server.signIn();
    const laptop = await server.signIn();
    const deviceOf = (account: SignedInDevice) => ({
      storage: signedInTo(account),
      recorder: recordingFetch(server, { cookie: account.cookie }),
    });
    return { server, phone: deviceOf(phone), laptop: deviceOf(laptop) };
  }
  const isPlayable = (tab: HTMLElement) =>
    tab.querySelector<HTMLInputElement>('input[role="combobox"]')?.disabled === false;

  test("opens finished here, with the guesses, the result and Global statistik", async () => {
    const { phone, laptop } = await twoDevices();
    await play(await openTab(phone.storage, phone.recorder.fetch), ["X1", ...PERFECT]);

    const tab = await openTab(laptop.storage, laptop.recorder.fetch);

    expect(isPlayable(tab)).toBe(false);
    expect(read(laptop.storage, "akle:game").guesses).toEqual(["X1", ...PERFECT]);
    expect(await shared(tab)).toContain("🟧✅✅✅✅");
    await click(buttonNamed(tab, "Global statistik"));
    const own = tab.querySelector("#result-panel-global li[aria-current]");
    expect(own?.textContent).toContain("Du");
    expect(laptop.recorder.calls()).not.toContain("POST /api/results");
  });

  test("takes the place of a game half played here", async () => {
    const { phone, laptop } = await twoDevices();
    const tab = await openTab(laptop.storage, laptop.recorder.fetch);
    await play(tab, ["X2", "X3"]);
    await play(await openTab(phone.storage, phone.recorder.fetch), PERFECT);

    await comeBackOnline();

    expect(isPlayable(tab)).toBe(false);
    expect(read(laptop.storage, "akle:game").guesses).toEqual(PERFECT);
    expect(await shared(tab)).toContain("✅✅✅✅");
  });

  test("in a tab still open the day after, leaves the new day's game alone", async () => {
    const { laptop } = await twoDevices();
    const { storage } = laptop;
    await openTab(storage, laptop.recorder.fetch);
    const nextGame = { tripNumber: 57, guesses: ["X2"] };

    // What another tab does the next day: it syncs trip 56, and plays on 57.
    const entry = { ...PERFEKT, guesses: PERFECT, sent: { answer: "duplicate" }, synced: true };
    storage.setItem("akle:history", JSON.stringify({ 56: entry }));
    storage.setItem("akle:game", JSON.stringify(nextGame));
    await tellOtherTabs("akle:game");

    expect(read(storage, "akle:game")).toEqual(nextGame);
  });

  test("leaves a game already finished here on screen", async () => {
    const { phone, laptop } = await twoDevices();
    laptop.recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };
    const tab = await openTab(laptop.storage, laptop.recorder.fetch);
    await play(tab, PERFECT);
    await play(await openTab(phone.storage, phone.recorder.fetch), ["X1", ...PERFECT]);

    laptop.recorder.intercept = undefined;
    await comeBackOnline();

    expect(read(laptop.storage, "akle:history")[56].emojiLine).toBe("🟧✅✅✅✅");
    expect(read(laptop.storage, "akle:game").guesses).toEqual(PERFECT);
  });

  test("keeps the hints it took, so it isn't Perfekt here", async () => {
    const { phone, laptop } = await twoDevices();
    phone.storage.setItem(
      "akle:game",
      JSON.stringify({ tripNumber: 56, guesses: [], hints: { taken: 1, nextKommun: "B" } }),
    );
    await play(await openTab(phone.storage, phone.recorder.fetch), PERFECT);

    await openTab(laptop.storage, laptop.recorder.fetch);
    const reopened = await openTab(laptop.storage, laptop.recorder.fetch);

    expect(isPlayable(reopened)).toBe(false);
    expect(read(laptop.storage, "akle:game").hints).toEqual({ taken: 1 });
    expect(await shared(reopened)).not.toContain("Perfekt");
  });

  test("is shown when it was finished before the player had an account", async () => {
    const { phone, laptop } = await twoDevices();
    const signedIn = phone.storage.getItem("akle:account")!;
    phone.storage.removeItem("akle:account");
    await play(await openTab(phone.storage, phone.recorder.fetch), PERFECT);
    phone.storage.setItem("akle:account", signedIn);
    await openTab(phone.storage, phone.recorder.fetch);

    const tab = await openTab(laptop.storage, laptop.recorder.fetch);

    expect(isPlayable(tab)).toBe(false);
    expect(read(laptop.storage, "akle:game").guesses).toEqual(PERFECT);
  });

  test("without its guesses stays playable here, and what's shared is the game on screen", async () => {
    const server = api();
    const ada = await server.signIn();
    const storage = signedInTo(ada);
    storage.setItem("akle:history", JSON.stringify({ 56: PLUS_TWO }));

    const tab = await openTab(storage, recordingFetch(server, { cookie: ada.cookie }).fetch);
    await play(tab, ["X1", "X2", "X3", ...PERFECT]);

    expect(await shared(tab)).toContain("🟧🟧🟧✅✅✅✅");
    expect(read(storage, "akle:history")[56].emojiLine).toBe("🟥🟥✅✅✅✅");
  });

  test("stays playable here when the guesses give another line than the one that counts", async () => {
    const server = api();
    const ada = await server.signIn();
    const storage = signedInTo(ada);
    storage.setItem("akle:history", JSON.stringify({ 56: { ...PLUS_TWO, guesses: PERFECT } }));

    const tab = await openTab(storage, recordingFetch(server, { cookie: ada.cookie }).fetch);

    expect(isPlayable(tab)).toBe(true);
  });

  test("a better finish here doesn't count, as the first one does", async () => {
    const server = api();
    const ada = await server.signIn();
    const { emojiLine } = PLUS_TWO;
    const item = { format: 1, kind: "daily-backfill", trip: 56, emojiLine, hints: 0 };
    await server.post("/api/results", JSON.stringify({ items: [item] }), ada.gameHeaders);
    const storage = signedInTo(ada);
    storage.setItem("akle:history", JSON.stringify({ 56: PLUS_TWO }));

    const tab = await openTab(storage, recordingFetch(server, { cookie: ada.cookie }).fetch);
    await play(tab, PERFECT);

    expect(await shared(tab)).toContain("✅✅✅✅");
    expect(read(storage, "akle:history")[56]).toEqual(PLUS_TWO);
    await click(buttonNamed(tab, "Global statistik"));
    expect(tab.querySelector("#result-panel-global")?.textContent).toContain(
      "Statistiken räknar ditt första resultat",
    );
    await click(buttonNamed(tab, "Topplista"));
    expect(tab.querySelector("#result-panel-global")?.textContent).toContain(
      "Topplistan räknar ditt första resultat",
    );
  });
});

describe("who the device is, changing under open tabs", () => {
  test("a player ID left beside the account is merged on load, and never sent as", async () => {
    const server = api();
    const ada = await server.signIn();
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const storage = signedInTo(ada);
    storage.setItem("akle:player", JSON.stringify(PLAYER_ID));
    storage.setItem("akle:history", JSON.stringify({ 55: PERFEKT }));

    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);

    // Pools around the shown one load ahead without saying who asks, as ever.
    const sent = recorder.requests.filter(({ method }) => method === "POST");
    expect(sent.map(({ headers }) => headers["akle-account"])).toEqual(sent.map(() => ada.id));
    expect(recorder.requests.some(({ headers }) => "akle-player-id" in headers)).toBe(false);
    expect(storage.getItem("akle:player")).toBeNull();
    const answered = { ...PERFEKT, sent: { answer: "accepted" }, synced: true };
    expect(read(storage, "akle:history")).toEqual({
      55: answered,
      56: { ...answered, guesses: PERFECT },
    });
  });

  test("an open board follows another tab signing in, and out", async () => {
    const server = api();
    const ada = await server.signIn();
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const storage = memoryStorage();
    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);
    await click(buttonNamed(tab, "Global statistik"));
    expect(tab.querySelector(".join-card")).not.toBeNull();
    const otherTab = { storage, ...globalStatsOver(storage, recorder.fetch) };

    await completeSignIn(otherTab, ada);
    await tellOtherTabs("akle:account");
    expect(tab.querySelector(".join-card")).toBeNull();
    expect(tab.querySelector("#result-panel-global li[aria-current]")?.textContent).toContain("Du");

    await signOut(otherTab);
    await tellOtherTabs("akle:account");
    expect(tab.querySelector(".join-card")).not.toBeNull();
  });
});

describe("a board left open in one tab while another changes who the device is", () => {
  const guessed = (tab: HTMLElement) => tab.querySelector(".board, main")?.textContent ?? "";

  test("Håll isär takes the unfinished game off it, and signing out brings it back", async () => {
    const server = api();
    const bo = await server.signIn("Bo");
    const recorder = recordingFetch(server, { cookie: bo.cookie });
    const storage = memoryStorage();
    storage.setItem("akle:last-account", JSON.stringify({ id: "acc-1", username: "Ada" }));
    storage.setItem("akle:history", JSON.stringify({ 55: PERFEKT }));
    const tab = await openTab(storage, recorder.fetch);
    await play(tab, ["X1"]);
    expect(guessed(tab)).toContain("X1");
    const otherTab = { storage, ...globalStatsOver(storage, recorder.fetch) };

    const question = mergeQuestion(storage, bo);
    await completeSignIn(otherTab, bo, { how: "keep-apart", question });
    await tellOtherTabs("akle:account");
    expect(guessed(tab)).not.toContain("X1");
    await play(tab, PERFECT);

    // Bo's own game, sent at once: Perfekt, with nothing of what was guessed before.
    expect(read(storage, "akle:history")[56]).toMatchObject({
      ...PERFEKT,
      sent: { answer: "accepted" },
      synced: true,
    });

    expect(await signOut(otherTab)).toBe("signed-out");
    await tellOtherTabs("akle:account");
    expect(guessed(tab)).toContain("X1");
    expect(read(storage, "akle:history")).toEqual({ 55: PERFEKT });
    expect(read(storage, "akle:game")).toEqual({ tripNumber: 56, guesses: ["X1"] });
  });
});

describe("a session that has ended", () => {
  test.each(["Fördelning", "Topplista"])("%s says so instead of loading", async (view) => {
    const storage = signedInTo({ id: "acc-1", username: "Ada" });
    const tab = await openTab(storage, recordingFetch(api()).fetch);
    await play(tab, PERFECT);

    await click(buttonNamed(tab, "Global statistik"));
    await click(buttonNamed(tab, view));

    const alert = tab.querySelector('#result-panel-global [role="alert"]');
    expect(alert?.textContent).toBe("Du är utloggad. Logga in igen.");
    expect(alert?.querySelector("a")?.getAttribute("href")).toBe("/konto");
    expect(read(storage, "akle:history")).toEqual({ 56: { ...PERFEKT, guesses: PERFECT } });
  });

  test.each(["Fördelning", "Topplista"])("%s loads once another tab signs in", async (view) => {
    const server = api();
    const ada = await server.signIn();
    const storage = signedInTo(ada);
    const recorder = recordingFetch(server);
    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);
    await click(buttonNamed(tab, "Global statistik"));
    await click(buttonNamed(tab, view));
    const alert = () => tab.querySelector('#result-panel-global [role="alert"]');
    expect(alert()).not.toBeNull();

    recorder.cookie = ada.cookie;
    await completeSignIn({ storage, ...globalStatsOver(storage, recorder.fetch) }, ada);
    await tellOtherTabs("akle:account");
    expect(alert()).toBeNull();
    // The other tab's sweep has had its answer by now.
    await tellOtherTabs("akle:history");
    expect(tab.querySelector("#result-panel-global li[aria-current]")?.textContent).toContain("Du");
  });

  test("Topplista loads when its refusal comes after another tab has signed in", async () => {
    const server = api();
    const ada = await server.signIn();
    const storage = signedInTo(ada);
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const tab = await openTab(storage, recorder.fetch);
    await play(tab, PERFECT);
    const refusals: (() => void)[] = [];
    recorder.intercept = ({ method, headers }) =>
      method === "GET" && "akle-account" in headers
        ? new Promise((resolve) =>
            refusals.push(() => resolve(new Response(null, { status: 401 }))),
          )
        : undefined;
    await click(buttonNamed(tab, "Global statistik"));
    await click(buttonNamed(tab, "Topplista"));
    expect(refusals).not.toEqual([]);

    recorder.intercept = undefined;
    await completeSignIn({ storage, ...globalStatsOver(storage, recorder.fetch) }, ada);
    await tellOtherTabs("akle:account");
    for (const refuse of refusals) refuse();
    await settle();

    expect(tab.querySelector('#result-panel-global [role="alert"]')).toBeNull();
    expect(tab.querySelector("#result-panel-global li[aria-current]")?.textContent).toContain("Du");
  });

  test("a player merged into an account elsewhere loses no result either", async () => {
    const server = api();
    const ada = await server.signIn();
    server.sqlite.run("INSERT INTO claimed_players VALUES (?, ?)", [
      "9ef0d8ece16599940c60087dc8443fcfb973a5be652e2d680eef7c77cb7b59cb",
      ada.id,
    ]);
    const storage = memoryStorage();
    storage.setItem("akle:player", JSON.stringify(PLAYER_ID));

    const tab = await openTab(storage, recordingFetch(server).fetch);
    await play(tab, PERFECT);

    expect(read(storage, "akle:history")).toEqual({ 56: PERFEKT });
    expect(storage.getItem("akle:send-wait")).toBeNull();
  });
});

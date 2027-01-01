import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { ResultItem } from "./api/contract";
import { newGame } from "./engine/game";
import type { LinkedTrip } from "./freePlay/linkPayload";
import { freePlayRules } from "./freePlay/modeRules";
import { saveItinerary, updateItinerarySendState } from "./freePlay/itinerarySaves";
import { saveTrip, updateTripSendState } from "./freePlay/tripSaves";
import type { ApiFetch } from "./globalStats/apiClient";
import type { SweepLocks } from "./globalStats/resultSender";
import { joinGlobalStats } from "./globalStats/playerId";
import { answered, type SendState } from "./globalStats/sentMarker";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { api, DEC_20, PLAYER_ID, testEnv, testSource } from "./server/testApi";
import { settle } from "./testSupport/settle";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
  url: "https://akle.example/integritet",
});
// jsdom has no modal dialogs: opening one only marks it open, and closing it fires close.
Object.assign(dom.window.HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  },
  close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new dom.window.Event("close"));
  },
});
Object.assign(dom.window, {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  scrollTo() {},
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
// Imported only now: react-dom checks for a DOM once, when it loads, to pick its event handling.
const { createRoot } = await import("react-dom/client");
// Loaded ahead, as `settle` can't see the app load it when it's first shown.
await import("./ui/PrivacyNotice");
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

const PLAYER_KEY = "akle:player";
const today = new Date(DEC_20);

const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const UNLIMITED: LinkedTrip = { ...THERE, mode: { kind: "unlimited" } };
const ROUTE = ["0102", "0103", "0104"];
const ITINERARY = [THERE, BACK];

type Server = ReturnType<typeof api>;

/**
 * The Worker's real handler in-process, as the app's `fetch`. It notes every call, can hold
 * sends at a gate, and can fail the delete.
 */
function serverFetch(server: Server) {
  const stub = {
    calls: [] as string[],
    sends: [] as ResultItem[][],
    gate: undefined as Promise<void> | undefined,
    deleting: "server" as "server" | 500 | "network-error",
    fetch: (async (path, init) => {
      const method = init?.method ?? "GET";
      stub.calls.push(`${method} ${path}`);
      if (path === "/api/results") {
        stub.sends.push(JSON.parse(String(init?.body)).items);
        await stub.gate;
      }
      if (method === "DELETE" && stub.deleting !== "server") {
        if (stub.deleting === "network-error") throw new TypeError("Failed to fetch");
        return new Response(null, { status: stub.deleting });
      }
      const response = await server.worker.fetch(
        new Request(new URL(path, "https://akle.example"), init),
        testEnv(server.d1),
      );
      stub.calls.push(`answered ${method} ${path}`);
      return response;
    }) as ApiFetch,
  };
  return stub;
}

let mounted: Root[] = [];
afterEach(() => {
  act(() => {
    for (const root of mounted) root.unmount();
  });
  mounted = [];
  document.body.innerHTML = "";
});

type Saved = { name: string; contents: string };

async function mountApp(
  storage: KeyValueStorage,
  fetch: ApiFetch,
  {
    path = "/integritet",
    saved = [] as Saved[],
    locks,
  }: { path?: string; saved?: Saved[]; locks?: SweepLocks } = {},
) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted.push(root);
  await act(async () =>
    root.render(
      <App
        source={testSource()}
        now={() => today}
        storage={storage}
        sessionStorage={memoryStorage()}
        path={path}
        loadMap={() => Promise.resolve(undefined)}
        apiFetch={fetch}
        globalStatsOpen
        saveFile={(name, contents) => saved.push({ name, contents })}
        sweepLocks={locks}
        pacing={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}
      />,
    ),
  );
  await settle();
  return container;
}

const yourData = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[aria-labelledby="privacy-your-data"]')!;

function buttonNamed(within: HTMLElement, name: string): HTMLElement {
  const found = [...within.querySelectorAll<HTMLElement>("button")].find(
    (button) => button.textContent === name,
  );
  if (!found) throw new Error(`no button ${name}`);
  return found;
}

const hasButton = (within: HTMLElement, name: string) =>
  [...within.querySelectorAll("button")].some((button) => button.textContent === name);

async function click(element: HTMLElement) {
  await act(async () => {
    element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, button: 0 }));
  });
  await settle();
}

const leaveDialog = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('dialog[aria-label="Lämna global statistik"]');

async function leave(container: HTMLElement) {
  await click(buttonNamed(yourData(container), "Lämna global statistik"));
  await click(buttonNamed(leaveDialog(container)!, "Radera och lämna"));
}

const joined = (storage = memoryStorage(), id = PLAYER_ID) => {
  storage.setItem(PLAYER_KEY, JSON.stringify(id));
  return storage;
};

const finishedGame = (trip: LinkedTrip, guesses: string[]) => ({
  ...newGame(trip, freePlayRules(trip.mode)),
  guesses,
});

/** An itinerary's games carry when each trip started. */
const startedGame = (trip: LinkedTrip, guesses: string[]) => ({
  ...finishedGame(trip, guesses),
  startedAt: DEC_20 - 60_000,
});

/** A finished free-play trip on the first version, kept as the app keeps it. */
function savedTrip(storage: KeyValueStorage, trip: LinkedTrip, sent?: SendState) {
  saveTrip(storage, {
    versionOrdinal: 0,
    trip,
    game: finishedGame(trip, ROUTE),
    drawn: false,
    finished: true,
  });
  if (sent) updateTripSendState(storage, 0, trip, () => sent);
}

/** A finished itinerary there and back on the first version. */
function savedItinerary(storage: KeyValueStorage, sent?: SendState) {
  const identity = { versionOrdinal: 0, title: "Fram och tillbaka", trips: ITINERARY };
  saveItinerary(storage, {
    ...identity,
    play: {
      begun: true,
      current: 2,
      games: [startedGame(THERE, ROUTE), startedGame(BACK, [...ROUTE].reverse())],
    },
  });
  if (sent) updateItinerarySendState(storage, identity, () => sent);
}

/** Daily trips played and counted before, as the history keeps them. */
function countedDailyTrips(storage: KeyValueStorage, trips: number[]) {
  const entry = { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅✅✅✅" };
  storage.setItem(
    "akle:history",
    JSON.stringify(
      Object.fromEntries(trips.map((trip) => [trip, { ...entry, ...answered("accepted") }])),
    ),
  );
}

const readSends = (storage: KeyValueStorage, key: string) =>
  JSON.parse(storage.getItem(key) ?? "{}").saves.map(({ sent }: SendState) => sent ?? null);

async function exported(server: Server, id = PLAYER_ID) {
  return (await server.get("/api/player", { "Akle-Player-Id": id })).json();
}

describe("Din data and an account", () => {
  const ADA = { id: "acc-1", username: "Ada" };
  const unanswered: ApiFetch = async () => new Response(null, { status: 500 });

  test("signed in, it leads to the account page", async () => {
    const storage = memoryStorage();
    storage.setItem("akle:account", JSON.stringify({ ...ADA, historyRevision: null }));

    const section = yourData(await mountApp(storage, unanswered));

    expect(section.textContent).toContain(
      "Du har kontot Ada. Exportera eller radera det på kontosidan.",
    );
    expect(section.querySelector("a")?.getAttribute("href")).toBe("/konto/installningar");
    expect(section.textContent).not.toContain("inte gått med");
    expect(hasButton(section, "Exportera")).toBe(false);
  });

  test("signed out, it doesn't claim that the server has nothing", async () => {
    const storage = memoryStorage();
    storage.setItem("akle:last-account", JSON.stringify(ADA));

    const section = yourData(await mountApp(storage, unanswered));

    expect(section.textContent).toContain(
      "Du har varit inloggad på kontot Ada. Logga in på kontosidan om du vill exportera eller radera det.",
    );
    expect(section.textContent).not.toContain("inga uppgifter om dig");
  });

  test("joined again after signing out, it tells of both", async () => {
    const storage = joined();
    storage.setItem("akle:last-account", JSON.stringify(ADA));

    const section = yourData(await mountApp(storage, unanswered));

    expect(section.textContent).toContain("Du har varit inloggad på kontot Ada.");
    expect(hasButton(section, "Exportera")).toBe(true);
  });
});

describe("Din data", () => {
  test("says a player who hasn't joined has nothing on the server, with no actions", async () => {
    const container = await mountApp(memoryStorage(), serverFetch(api()).fetch);

    expect(yourData(container).textContent).toContain(
      "Du har inte gått med, så Åkles server har inga uppgifter om dig.",
    );
    expect(hasButton(yourData(container), "Exportera")).toBe(false);
  });

  test("hides the player ID until Visa, then shows it in full with Kopiera and a warning", async () => {
    const container = await mountApp(joined(), serverFetch(api()).fetch);
    expect(yourData(container).textContent).not.toContain(PLAYER_ID);

    await click(buttonNamed(yourData(container), "Visa"));

    const section = yourData(container);
    expect(section.textContent).toContain(PLAYER_ID);
    expect(hasButton(section, "Kopiera")).toBe(true);
    expect(section.textContent).toContain("Den som har ditt ID kan läsa och radera din data");
  });

  test("Dölj hides the player ID again, and focus follows to the button that takes its place", async () => {
    const container = await mountApp(joined(), serverFetch(api()).fetch);
    await click(buttonNamed(yourData(container), "Visa"));
    expect(dom.window.document.activeElement?.textContent).toBe("Dölj");

    await click(buttonNamed(yourData(container), "Dölj"));

    const section = yourData(container);
    expect(section.textContent).not.toContain(PLAYER_ID);
    expect(section.textContent).toContain("Ditt spelar-ID visas inte förrän du ber om det.");
    expect(hasButton(section, "Kopiera")).toBe(false);
    expect(dom.window.document.activeElement?.textContent).toBe("Visa");
  });

  test("Exportera downloads what the server holds for the player as JSON", async () => {
    const server = api();
    const storage = joined();
    savedTrip(storage, THERE);
    const saved: Saved[] = [];
    const container = await mountApp(storage, serverFetch(server).fetch, { saved });

    await click(buttonNamed(yourData(container), "Exportera"));

    expect(saved).toHaveLength(1);
    expect(saved[0]!.name).toBe("akle-din-data.json");
    expect(JSON.parse(saved[0]!.contents)).toEqual(await exported(server));
    expect(JSON.parse(saved[0]!.contents).tripResults).toHaveLength(1);
  });
});

describe("Lämna global statistik", () => {
  test("asks first, explaining what's deleted and offering Exportera först", async () => {
    const saved: Saved[] = [];
    const container = await mountApp(joined(), serverFetch(api()).fetch, { saved });

    await click(buttonNamed(yourData(container), "Lämna global statistik"));

    const dialog = leaveDialog(container)!;
    expect(dialog.textContent).toContain("raderas");
    expect(dialog.textContent).toContain("anonyma siffror");
    await click(buttonNamed(dialog, "Exportera först"));
    expect(saved).toHaveLength(1);
    await click(buttonNamed(leaveDialog(container)!, "Avbryt"));
    expect(leaveDialog(container)).toBeNull();
    expect(storageHasPlayer(container)).toBe(true);
  });

  test("erases the server data and the ID, clearing only free-play and itinerary markers that counted", async () => {
    const server = api();
    const stub = serverFetch(server);
    const storage = joined();
    countedDailyTrips(storage, [54, 55]);
    savedTrip(storage, UNLIMITED, answered("rejected"));
    savedTrip(storage, THERE);
    savedItinerary(storage);
    const container = await mountApp(storage, stub.fetch);
    // The load sweep sent the trip and the itinerary.
    expect(readSends(storage, "akle:free-play-trips")).toEqual([
      { answer: "accepted" },
      { answer: "rejected", version: 1 },
    ]);

    await leave(container);

    expect(storage.getItem(PLAYER_KEY)).toBeNull();
    expect(await exported(server)).toMatchObject({ player: null, tripResults: [] });
    expect(readSends(storage, "akle:free-play-trips")).toEqual([
      null,
      { answer: "rejected", version: 1 },
    ]);
    expect(readSends(storage, "akle:itineraries")).toEqual([null]);
    const history = JSON.parse(storage.getItem("akle:history")!);
    expect([history[54].sent, history[55].sent]).toEqual([
      { answer: "accepted" },
      { answer: "accepted" },
    ]);
    expect(yourData(container).textContent).toContain(
      "Du har inte gått med, så Åkles server har inga uppgifter om dig.",
    );
    expect(leaveDialog(container)).toBeNull();
  });

  test("rejoining makes a new ID and sends only the free-play and itinerary saves again", async () => {
    const server = api();
    const stub = serverFetch(server);
    const storage = joined();
    countedDailyTrips(storage, [54, 55]);
    savedTrip(storage, THERE);
    savedItinerary(storage);
    await leave(await mountApp(storage, stub.fetch));
    stub.sends.length = 0;

    // Gå med, as every Gå med card does it, then the app's next sweep.
    const newId = joinGlobalStats(storage);
    await mountApp(storage, stub.fetch, { path: "/" });

    expect(newId).not.toBe(PLAYER_ID);
    expect(stub.sends.flat().map((item) => item.kind)).toEqual(["trip", "itinerary"]);
    const data = await exported(server, newId);
    expect(
      [data.dailyResults, data.tripResults, data.itineraryResults].map((r) => r.length),
    ).toEqual([0, 1, 1]);
  });

  test("waits for a send in flight before deleting, so no rows come back", async () => {
    const server = api();
    const stub = serverFetch(server);
    let release = () => {};
    stub.gate = new Promise((resolve) => (release = resolve));
    const storage = joined();
    savedTrip(storage, THERE);
    savedItinerary(storage);
    const container = await mountApp(storage, stub.fetch);
    expect(stub.sends).toHaveLength(1);

    await leave(container);
    expect(stub.calls).not.toContain("DELETE /api/player");
    expect(storage.getItem(PLAYER_KEY)).not.toBeNull();

    release();
    await settle();

    const order = stub.calls.filter((call) => !call.startsWith("GET"));
    expect(order).toEqual([
      "POST /api/results",
      "answered POST /api/results",
      "DELETE /api/player",
      "answered DELETE /api/player",
    ]);
    expect(stub.sends).toHaveLength(1);
    expect(storage.getItem(PLAYER_KEY)).toBeNull();
    expect(await exported(server)).toEqual({
      player: null,
      dailyResults: [],
      tripResults: [],
      itineraryResults: [],
    });
  });

  test("another open tab sends nothing once the player has left", async () => {
    const server = api();
    const stub = serverFetch(server);
    const storage = joined();
    await mountApp(storage, stub.fetch, { path: "/" });
    await leave(await mountApp(storage, stub.fetch));
    savedTrip(storage, THERE);

    await act(async () => window.dispatchEvent(new dom.window.Event("online")));
    await settle();

    expect(stub.sends).toEqual([]);
  });

  test("waits for another tab's sweep in flight before deleting", async () => {
    const server = api();
    const stub = serverFetch(server);
    let release = () => {};
    stub.gate = new Promise((resolve) => (release = resolve));
    const storage = joined();
    savedTrip(storage, THERE);
    const locks = fakeLocks();
    await mountApp(storage, stub.fetch, { path: "/", locks });
    const privacyTab = await mountApp(storage, stub.fetch, { locks });
    expect(stub.sends).toHaveLength(1);

    await leave(privacyTab);
    expect(stub.calls).not.toContain("DELETE /api/player");

    release();
    await settle();

    const order = stub.calls.filter((call) => !call.startsWith("GET"));
    expect(order).toEqual([
      "POST /api/results",
      "answered POST /api/results",
      "DELETE /api/player",
      "answered DELETE /api/player",
    ]);
    expect((await exported(server)).tripResults).toEqual([]);
  });

  test("another tab on the notice shows the player gone once they leave", async () => {
    const server = api();
    const stub = serverFetch(server);
    const storage = joined();
    const otherTab = await mountApp(storage, stub.fetch);
    await leave(await mountApp(storage, stub.fetch));
    // The browser tells every other tab of the same origin what changed in its storage.
    await act(async () =>
      window.dispatchEvent(new dom.window.StorageEvent("storage", { key: PLAYER_KEY })),
    );

    expect(yourData(otherTab).textContent).toContain("Du har inte gått med");
  });

  test.each([500, "network-error"] as const)(
    "a failed erasure (%p) keeps the player joined with the same ID and says so",
    async (failure) => {
      const server = api();
      const stub = serverFetch(server);
      const storage = joined();
      savedTrip(storage, THERE);
      const container = await mountApp(storage, stub.fetch);
      stub.deleting = failure;

      await leave(container);

      expect(storage.getItem(PLAYER_KEY)).toBe(JSON.stringify(PLAYER_ID));
      expect(readSends(storage, "akle:free-play-trips")).toEqual([{ answer: "accepted" }]);
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Det gick inte att lämna global statistik",
      );
      expect((await exported(server)).tripResults).toHaveLength(1);
      expect(hasButton(yourData(container), "Lämna global statistik")).toBe(true);
    },
  );
});

/** Whether the section still shows a joined player's actions. */
const storageHasPlayer = (container: HTMLElement) => hasButton(yourData(container), "Visa");

/** `navigator.locks` as the tabs of one browser share it: queued, or `ifAvailable`. */
function fakeLocks(): SweepLocks {
  const queues = new Map<string, Promise<unknown>>();
  return {
    async request(name, options, callback) {
      const held = queues.get(name);
      if (held && options.ifAvailable) return callback(null);
      const run = (held ?? Promise.resolve()).catch(() => {}).then(() => callback({ name }));
      queues.set(name, run);
      try {
        return await run;
      } finally {
        if (queues.get(name) === run) queues.delete(name);
      }
    },
  };
}

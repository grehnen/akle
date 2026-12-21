import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { ResultItem } from "./api/contract";
import { type DailyTripLoad, loadDailyTrip } from "./daily/loadDailyTrip";
import type { ApiFetch } from "./globalStats/apiClient";
import { globalStatsOver } from "./globalStats/globalStats";
import type { SweepLocks } from "./globalStats/resultSender";
import { recordFinishedGame } from "./progress/history";
import { loadSavedGame, saveGame } from "./progress/savedGame";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { api, DEC_20, PLAYER_ID, testSource } from "./server/testApi";
import { DailyTripView } from "./ui/DailyTripView";
import { PacingContext } from "./ui/pacing";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
  url: "https://akle.example/",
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
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

const PLAYER_KEY = "akle:player";
const MINUTE = 60_000;

/** Today in the test world: trip #56 runs A–F, four apart (B, C, D, E). */
const today = new Date(DEC_20);
const daily = (await loadDailyTrip(testSource(), today)) as Extract<
  DailyTripLoad,
  { kind: "trip" }
>;
const tripNumber = daily.trip.number;
const PERFECT = ["B", "C", "D", "E"];

type Server = ReturnType<typeof api>;

/** The Worker's real handler in-process, as the app's `fetch`. */
function serverFetch(server: Server): ApiFetch {
  return (path, init) =>
    server.worker.fetch(new Request(new URL(path, "https://akle.example"), init), {
      DB: server.d1,
    });
}

/** How the stub answers one `POST /api/results`: pass it to the server, reject it, or fail. */
type Sending =
  | "server"
  | "rejected"
  | "network-error"
  | number
  | { status: number; retryAfter: number };

/**
 * A `fetch` whose pool reads reach the server and whose sends answer as `sending` says, which
 * tests change between steps. It counts the items each send carried.
 */
function stubFetch(server: Server, initially: Sending = "server") {
  const stub = {
    sending: initially as Sending,
    pools: "server" as "server" | "network-error",
    sends: [] as ResultItem[][],
    /** Holds every send until it resolves, when set. */
    gate: undefined as Promise<void> | undefined,
    fetch: (async (path, init) => {
      if (path === "/api/results") {
        const items: ResultItem[] = JSON.parse(String(init?.body)).items;
        stub.sends.push(items);
        await stub.gate;
        const sending = stub.sending;
        if (sending === "rejected") {
          return Response.json({ answers: items.map(() => "rejected") });
        }
        if (sending === "network-error") throw new TypeError("Failed to fetch");
        if (typeof sending === "number") return new Response("nej", { status: sending });
        if (sending !== "server") {
          return new Response(null, {
            status: sending.status,
            headers: { "Retry-After": String(sending.retryAfter) },
          });
        }
      } else if (stub.pools === "network-error") {
        throw new TypeError("Failed to fetch");
      }
      return serverFetch(server)(path, init);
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

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

async function render(element: React.ReactNode): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mounted.push(root);
  await act(async () =>
    root.render(
      <PacingContext value={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}>
        {element}
      </PacingContext>,
    ),
  );
  await settle();
  return container;
}

/** Today's trip on its own, as the result view shows it. */
const mountDaily = (storage: KeyValueStorage, fetch: ApiFetch) =>
  render(
    <DailyTripView
      daily={daily}
      storage={storage}
      sessionStorage={memoryStorage()}
      now={today}
      globalStats={globalStatsOver(storage, fetch)}
    />,
  );

/** The whole app, opened (or reopened) at `at`, sharing the device's storage. */
const mountApp = (
  storage: KeyValueStorage,
  fetch: ApiFetch,
  { at = () => today, locks }: { at?: () => Date; locks?: SweepLocks } = {},
) =>
  render(
    <App
      source={testSource()}
      now={at}
      storage={storage}
      sessionStorage={memoryStorage()}
      path="/"
      loadMap={() => Promise.resolve(undefined)}
      apiFetch={fetch}
      globalStatsOpen
      sweepLocks={locks}
      pacing={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}
    />,
  );

async function guess(container: HTMLElement, name: string) {
  const input = container.querySelector<HTMLInputElement>("#guess-input");
  if (!input) throw new Error("No guess input");
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value");
  await act(async () => {
    setValue?.set?.call(input, name);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await act(async () =>
    container.querySelector<HTMLElement>('.guess-input button[type="submit"]')?.click(),
  );
}

async function play(container: HTMLElement, names: string[]) {
  for (const name of names) await guess(container, name);
  await settle();
}

function buttonNamed(container: HTMLElement, name: string): HTMLElement {
  const button = [...container.querySelectorAll<HTMLElement>("button")].find(
    (candidate) => candidate.textContent?.trim() === name,
  );
  if (!button) throw new Error(`No button named ${name}`);
  return button;
}

async function click(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}

async function openGlobalTab(container: HTMLElement): Promise<HTMLElement> {
  await click(buttonNamed(container, "Global statistik"));
  return globalPanel(container);
}

function globalPanel(container: HTMLElement): HTMLElement {
  const panel = container.querySelector<HTMLElement>("#result-panel-global");
  if (!panel) throw new Error("No Global statistik panel");
  return panel;
}

/** What a screen reader hears for the pool's column marked as the player's own. */
const markedRow = (panel: HTMLElement) =>
  panel.querySelector(
    '[aria-label^="Alla spelares fördelning"] li[aria-current="true"] .visually-hidden',
  )?.textContent;

const poolShown = (panel: HTMLElement) =>
  panel.querySelector('[aria-label^="Alla spelares fördelning"]') !== null;

const joined = (storage = memoryStorage()) => {
  storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
  return storage;
};

/** Today's trip, finished on the device while the page was closed or offline: never sent. */
function finishedUnsent(storage: KeyValueStorage, guesses = PERFECT) {
  saveGame(storage, { trip: daily.trip, guesses });
  recordFinishedGame(storage, daily.graph, loadSavedGame(storage, daily.graph, daily.trip));
}

/** Closes every open page, then opens the app again `afterMs` after the first opening. */
async function reopenAt(storage: KeyValueStorage, fetch: ApiFetch, afterMs: number) {
  act(() => {
    for (const root of mounted) root.unmount();
  });
  mounted = [];
  document.body.innerHTML = "";
  return mountApp(storage, fetch, { at: () => new Date(DEC_20 + afterMs) });
}

async function poolPlayers(server: Server, trip = tripNumber): Promise<number> {
  return (await (await server.get(`/api/daily/${trip}`)).json()).players;
}

describe("the Global statistik tab's states", () => {
  test("own result unsent: the pool without Du, and a note that it's sent once online", async () => {
    const server = api();
    const stub = stubFetch(server, "network-error");
    const container = await mountDaily(joined(), stub.fetch);
    await play(container, PERFECT);

    const panel = await openGlobalTab(container);

    expect(poolShown(panel)).toBe(true);
    expect(markedRow(panel)).toBeUndefined();
    expect(panel.textContent).not.toMatch(/topp \d/);
    expect(panel.textContent).toContain("Ditt resultat skickas när du är uppkopplad igen");
  });
});

describe("the ‹ Resa #n › stepper", () => {
  test("a past trip shows its own result's state, not today's", async () => {
    const server = api();
    const storage = joined();
    storage.setItem(
      "akle:history",
      JSON.stringify({
        [tripNumber - 1]: {
          won: true,
          extra: 0,
          perfect: true,
          hintsUsed: 0,
          emojiLine: "✅✅✅✅",
          sent: { answer: "rejected", version: 1 },
        },
        [tripNumber - 2]: {
          won: true,
          extra: 0,
          perfect: true,
          hintsUsed: 0,
          emojiLine: "✅✅✅✅",
        },
      }),
    );
    const container = await mountDaily(storage, stubFetch(server).fetch);
    await play(container, PERFECT);
    await openGlobalTab(container);
    expect(markedRow(globalPanel(container))).toBe("Perfekt: 1 spelare, 100 %, Du");

    await click(stepButtonNamed(container, "Föregående resa"));
    expect(markedRow(globalPanel(container))).toBeUndefined();
    expect(globalPanel(container).textContent).toContain("Ditt resultat kunde inte räknas");

    // Unsent until today's send was answered, and backfilled right after it.
    await click(stepButtonNamed(container, "Föregående resa"));
    expect(markedRow(globalPanel(container))).toBe("Perfekt: 1 spelare, 100 %, Du");
  });
});

const stepButtonNamed = (container: HTMLElement, label: string) =>
  container.querySelector<HTMLElement>(`[aria-label="${label}"]`) as HTMLElement;

describe("sweeps", () => {
  test("a result finished before the page opened goes out on load", async () => {
    const server = api();
    const storage = joined();
    finishedUnsent(storage);

    await mountApp(storage, stubFetch(server).fetch);

    expect(await poolPlayers(server)).toBe(1);
  });

  test("an open tab reloads by itself once a sweep gets its result answered", async () => {
    const server = api();
    const stub = stubFetch(server, "network-error");
    const storage = joined();
    const container = await mountApp(storage, stub.fetch);
    await play(container, PERFECT);
    const panel = await openGlobalTab(container);
    expect(panel.textContent).toContain("Ditt resultat skickas när du är uppkopplad igen");

    stub.sending = "server";
    await act(async () => window.dispatchEvent(new dom.window.Event("online")));
    await settle();

    expect(markedRow(globalPanel(container))).toBe("Perfekt: 1 spelare, 100 %, Du");
    expect(globalPanel(container).textContent).not.toContain("Ditt resultat skickas");
  });
});

describe("backoff", () => {
  test("after a failed sweep the next waits 1 minute, then 2, doubling", async () => {
    const server = api();
    const stub = stubFetch(server, 503);
    const storage = joined();
    finishedUnsent(storage);

    await reopenAt(storage, stub.fetch, 0);
    expect(stub.sends.length).toBe(1);
    await reopenAt(storage, stub.fetch, 0.5 * MINUTE);
    expect(stub.sends.length).toBe(1);
    await reopenAt(storage, stub.fetch, 1.1 * MINUTE);
    expect(stub.sends.length).toBe(2);
    await reopenAt(storage, stub.fetch, 2.6 * MINUTE);
    expect(stub.sends.length).toBe(2);
    await reopenAt(storage, stub.fetch, 3.2 * MINUTE);
    expect(stub.sends.length).toBe(3);
  });

  test("a success resets the wait", async () => {
    const server = api();
    const stub = stubFetch(server, 503);
    const storage = joined();
    finishedUnsent(storage);
    await reopenAt(storage, stub.fetch, 0);
    await reopenAt(storage, stub.fetch, 1.1 * MINUTE);
    stub.sending = "server";
    await reopenAt(storage, stub.fetch, 3.2 * MINUTE);
    expect(await poolPlayers(server)).toBe(1);

    // A later failure, tomorrow's live finish, waits 1 minute again, not 4.
    const tomorrow = 24 * 60 * MINUTE;
    stub.sending = 503;
    await play(await reopenAt(storage, stub.fetch, tomorrow), PERFECT);
    expect(stub.sends.length).toBe(4);
    await reopenAt(storage, stub.fetch, tomorrow + 1.1 * MINUTE);
    expect(stub.sends.length).toBe(5);
  });

  test("Retry-After sets the wait instead", async () => {
    const server = api();
    const stub = stubFetch(server, { status: 429, retryAfter: 600 });
    const storage = joined();
    finishedUnsent(storage);

    await reopenAt(storage, stub.fetch, 0);
    await reopenAt(storage, stub.fetch, 2 * MINUTE);
    expect(stub.sends.length).toBe(1);
    stub.sending = "server";
    await reopenAt(storage, stub.fetch, 10.1 * MINUTE);
    expect(stub.sends.length).toBe(2);
    expect(await poolPlayers(server)).toBe(1);
  });

  test("coming back online skips the wait after a network error only", async () => {
    const server = api();
    const stub = stubFetch(server, 503);
    const storage = joined();
    finishedUnsent(storage);
    await reopenAt(storage, stub.fetch, 0);

    await act(async () => window.dispatchEvent(new dom.window.Event("online")));
    await settle();
    expect(stub.sends.length).toBe(1);

    stub.sending = "network-error";
    await reopenAt(storage, stub.fetch, 1.1 * MINUTE);
    stub.sending = "server";
    await act(async () => window.dispatchEvent(new dom.window.Event("online")));
    await settle();
    expect(stub.sends.length).toBe(3);
    expect(await poolPlayers(server)).toBe(1);
  });

  test("a result that fails 5 sweeps is given up: it can't count, and isn't sent again", async () => {
    const server = api();
    const stub = stubFetch(server, 503);
    const storage = joined();
    finishedUnsent(storage);

    let container = await reopenAt(storage, stub.fetch, 0);
    for (const minutes of [1.1, 3.2, 7.3, 15.4]) {
      container = await reopenAt(storage, stub.fetch, minutes * MINUTE);
    }
    expect(stub.sends.length).toBe(5);
    stub.sending = "server";
    container = await reopenAt(storage, stub.fetch, 60 * MINUTE);
    expect(stub.sends.length).toBe(5);

    const panel = await openGlobalTab(container);
    expect(poolShown(panel)).toBe(true);
    expect(markedRow(panel)).toBeUndefined();
    expect(panel.textContent).toContain("Ditt resultat kunde inte räknas");
  });
});

describe("live finish and Försök igen", () => {
  test("a live finish goes out at once, whatever the wait", async () => {
    const server = api();
    const stub = stubFetch(server, 503);
    const storage = joined();
    const container = await mountApp(storage, stub.fetch);
    await play(container, ["X1"]);
    // Nothing unsent yet: the load sweep sent nothing and set no wait.
    expect(stub.sends.length).toBe(0);
    await play(container, PERFECT);
    expect(stub.sends.length).toBe(1);
  });

  test("Försök igen sends the unsent result at once and loads the pool", async () => {
    const server = api();
    const stub = stubFetch(server, "network-error");
    stub.pools = "network-error";
    const container = await mountApp(joined(), stub.fetch);
    await play(container, PERFECT);
    const panel = await openGlobalTab(container);
    expect(panel.textContent).toContain("Global statistik kan inte visas just nu");
    expect(stub.sends.length).toBe(1);

    stub.sending = "server";
    stub.pools = "server";
    await click(buttonNamed(panel, "Försök igen"));

    expect(stub.sends.length).toBe(2);
    expect(markedRow(globalPanel(container))).toBe("Perfekt: 1 spelare, 100 %, Du");
  });

  test("Försök igen waits out an unexpired Retry-After", async () => {
    const server = api();
    const stub = stubFetch(server, { status: 429, retryAfter: 600 });
    stub.pools = "network-error";
    const container = await mountApp(joined(), stub.fetch);
    await play(container, PERFECT);
    const panel = await openGlobalTab(container);

    stub.pools = "server";
    await click(buttonNamed(panel, "Försök igen"));

    expect(stub.sends.length).toBe(1);
    expect(globalPanel(container).textContent).toContain(
      "Ditt resultat skickas när du är uppkopplad igen",
    );
  });

  test("a failed Försök igen counts as an attempt and lengthens the wait", async () => {
    const server = api();
    const stub = stubFetch(server, 503);
    stub.pools = "network-error";
    const storage = joined();
    const container = await mountApp(storage, stub.fetch, { at: () => new Date(DEC_20) });
    await play(container, PERFECT);
    await openGlobalTab(container);
    for (let retry = 0; retry < 4; retry++) {
      await click(buttonNamed(globalPanel(container), "Försök igen"));
    }
    expect(stub.sends.length).toBe(5);

    stub.pools = "server";
    await click(buttonNamed(globalPanel(container), "Försök igen"));
    expect(stub.sends.length).toBe(5);
    expect(globalPanel(container).textContent).toContain("Ditt resultat kunde inte räknas");
  });
});

describe("answers", () => {
  test("a rejected result can't count: the pool without Du, and it isn't sent again", async () => {
    const server = api();
    const stub = stubFetch(server, "rejected");
    const storage = joined();
    const container = await mountApp(storage, stub.fetch);
    await play(container, PERFECT);
    const panel = await openGlobalTab(container);

    expect(poolShown(panel)).toBe(true);
    expect(markedRow(panel)).toBeUndefined();
    expect(panel.textContent).toContain("Ditt resultat kunde inte räknas");
    await reopenAt(storage, stub.fetch, 0);
    expect(stub.sends.length).toBe(1);
  });

  test("a rejected result still plays and shows normally on the device", async () => {
    const server = api();
    const stub = stubFetch(server, "rejected");
    const container = await mountApp(joined(), stub.fetch);
    await play(container, PERFECT);

    await click(buttonNamed(container, "Min statistik"));
    expect(container.querySelector("#result-panel-stats")?.textContent).toContain("Perfekt");
  });
});

describe("two open tabs", () => {
  test("only one sweeps, and the result is sent once", async () => {
    const server = api();
    const stub = stubFetch(server);
    let open: () => void = () => {};
    stub.gate = new Promise((resolve) => {
      open = resolve;
    });
    const storage = joined();
    finishedUnsent(storage);
    const locks = fakeLocks();

    await mountApp(storage, stub.fetch, { locks });
    await mountApp(storage, stub.fetch, { locks });
    open();
    await settle();

    expect(stub.sends.length).toBe(1);
    expect(await poolPlayers(server)).toBe(1);
  });

  test("a tab reloads by itself once another tab's sweep gets its result answered", async () => {
    const server = api();
    const stub = stubFetch(server, "network-error");
    const storage = joined();
    const locks = fakeLocks();
    const first = await mountApp(storage, stub.fetch, { locks });
    await play(first, PERFECT);
    await openGlobalTab(first);
    expect(globalPanel(first).textContent).toContain("Ditt resultat skickas");

    stub.sending = "server";
    await mountApp(storage, stub.fetch, { locks, at: () => new Date(DEC_20 + 2 * MINUTE) });
    expect(await poolPlayers(server)).toBe(1);
    // The browser tells every other tab of the same origin what changed in its storage.
    await act(async () =>
      window.dispatchEvent(new dom.window.StorageEvent("storage", { key: "akle:history" })),
    );
    await settle();

    expect(markedRow(globalPanel(first))).toBe("Perfekt: 1 spelare, 100 %, Du");
  });
});

describe("backfill", () => {
  test("joining sends the daily history too: past pools count the player, today's shows Du", async () => {
    const server = api();
    const stub = stubFetch(server);
    const storage = memoryStorage();
    playedEarlier(storage, {
      [tripNumber - 1]: ["✅🟥✅✅✅", 0],
      [tripNumber - 3]: ["🟥🟥🟥🟥🟥🟥🟥🟥🟥", 1],
      [tripNumber - 10]: ["✅✅✅✅", 0],
    });
    const container = await mountApp(storage, stub.fetch);
    await play(container, PERFECT);
    const panel = await openGlobalTab(container);
    expect(panel.textContent).toContain(
      "Dina resultat, även dina 3 tidigare, skickas pseudonymiserade",
    );

    await click(buttonNamed(panel, "Gå med"));

    expect(markedRow(globalPanel(container))).toBe("Perfekt: 1 spelare, 100 %, Du");
    expect(await poolPlayers(server, tripNumber - 1)).toBe(1);
    expect(await poolPlayers(server, tripNumber - 3)).toBe(1);
    expect(await poolPlayers(server, tripNumber - 10)).toBe(1);
    await click(stepButtonNamed(container, "Föregående resa"));
    expect(markedRow(globalPanel(container))).toBe("+1: 1 spelare, 100 %, Du");
  });

  test("today's trip still in the game slot goes as a full game, older entries in the short form, newest first", async () => {
    const server = api();
    const stub = stubFetch(server);
    const storage = joined();
    playedEarlier(storage, {
      [tripNumber - 2]: ["✅✅✅✅", 2],
      [tripNumber - 1]: ["✅✅✅✅", 0],
    });
    finishedUnsent(storage);

    await mountApp(storage, stub.fetch);

    expect(stub.sends).toEqual([
      [
        { format: 1, kind: "daily", trip: tripNumber, guesses: PERFECT, hints: 0 },
        {
          format: 1,
          kind: "daily-backfill",
          trip: tripNumber - 1,
          emojiLine: "✅✅✅✅",
          hints: 0,
        },
        {
          format: 1,
          kind: "daily-backfill",
          trip: tripNumber - 2,
          emojiLine: "✅✅✅✅",
          hints: 2,
        },
      ],
    ]);
  });

  test("sweeping again sends nothing twice", async () => {
    const server = api();
    const stub = stubFetch(server);
    const storage = joined();
    playedEarlier(storage, {
      [tripNumber - 2]: ["✅✅✅✅", 0],
      [tripNumber - 1]: ["✅✅✅✅", 0],
    });
    finishedUnsent(storage);

    await mountApp(storage, stub.fetch);
    await reopenAt(storage, stub.fetch, 0);
    await act(async () => window.dispatchEvent(new dom.window.Event("online")));
    await settle();

    const sentTrips = stub.sends.flat().map((item) => ("trip" in item ? item.trip : -1));
    expect(sentTrips.sort()).toEqual([tripNumber - 2, tripNumber - 1, tripNumber]);
  });

  test("the Gå med card counts the earlier results not yet sent", async () => {
    const server = api();
    const storage = memoryStorage();
    playedEarlier(storage, {
      [tripNumber - 4]: ["✅✅✅✅", 0],
      [tripNumber - 3]: ["✅✅✅✅", 0],
      [tripNumber - 2]: ["✅✅✅✅", 0],
      [tripNumber - 1]: ["✅✅✅✅", 0],
    });
    const history = JSON.parse(storage.getItem("akle:history") ?? "{}");
    history[tripNumber - 4].sent = { answer: "accepted" };
    history[tripNumber - 3].sent = { answer: "rejected", version: 1 };
    storage.setItem("akle:history", JSON.stringify(history));
    const container = await mountApp(storage, stubFetch(server).fetch);
    await play(container, PERFECT);

    const panel = await openGlobalTab(container);

    expect(panel.textContent).toContain(
      "Dina resultat, även dina 2 tidigare, skickas pseudonymiserade",
    );
  });
});

/** Daily trips finished on the device before today, by trip number: emoji line and hints. */
function playedEarlier(storage: KeyValueStorage, entries: Record<number, [string, number]>) {
  const history = Object.fromEntries(
    Object.entries(entries).map(([trip, [emojiLine, hintsUsed]]) => {
      const won = !emojiLine.startsWith("🟥🟥🟥🟥🟥🟥");
      const extra = won ? [...emojiLine].length - 4 : null;
      return [trip, { won, extra, perfect: extra === 0 && hintsUsed === 0, hintsUsed, emojiLine }];
    }),
  );
  storage.setItem("akle:history", JSON.stringify(history));
}

/** `navigator.locks` as two tabs of one browser share it: `ifAvailable` only. */
function fakeLocks(): SweepLocks {
  const held = new Set<string>();
  return {
    async request(name, _options, callback) {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

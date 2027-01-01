import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import { type DailyPool, type DailyTripItem, PLAYER_ID_HEADER } from "./api/contract";
import { type DailyTripLoad, loadDailyTrip } from "./daily/loadDailyTrip";
import type { ApiFetch } from "./globalStats/apiClient";
import { globalStatsOver } from "./globalStats/globalStats";
import { saveGame } from "./progress/savedGame";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { api, DEC_20, testEnv, testSource } from "./server/testApi";
import { DailyTripView } from "./ui/DailyTripView";
import { DailyPoolView } from "./ui/GlobalStatsPanel";
import { PacingContext } from "./ui/pacing";
import { settle } from "./testSupport/settle";
import { loadMapLibre } from "./map/mapLibreLoader";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
  url: "https://akle.example/",
});
Object.assign(dom.window, {
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  scrollTo() {},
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
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
// Imported only now: react-dom checks for a DOM once, when it loads, to pick its event handling.
const { createRoot } = await import("react-dom/client");
// Loaded ahead, as `settle` can't see the first map load it.
await loadMapLibre().catch(() => undefined);
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

const PLAYER_KEY = "akle:player";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Today in the test world: trip #56 runs A–F, four apart (B, C, D, E). */
const today = new Date(DEC_20);
const daily = (await loadDailyTrip(testSource(), today)) as Extract<
  DailyTripLoad,
  { kind: "trip" }
>;
const tripNumber = daily.trip.number;

/** The Worker's real handler in-process, as the app's `fetch`. */
function serverFetch(server: ReturnType<typeof api>): ApiFetch {
  return (path, init) =>
    server.worker.fetch(
      new Request(new URL(path, "https://akle.example"), init),
      testEnv(server.d1),
    );
}

/** Another player's result for a trip: guesses along the path, with wasted ones first. */
function otherPlayer(
  index: number,
  wasted = 0,
  hints = 0,
  trip = tripNumber,
): [DailyTripItem[], string] {
  const guesses = [...Array.from({ length: wasted }, (_, i) => `X${i + 1}`), "B", "C", "D", "E"];
  const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  return [[{ format: 1, kind: "daily", trip, guesses, hints }], id];
}

async function seedPool(
  server: ReturnType<typeof api>,
  players: Array<[number, number?]>,
  trip = tripNumber,
) {
  for (const [index, [wasted, hints]] of players.entries()) {
    const response = await server.submit(...otherPlayer(index + 1, wasted, hints, trip));
    expect(response.status).toBe(200);
  }
}

let mounted: Root | undefined;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = undefined;
  document.body.innerHTML = "";
});

async function mount({
  storage = memoryStorage(),
  fetch,
  globalStatsOpen = true,
}: {
  storage?: KeyValueStorage;
  fetch: ApiFetch;
  globalStatsOpen?: boolean;
}): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  mounted = createRoot(container);
  await act(async () =>
    mounted?.render(
      <PacingContext value={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}>
        <DailyTripView
          daily={daily}
          storage={storage}
          sessionStorage={memoryStorage()}
          now={today}
          globalStats={globalStatsOpen ? globalStatsOver(storage, fetch) : undefined}
        />
      </PacingContext>,
    ),
  );
  return container;
}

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

async function play(container: HTMLElement, ...names: string[]) {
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

const globalPanel = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("#result-panel-global");

const figures = (panel: HTMLElement) =>
  Object.fromEntries(
    [...panel.querySelectorAll(".pool-figures > div")].map((figure) => [
      figure.querySelector("dt")?.textContent,
      figure.querySelector("dd")?.textContent,
    ]),
  );

/** What a screen reader hears for the column marked as the player's own. */
const markedColumn = (panel: HTMLElement) =>
  panel.querySelector(
    '[aria-label^="Alla spelares fördelning"] li[aria-current="true"] .visually-hidden',
  )?.textContent;

/** What a screen reader hears for each of the chart's columns. */
const spokenColumns = (panel: HTMLElement) =>
  [...panel.querySelectorAll('[aria-label^="Alla spelares fördelning"] li .visually-hidden')].map(
    (column) => column.textContent,
  );

/** Records every write to a storage, to tell that nothing was written. */
function recordingStorage(): { storage: KeyValueStorage; writes: string[] } {
  const inner = memoryStorage();
  const writes: string[] = [];
  return {
    writes,
    storage: {
      getItem: (key) => inner.getItem(key),
      setItem: (key, value) => {
        writes.push(key);
        inner.setItem(key, value);
      },
      removeItem: (key) => {
        writes.push(key);
        inner.removeItem(key);
      },
    },
  };
}

describe("Global statistik", () => {
  test("finish → Gå med → the tab shows Spelare, Vinst %, the chart with Du and topp X %", async () => {
    const server = api();
    // Two Perfekt, six on +1 and a loss: with the player's Perfekt, 3 of 10 are as good.
    await seedPool(server, [[0], [0], [1], [1], [1], [1], [1], [1]]);
    await server.submit(
      [
        {
          format: 1,
          kind: "daily",
          trip: tripNumber,
          guesses: Array.from({ length: 9 }, (_, i) => `X${i + 1}`),
          hints: 0,
        },
      ],
      "00000000-0000-4000-8000-000000000099",
    );
    const storage = memoryStorage();
    const container = await mount({ storage, fetch: serverFetch(server) });
    await play(container, "B", "C", "D", "E");
    const tabs = [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    expect(tabs).toEqual(["Global statistik", "Min rutt", "Kortaste rutt", "Min statistik"]);

    await click(buttonNamed(container, "Global statistik"));
    expect(storage.getItem(PLAYER_KEY)).toBeNull();
    await click(buttonNamed(container, "Gå med"));

    expect(JSON.parse(storage.getItem(PLAYER_KEY) ?? "null")).toMatch(UUID);
    const panel = globalPanel(container) as HTMLElement;
    expect(figures(panel)).toEqual({ Spelare: "10", "Vinst %": "90" });
    expect(markedColumn(panel)).toBe("Perfekt: 3 spelare, 30 %, Du, topp 30 %");
  });

  test("a joined player's live finish is sent at once, without opening the tab", async () => {
    const server = api();
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify("3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c"));
    const container = await mount({ storage, fetch: serverFetch(server) });
    await play(container, "B", "C", "D", "E");

    const pool = await (await server.get(`/api/daily/${tripNumber}`)).json();
    expect(pool.players).toBe(1);
  });

  test("Inte nu writes nothing and keeps offering Gå med; no ID exists before it", async () => {
    const server = api();
    const { storage, writes } = recordingStorage();
    const container = await mount({ storage, fetch: serverFetch(server) });
    await play(container, "B", "C", "D", "E");
    await click(buttonNamed(container, "Global statistik"));
    const writesBefore = writes.length;

    await click(buttonNamed(container, "Inte nu"));

    expect(writes.slice(writesBefore)).toEqual([]);
    expect(storage.getItem(PLAYER_KEY)).toBeNull();
    expect(buttonNamed(container, "Gå med")).toBeDefined();
    const pool = await (await server.get(`/api/daily/${tripNumber}`)).json();
    expect(pool.players).toBe(0);
  });

  test("after Inte nu, Gå med reopens the card instead of joining unseen", async () => {
    const server = api();
    const storage = memoryStorage();
    const container = await mount({ storage, fetch: serverFetch(server) });
    await play(container, "B", "C", "D", "E");
    await click(buttonNamed(container, "Global statistik"));
    await click(buttonNamed(container, "Inte nu"));

    await click(buttonNamed(container, "Gå med"));

    expect(storage.getItem(PLAYER_KEY)).toBeNull();
    const panel = globalPanel(container) as HTMLElement;
    expect(panel.textContent).toContain("Dina resultat skickas pseudonymiserade till Åkles server");
    expect(panel.querySelector('a[href="/integritet"]')).not.toBeNull();
  });

  test("the Gå med card says what's sent and links the privacy notice", async () => {
    const container = await mount({ fetch: serverFetch(api()) });
    await play(container, "B", "C", "D", "E");
    await click(buttonNamed(container, "Global statistik"));

    const panel = globalPanel(container) as HTMLElement;
    expect(panel.textContent).toContain("Dina resultat skickas pseudonymiserade till Åkles server");
    expect(panel.querySelector('a[href="/integritet"]')).not.toBeNull();
  });

  test("joining offline still creates the ID, and the pool can't be shown", async () => {
    const storage = memoryStorage();
    const offline: ApiFetch = () => Promise.reject(new TypeError("Failed to fetch"));
    const container = await mount({ storage, fetch: offline });
    await play(container, "B", "C", "D", "E");
    await click(buttonNamed(container, "Global statistik"));
    await click(buttonNamed(container, "Gå med"));

    expect(JSON.parse(storage.getItem(PLAYER_KEY) ?? "null")).toMatch(UUID);
    expect(globalPanel(container)?.textContent).toContain(
      "Global statistik kan inte visas just nu",
    );
  });

  test("under 10 players: the pool with Du but no topp X %, and no note about it", async () => {
    const server = api();
    await seedPool(server, [[0], [1]]);
    const container = await mount({ fetch: serverFetch(server) });
    await play(container, "X1", "B", "C", "D", "E");
    await click(buttonNamed(container, "Global statistik"));
    await click(buttonNamed(container, "Gå med"));

    const panel = globalPanel(container) as HTMLElement;
    expect(figures(panel)).toEqual({ Spelare: "3", "Vinst %": "100" });
    expect(markedColumn(panel)).toBe("+1: 2 spelare, 67 %, Du");
    expect(panel.textContent).not.toContain("topp");
  });

  test("a loss has no topp X %", async () => {
    const server = api();
    await seedPool(server, [[0], [0], [0], [0], [0], [0], [0], [0], [0]]);
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify("3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c"));
    const container = await mount({ storage, fetch: serverFetch(server) });
    // Nine wasted guesses use up the guess limit of a trip four apart.
    await play(container, ...Array.from({ length: 9 }, (_, i) => `X${i + 1}`));
    await click(buttonNamed(container, "Global statistik"));

    const panel = globalPanel(container) as HTMLElement;
    expect(figures(panel)).toEqual({ Spelare: "10", "Vinst %": "90" });
    expect(markedColumn(panel)).toBe("3+ ifrån: 1 spelare, 10 %, Du");
    expect(panel.textContent).not.toContain("topp");
  });

  test("with the launch switch off there's no Global statistik tab", async () => {
    const container = await mount({ fetch: serverFetch(api()), globalStatsOpen: false });
    await play(container, "B", "C", "D", "E");

    const tabs = [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    expect(tabs).toEqual(["Min rutt", "Kortaste rutt", "Min statistik"]);
    expect(container.textContent).not.toContain("Gå med");
  });
});

describe("the ‹ Resa #n › stepper", () => {
  const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
  const yesterday = tripNumber - 1;

  /** A joined player who has finished today's trip, with the Global statistik tab open. */
  async function openTab(
    server: ReturnType<typeof api>,
    storage = memoryStorage(),
    wrapFetch: (fetch: ApiFetch) => ApiFetch = (fetch) => fetch,
  ) {
    saveGame(storage, { trip: daily.trip, guesses: ["B", "C", "D", "E"] });
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mount({ storage, fetch: wrapFetch(serverFetch(server)) });
    await click(buttonNamed(container, "Global statistik"));
    return container;
  }

  const stepButton = (container: HTMLElement, name: string) =>
    container.querySelector<HTMLElement>(`button[aria-label="${name}"]`) as HTMLElement;
  const shownTrip = (container: HTMLElement) =>
    container.querySelector(".trip-stepper-label")?.textContent;

  test("starts on today's trip", async () => {
    const container = await openTab(api());

    expect(shownTrip(container)).toBe(`Resa #${tripNumber} (i dag)`);
  });

  test("stepping back to a played trip marks Du with topp X %", async () => {
    const server = api();
    // Yesterday: nine others on Perfekt, +1 ×6 and +2 ×2; the player's own +1 makes ten.
    await seedPool(server, [[0], [1], [1], [1], [1], [1], [1], [2], [2]], yesterday);
    await server.submit(otherPlayer(0, 1, 0, yesterday)[0], PLAYER_ID);
    const storage = memoryStorage();
    storage.setItem(
      "akle:history",
      JSON.stringify({
        [yesterday]: {
          won: true,
          extra: 1,
          perfect: false,
          hintsUsed: 0,
          emojiLine: "🟥✅✅✅✅",
          sent: { answer: "accepted" },
        },
      }),
    );
    const container = await openTab(server, storage);

    await click(stepButton(container, "Föregående resa"));

    expect(shownTrip(container)).toBe(`Resa #${yesterday}`);
    const panel = globalPanel(container) as HTMLElement;
    expect(figures(panel)).toEqual({ Spelare: "10", "Vinst %": "100" });
    expect(markedColumn(panel)).toBe("+1: 7 spelare, 70 %, Du, topp 80 %");
    expect(panel.textContent).not.toContain("Du spelade inte");
  });

  test("stepping back to an unplayed trip shows its pool with a note and no Du", async () => {
    const server = api();
    await seedPool(server, [[0], [1], [1]], yesterday);
    const container = await openTab(server);

    await click(stepButton(container, "Föregående resa"));

    const panel = globalPanel(container) as HTMLElement;
    expect(figures(panel)).toEqual({ Spelare: "3", "Vinst %": "100" });
    expect(markedColumn(panel)).toBeUndefined();
    expect(panel.textContent).toContain("Du spelade inte den här resan");
    expect(panel.textContent).not.toContain("topp X % visas");
  });

  /** The board's rows as read: rank, whether it's the player's, and the outcome. */
  const boardRows = (panel: HTMLElement) =>
    [...panel.querySelectorAll<HTMLElement>(".leaderboard-row")].map((row) => [
      row.querySelector(".leaderboard-rank")?.textContent,
      row.getAttribute("aria-current") === "true",
      row.querySelector(".leaderboard-outcome")?.textContent,
    ]);

  test("opens on Fördelning, and Topplista stays chosen while stepping", async () => {
    const server = api();
    await seedPool(server, [[1], [0]]);
    server.passTime(1000);
    await server.submit(otherPlayer(0)[0], PLAYER_ID);
    await seedPool(server, [[2]], yesterday);
    const storage = memoryStorage();
    storage.setItem(
      "akle:history",
      JSON.stringify({
        [tripNumber]: {
          won: true,
          extra: 0,
          perfect: true,
          hintsUsed: 0,
          emojiLine: "✅✅✅✅",
          sent: { answer: "accepted" },
        },
      }),
    );
    const container = await openTab(server, storage);
    const panel = globalPanel(container) as HTMLElement;
    expect(buttonNamed(panel, "Fördelning").getAttribute("aria-pressed")).toBe("true");
    expect(panel.querySelector(".pool-chart")).not.toBeNull();

    await click(buttonNamed(panel, "Topplista"));
    expect(boardRows(panel)).toEqual([
      ["1", false, "Perfekt"],
      ["2", true, "Perfekt"],
      ["3", false, "+1"],
    ]);

    await click(stepButton(container, "Föregående resa"));
    expect(boardRows(panel)).toEqual([["1", false, "+2"]]);
    expect(panel.textContent).toContain("Du spelade inte den här resan");
  });

  test("a result from before leaving and rejoining says it counts only in Fördelning", async () => {
    const server = api();
    await server.submit(otherPlayer(0, 0, 0, yesterday)[0], PLAYER_ID);
    // Leaving deletes the row but keeps the count and the device's sent marker.
    await server.send("DELETE", "/api/player", { headers: { [PLAYER_ID_HEADER]: PLAYER_ID } });
    const storage = memoryStorage();
    storage.setItem(
      "akle:history",
      JSON.stringify({
        [yesterday]: {
          won: true,
          extra: 0,
          perfect: true,
          hintsUsed: 0,
          emojiLine: "✅✅✅✅",
          sent: { answer: "accepted" },
        },
      }),
    );
    const container = await openTab(server, storage);
    const panel = globalPanel(container) as HTMLElement;
    await click(stepButton(container, "Föregående resa"));
    expect(figures(panel)).toEqual({ Spelare: "1", "Vinst %": "100" });

    await click(buttonNamed(panel, "Topplista"));

    expect(boardRows(panel)).toEqual([]);
    expect(panel.textContent).toContain("Ditt resultat räknas bara i fördelningen");
  });

  test("stepping forward stops at today", async () => {
    const container = await openTab(api());
    const next = stepButton(container, "Nästa resa");
    expect(next.getAttribute("aria-disabled")).toBe("true");

    await click(stepButton(container, "Föregående resa"));
    await click(stepButton(container, "Föregående resa"));
    expect(shownTrip(container)).toBe(`Resa #${tripNumber - 2}`);
    expect(stepButton(container, "Nästa resa").getAttribute("aria-disabled")).toBe("false");
    await click(stepButton(container, "Nästa resa"));
    await click(stepButton(container, "Nästa resa"));
    await click(stepButton(container, "Nästa resa"));

    expect(shownTrip(container)).toBe(`Resa #${tripNumber} (i dag)`);
    expect(stepButton(container, "Nästa resa").getAttribute("aria-disabled")).toBe("true");
  });

  test("every tab state follows the shown trip: not joined stays the Gå med card", async () => {
    const container = await mount({ fetch: serverFetch(api()) });
    await play(container, "B", "C", "D", "E");
    await click(buttonNamed(container, "Global statistik"));

    await click(stepButton(container, "Föregående resa"));

    expect(shownTrip(container)).toBe(`Resa #${yesterday}`);
    expect(buttonNamed(container, "Gå med")).toBeDefined();
  });

  /** Every pool request, by trip, and whether it carried the player ID. */
  function recordingPools(requests: Array<{ trip: number; withPlayerId: boolean }>) {
    return (fetch: ApiFetch): ApiFetch =>
      (path, init) => {
        const trip = /^\/api\/daily\/(\d+)$/.exec(path)?.[1];
        if (trip) {
          const withPlayerId = new Headers(init?.headers).has(PLAYER_ID_HEADER);
          requests.push({ trip: Number(trip), withPlayerId });
        }
        return fetch(path, init);
      };
  }

  test("the shown pool loads the trip before it and five back without the player ID", async () => {
    const requests: Array<{ trip: number; withPlayerId: boolean }> = [];
    await openTab(api(), memoryStorage(), recordingPools(requests));

    expect(requests).toEqual([
      { trip: tripNumber, withPlayerId: true },
      ...[1, 2, 3, 4, 5].map((back) => ({ trip: tripNumber - back, withPlayerId: false })),
    ]);
  });

  test("stepping back and forth shows loaded pools without asking again", async () => {
    const server = api();
    await seedPool(server, [[0], [1], [1]], yesterday);
    const requests: Array<{ trip: number; withPlayerId: boolean }> = [];
    const container = await openTab(server, memoryStorage(), recordingPools(requests));
    const loadedOnOpen = requests.length;

    await act(async () => stepButton(container, "Föregående resa").click());

    // Shown at once, before any request could be answered.
    expect(container.textContent).not.toContain("Laddar global statistik");
    expect(figures(globalPanel(container) as HTMLElement)).toEqual({
      Spelare: "3",
      "Vinst %": "100",
    });
    await settle();
    await click(stepButton(container, "Nästa resa"));
    // Only the trip six back was new: the one after yesterday is today, already loaded.
    expect(requests.slice(loadedOnOpen)).toEqual([{ trip: tripNumber - 6, withPlayerId: false }]);
  });

  test("while the next pool loads, the last one stays on screen and the chart stays mounted", async () => {
    const server = api();
    await seedPool(server, [[0], [1]]);
    await seedPool(server, [[0], [1], [1], [1]], yesterday);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Yesterday's pool, loaded ahead as soon as today's shows, is answered only on release.
    const holdingYesterday =
      (fetch: ApiFetch): ApiFetch =>
      async (path, init) => {
        if (path === `/api/daily/${yesterday}`) await held;
        return fetch(path, init);
      };
    const container = await openTab(server, memoryStorage(), holdingYesterday);
    const chart = container.querySelector('[aria-label^="Alla spelares fördelning"]');

    await click(stepButton(container, "Föregående resa"));

    const panel = globalPanel(container) as HTMLElement;
    expect(shownTrip(container)).toBe(`Resa #${yesterday}`);
    expect(panel.textContent).not.toContain("Laddar global statistik");
    // Today's figures and chart, dimmed together and named for today, under Resa #yesterday.
    const busy = panel.querySelector('[aria-busy="true"]');
    expect(busy?.querySelector(".pool-figures")).not.toBeNull();
    expect(
      busy?.querySelector(`[aria-label="Alla spelares fördelning, resa #${tripNumber}"]`),
    ).toBe(chart);
    expect(figures(panel)).toEqual({ Spelare: "2", "Vinst %": "100" });
    // Today's pool keeps today's own-result note, never yesterday's.
    expect(panel.textContent).toContain("Ditt resultat skickas när du är uppkopplad igen");
    expect(panel.textContent).not.toContain("Du spelade inte den här resan");

    release();
    await settle();

    expect(figures(panel)).toEqual({ Spelare: "4", "Vinst %": "100" });
    expect(panel.querySelector("[aria-busy]")).toBeNull();
    expect(chart?.getAttribute("aria-label")).toBe(`Alla spelares fördelning, resa #${yesterday}`);
    expect(panel.textContent).toContain("Du spelade inte den här resan");
    expect(panel.querySelector('[aria-label^="Alla spelares fördelning"]')).toBe(chart);
  });
});

describe("the pool's chart", () => {
  const pool: DailyPool = {
    players: 20,
    wins: 17,
    rows: [
      { outcome: "Perfekt", results: 2, withHints: 0 },
      { outcome: "+0", results: 5, withHints: 1 },
      { outcome: "+1", results: 7, withHints: 7 },
      { outcome: "+2", results: 3, withHints: 0 },
      ...(["+3", "+4", "+5", "+6", "+7", "+8"] as const).map((outcome) => ({
        outcome,
        results: 0,
        withHints: 0,
      })),
      { outcome: "1 ifrån", results: 2, withHints: 0 },
      { outcome: "2 ifrån", results: 0, withHints: 0 },
      { outcome: "3+ ifrån", results: 1, withHints: 1 },
    ],
  };

  async function render(you: DailyPool["rows"][number]["outcome"] | undefined, shown = pool) {
    const container = document.createElement("div");
    document.body.append(container);
    mounted = createRoot(container);
    await act(async () =>
      mounted?.render(<DailyPoolView tripNumber={tripNumber} pool={shown} you={you} />),
    );
    return container;
  }

  const columnLabels = (container: HTMLElement) =>
    [...container.querySelectorAll(".pool-column-label")].map((label) => label.textContent);

  test("reads out every outcome's players, share and hinted results, and marks Du", async () => {
    const container = await render("+0");

    expect(spokenColumns(container)).toEqual([
      "Perfekt: 2 spelare, 10 %",
      "+0: 5 spelare, 25 %, varav 1 med ledtrådar, Du, topp 35 %",
      "+1: 7 spelare, 35 %, varav 7 med ledtrådar",
      "+2: 3 spelare, 15 %",
      "+3: 0 spelare, 0 %",
      "+4: 0 spelare, 0 %",
      "+5: 0 spelare, 0 %",
      "+6: 0 spelare, 0 %",
      "+7: 0 spelare, 0 %",
      "+8: 0 spelare, 0 %",
      "1 ifrån: 2 spelare, 10 %",
      "2 ifrån: 0 spelare, 0 %",
      "3+ ifrån: 1 spelare, 5 %, varav 1 med ledtrådar",
    ]);
    expect(markedColumn(container)).toBe(spokenColumns(container)[1]);
  });

  test("labels the columns Perfekt, +0 … +8 and 1, 2, 3+ under one ifrån", async () => {
    const container = await render(undefined);

    expect(columnLabels(container)).toEqual([
      "Perfekt",
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((extra) => `+${extra}`),
      "1",
      "2",
      "3+",
    ]);
    expect(container.querySelector(".pool-chart-groups")?.textContent).toBe("ifrån");
    const ticks = [...container.querySelectorAll(".pool-chart-tick")].map(
      (tick) => tick.textContent,
    );
    expect(ticks).toEqual(["0", "5", "10"]);
    expect(container.textContent).toContain("Med ledtrådar");
    expect(markedColumn(container)).toBeUndefined();
  });

  test("shows only the outcomes the trip's distance allows", async () => {
    const twoAway = pool.rows.map((row) =>
      row.outcome === "3+ ifrån" ? { ...row, results: 0, withHints: 0 } : row,
    );
    const container = await render(undefined, {
      ...pool,
      players: 19,
      rows: twoAway,
      distance: 2,
    });

    expect(columnLabels(container)).toEqual([
      "Perfekt",
      ...[0, 1, 2, 3, 4].map((extra) => `+${extra}`),
      "1",
      "2",
    ]);
    expect(container.querySelector(".pool-chart-groups")?.textContent).toBe("ifrån");
  });
});

describe("the header's Statistik modal", () => {
  test("stays personal for a joined player who finished today's trip", async () => {
    const server = api();
    await seedPool(server, [[0], [1], [1]]);
    const storage = memoryStorage();
    saveGame(storage, { trip: daily.trip, guesses: ["B", "C", "D", "E"] });
    storage.setItem(PLAYER_KEY, JSON.stringify("3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c"));
    const container = document.createElement("div");
    document.body.append(container);
    mounted = createRoot(container);
    await act(async () =>
      mounted?.render(
        <App
          source={testSource()}
          now={() => today}
          storage={storage}
          sessionStorage={memoryStorage()}
          path="/"
          loadMap={() => Promise.resolve(undefined)}
          apiFetch={serverFetch(server)}
          globalStatsOpen
        />,
      ),
    );
    await settle();
    expect(buttonNamed(container, "Global statistik")).toBeDefined();

    await click(container.querySelector('[aria-label="Visa statistik"]') as HTMLElement);

    const dialog = container.querySelector<HTMLElement>("dialog[open]");
    expect(dialog?.querySelector("dt")?.textContent).toBe("Spelade");
    expect(dialog?.textContent).not.toMatch(/Spelare|topp|Global statistik|Gå med|%Du/);
  });
});

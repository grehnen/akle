import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { FreePlayTripItem } from "./api/contract";
import { type DailyTripLoad, loadDailyTrip } from "./daily/loadDailyTrip";
import { newGame } from "./engine/game";
import { encodeLinkPayload, type LinkedTrip } from "./freePlay/linkPayload";
import { freePlayRules } from "./freePlay/modeRules";
import { saveTrip } from "./freePlay/tripSaves";
import type { ApiFetch } from "./globalStats/apiClient";
import { globalStatsOver } from "./globalStats/globalStats";
import { saveGame } from "./progress/savedGame";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import {
  api,
  DEC_20,
  FREE_PLAY_WASTED as WASTED,
  PLAYER_ID,
  testEnv,
  testSource,
} from "./server/testApi";
import { FreePlayView } from "./ui/FreePlayView";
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
const today = new Date(DEC_20);

/** The test world's free-play trip: 0101 to 0105, three apart (0102, 0103, 0104). */
const TRIP: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [TRIP] });

function serverFetch(server: ReturnType<typeof api>): ApiFetch {
  return (path, init) =>
    server.worker.fetch(
      new Request(new URL(path, "https://akle.example"), init),
      testEnv(server.d1),
    );
}

/** Another player's result for the trip: the route, with `wasted` guesses first. */
const otherResult = (wasted: number): FreePlayTripItem => ({
  format: 1,
  kind: "trip",
  link: LINK,
  guesses: [...WASTED.slice(0, wasted), ...ROUTE],
  hints: 0,
});

const playerNumber = (number: number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

async function seedBoard(server: ReturnType<typeof api>, wasted: number[]) {
  for (const [index, extra] of wasted.entries()) {
    const response = await server.submit([otherResult(extra)], playerNumber(index + 1));
    expect(await response.json()).toEqual({ answers: ["accepted"] });
  }
}

let mounted: Root | undefined;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = undefined;
  document.body.innerHTML = "";
});

async function mountFreePlay({
  storage = memoryStorage(),
  fetch,
}: {
  storage?: KeyValueStorage;
  fetch: ApiFetch;
}): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  mounted = createRoot(container);
  await act(async () =>
    mounted?.render(
      <PacingContext value={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}>
        <FreePlayView
          source={testSource()}
          now={today}
          linkPayload={LINK}
          storage={storage}
          sessionStorage={memoryStorage()}
          globalStats={globalStatsOver(storage, fetch)}
        />
      </PacingContext>,
    ),
  );
  await settle();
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

const tabNames = (container: HTMLElement) =>
  [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);

async function click(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}

const boardPanel = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("#result-panel-global");

/** The board's rows as read: rank, name, and whether it's marked as the player's. */
const boardRows = (panel: HTMLElement) =>
  [...panel.querySelectorAll<HTMLElement>(".leaderboard-row")].map((row) => ({
    rank: row.querySelector(".leaderboard-rank")?.textContent,
    name: row.querySelector(".leaderboard-name-text")?.textContent,
    you: row.getAttribute("aria-current") === "true",
    text: row.textContent,
  }));

describe("Global statistik in a free-play trip's result", () => {
  test("finish → Gå med → the board with the player's own row", async () => {
    const server = api();
    await seedBoard(server, [0, 2]);
    const storage = memoryStorage();
    const container = await mountFreePlay({ storage, fetch: serverFetch(server) });

    await play(container, "0102", "0191", "0103", "0104");
    expect(tabNames(container)).toEqual(["Global statistik", "Min rutt", "Kortaste rutt"]);
    expect(boardPanel(container)?.textContent).toContain("Jämför dig med alla");
    await click(buttonNamed(container, "Gå med"));

    const panel = boardPanel(container)!;
    expect(panel.textContent).toContain("3 spelare");
    expect(boardRows(panel)).toMatchObject([
      { rank: "1", name: "Anonym", you: false },
      { rank: "2", name: "Anonym", you: true },
      { rank: "3", name: "Anonym", you: false },
    ]);
    expect(boardRows(panel)[1].text).toContain("+1");
    expect(boardRows(panel)[1].text).toContain("1 poäng");
  });

  test("a player ranked below 20 sees their own row under the top 20, and Visa alla", async () => {
    const server = api();
    await seedBoard(server, Array<number>(21).fill(0));
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountFreePlay({ storage, fetch: serverFetch(server) });

    await play(container, "0102", "0191", "0103", "0104");
    await click(buttonNamed(container, "Global statistik"));

    const panel = boardPanel(container)!;
    const rows = boardRows(panel);
    expect(rows).toHaveLength(21);
    expect(rows.slice(0, 20).every((row) => row.rank === "1" && !row.you)).toBe(true);
    expect(rows[20]).toMatchObject({ rank: "22", you: true });

    await click(buttonNamed(panel, "Visa alla 22"));

    expect(boardRows(panel)).toHaveLength(22);
    expect(boardRows(panel).filter((row) => row.you)).toHaveLength(1);
  });

  test("a device whose save differs from the counted result gets Du on the first one", async () => {
    const server = api();
    await server.submit([otherResult(0)], PLAYER_ID);
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountFreePlay({ storage, fetch: serverFetch(server) });

    await play(container, "0102", "0191", "0103", "0104");
    await click(buttonNamed(container, "Global statistik"));

    const panel = boardPanel(container)!;
    expect(boardRows(panel)).toMatchObject([{ rank: "1", you: true }]);
    expect(boardRows(panel)[0].text).toContain("Perfekt");
    expect(panel.textContent).toContain("Topplistan räknar ditt första resultat");
  });

  test("a result the server rejects shows the board without Du, saying it couldn't count", async () => {
    const server = api();
    await seedBoard(server, [0]);
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const reads = serverFetch(server);
    const container = await mountFreePlay({
      storage,
      fetch: (path, init) =>
        init?.method === "POST"
          ? Promise.resolve(Response.json({ answers: ["rejected"] }))
          : reads(path, init),
    });

    await play(container, ...ROUTE);
    await click(buttonNamed(container, "Global statistik"));

    const panel = boardPanel(container)!;
    expect(boardRows(panel)).toMatchObject([{ rank: "1", you: false }]);
    expect(panel.textContent).toContain("Ditt resultat kunde inte räknas");
  });

  test("an unreachable API shows that the board can't be shown, with Försök igen", async () => {
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountFreePlay({
      storage,
      fetch: () => Promise.reject(new TypeError("offline")),
    });

    await play(container, ...ROUTE);
    await click(buttonNamed(container, "Global statistik"));

    const panel = boardPanel(container)!;
    expect(panel.textContent).toContain("Topplista kan inte visas just nu");
    expect(buttonNamed(panel, "Försök igen")).toBeDefined();
  });
});

describe("Fördelning in a free-play trip's result", () => {
  const spokenColumns = (panel: HTMLElement) =>
    [...panel.querySelectorAll('[aria-label="Alla spelares fördelning"] li .visually-hidden')].map(
      (column) => column.textContent,
    );

  test("the tab opens on Topplista; the switch shows the outcomes the trip can have, with Du", async () => {
    const server = api();
    await seedBoard(server, [0, 1, 1]);
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountFreePlay({ storage, fetch: serverFetch(server) });
    await play(container, "0102", "0191", "0103", "0104");
    const panel = boardPanel(container)!;
    expect(buttonNamed(panel, "Topplista").getAttribute("aria-pressed")).toBe("true");
    expect(boardRows(panel)).toHaveLength(4);

    await click(buttonNamed(panel, "Fördelning"));

    expect(boardRows(panel)).toHaveLength(0);
    expect(spokenColumns(panel)).toEqual([
      "Perfekt: 1 spelare, 25 %",
      "+0: 0 spelare, 0 %",
      "+1: 3 spelare, 75 %, Du",
      "+2: 0 spelare, 0 %",
      "+3: 0 spelare, 0 %",
      "+4: 0 spelare, 0 %",
      "1 ifrån: 0 spelare, 0 %",
      "2 ifrån: 0 spelare, 0 %",
      "3+ ifrån: 0 spelare, 0 %",
    ]);
    // Boards rank by score, so an outcome's topp X % could contradict the rank.
    expect(panel.textContent).not.toContain("topp ");
  });

  test("a device whose save differs from the counted result gets Du on the first one", async () => {
    const server = api();
    await server.submit([otherResult(0)], PLAYER_ID);
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountFreePlay({ storage, fetch: serverFetch(server) });
    await play(container, "0102", "0191", "0103", "0104");

    await click(buttonNamed(container, "Fördelning"));

    const panel = boardPanel(container)!;
    expect(spokenColumns(panel)[0]).toBe("Perfekt: 1 spelare, 100 %, Du");
    expect(panel.textContent).toContain("Statistiken räknar ditt första resultat");
  });
});

describe("joining", () => {
  test("backfills finished trip saves onto their boards, but not unfinished ones", async () => {
    const server = api();
    const storage = memoryStorage();
    const finished = { ...newGame(TRIP, freePlayRules(TRIP.mode)), guesses: ROUTE };
    saveTrip(storage, {
      versionOrdinal: 0,
      trip: TRIP,
      game: finished,
      drawn: false,
      finished: true,
    });
    const unfinishedTrip: LinkedTrip = { ...TRIP, mode: { kind: "unlimited" } };
    saveTrip(storage, {
      versionOrdinal: 0,
      trip: unfinishedTrip,
      game: { ...newGame(unfinishedTrip, freePlayRules(unfinishedTrip.mode)), guesses: ["0102"] },
      drawn: false,
      finished: false,
    });
    // Today's daily trip is finished too, so its Global statistik tab offers Gå med.
    const daily = (await loadDailyTrip(testSource(), today)) as Extract<
      DailyTripLoad,
      { kind: "trip" }
    >;
    saveGame(storage, { trip: daily.trip, guesses: ["B", "C", "D", "E"] });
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
    await click(buttonNamed(container, "Global statistik"));
    await click(buttonNamed(container, "Gå med"));
    await settle();

    const id = JSON.parse(storage.getItem(PLAYER_KEY)!);
    const board = await (
      await server.get(`/api/boards/trip/${LINK}`, { "Akle-Player-Id": id })
    ).json();
    expect(board.own).toMatchObject({ rank: 1, perfect: true });
    const unlimited = encodeLinkPayload({ versionOrdinal: 0, trips: [unfinishedTrip] });
    expect((await (await server.get(`/api/boards/trip/${unlimited}`)).json()).players).toBe(0);
  });
});

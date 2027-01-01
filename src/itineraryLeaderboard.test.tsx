import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { ItineraryItem } from "./api/contract";
import { type DailyTripLoad, type DailyTripSource, loadDailyTrip } from "./daily/loadDailyTrip";
import { newGame } from "./engine/game";
import { encodeLinkPayload, type LinkedTrip } from "./freePlay/linkPayload";
import { freePlayRules } from "./freePlay/modeRules";
import { saveItinerary } from "./freePlay/itinerarySaves";
import { saveTrip } from "./freePlay/tripSaves";
import type { ApiFetch } from "./globalStats/apiClient";
import { globalStatsOver } from "./globalStats/globalStats";
import { saveGame } from "./progress/savedGame";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { gameDataFrom } from "./server/gameData";
import {
  api,
  DEC_20,
  FREE_PLAY_WASTED as WASTED,
  PLAYER_ID,
  testEnv,
  testSource,
} from "./server/testApi";
import { ItineraryView } from "./ui/ItineraryView";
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

/** The test world's free-play path, 0101 to 0105 three apart (0102, 0103, 0104), there and back. */
const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const TRIPS = [THERE, BACK];
const ROUTE = ["0102", "0103", "0104"];
/** The itinerary's `r`: its trips on the first graph version; the title isn't part of it. */
const LINK = encodeLinkPayload({ versionOrdinal: 0, trips: TRIPS });

function serverFetch(server: ReturnType<typeof api>): ApiFetch {
  return (path, init) =>
    server.worker.fetch(
      new Request(new URL(path, "https://akle.example"), init),
      testEnv(server.d1),
    );
}

/** Another player's itinerary: both trips straight along the route, `wasted` guesses first on the way there. */
const otherResult = (wasted: number): ItineraryItem => ({
  format: 1,
  kind: "itinerary",
  link: LINK,
  trips: [
    { guesses: [...WASTED.slice(0, wasted), ...ROUTE], hints: 0, startedAt: DEC_20 - 60_000 },
    { guesses: [...ROUTE].reverse(), hints: 0, startedAt: DEC_20 - 30_000 },
  ],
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

async function mountItinerary({
  storage = memoryStorage(),
  fetch,
  source = testSource(),
  link = LINK,
}: {
  storage?: KeyValueStorage;
  fetch: ApiFetch;
  source?: DailyTripSource;
  link?: string;
}): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  mounted = createRoot(container);
  await act(async () =>
    mounted?.render(
      <PacingContext value={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}>
        <ItineraryView
          source={source}
          now={today}
          linkPayload={link}
          title="Fram och tillbaka"
          onPlay={() => {}}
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

/** Plays the itinerary through: the way there with one wasted guess, then straight back. */
async function playThrough(container: HTMLElement, { onFirstResult = async () => {} } = {}) {
  await click(buttonNamed(container, "Starta resplanen"));
  await play(container, "0102", "0191", "0103", "0104");
  await onFirstResult();
  await click(buttonNamed(container, "Nästa resa"));
  await play(container, "0104", "0103", "0102");
  await click(buttonNamed(container, "Visa sammanfattning →"));
}

const boardPanel = (container: HTMLElement) =>
  container.querySelector<HTMLElement>(".itinerary-leaderboard");

/** The board's rows as read: rank, name, and whether it's marked as the player's. */
const boardRows = (panel: HTMLElement) =>
  [...panel.querySelectorAll<HTMLElement>(".leaderboard-row")].map((row) => ({
    rank: row.querySelector(".leaderboard-rank")?.textContent,
    name: row.querySelector(".leaderboard-name-text")?.textContent,
    you: row.getAttribute("aria-current") === "true",
    text: row.textContent,
  }));

describe("Global statistik on an itinerary's summary", () => {
  test("finish → Global statistik / Sammanfattning → Gå med → the board with the player's own row", async () => {
    const server = api();
    await seedBoard(server, [0, 2]);
    const storage = memoryStorage();
    const container = await mountItinerary({ storage, fetch: serverFetch(server) });

    await playThrough(container);
    expect(tabNames(container)).toEqual(["Global statistik", "Sammanfattning"]);
    expect(boardPanel(container)?.textContent).toContain("Jämför dig med alla");
    await click(buttonNamed(container, "Sammanfattning"));
    expect(container.textContent).toContain("Totalt");
    await click(buttonNamed(container, "Global statistik"));
    await click(buttonNamed(container, "Gå med"));

    const panel = boardPanel(container)!;
    expect(panel.textContent).toContain("3 spelare");
    expect(boardRows(panel)).toMatchObject([
      { rank: "1", name: "Anonym", you: false },
      { rank: "2", name: "Anonym", you: true },
      { rank: "3", name: "Anonym", you: false },
    ]);
    expect(boardRows(panel)[1].text).toContain("2 av 2 vunna");
    expect(boardRows(panel)[1].text).toContain("0 poäng");
  });
});

describe("Global statistik inside an itinerary", () => {
  test("a trip's own result has no Global statistik: only the itinerary as a whole is ranked", async () => {
    const server = api();
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountItinerary({ storage, fetch: serverFetch(server) });
    let firstTripTabs: (string | null)[] = [];

    await playThrough(container, {
      onFirstResult: async () => {
        firstTripTabs = tabNames(container);
      },
    });

    expect(firstTripTabs).toEqual(["Min rutt", "Kortaste rutt"]);
    expect(tabNames(container)).toEqual(["Global statistik", "Sammanfattning"]);
  });

  test("Fördelning shows how many trips the players won, with Du", async () => {
    const server = api();
    await seedBoard(server, [0, 2]);
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountItinerary({ storage, fetch: serverFetch(server) });
    await playThrough(container);

    await click(buttonNamed(container, "Fördelning"));

    const chart = container.querySelector('[aria-label="Alla spelares fördelning"]')!;
    expect([...chart.querySelectorAll("li .visually-hidden")].map((li) => li.textContent)).toEqual([
      "2 av 2 resor vunna: 3 spelare, 100 %, Du",
      "1 av 2 resor vunna: 0 spelare, 0 %",
      "0 av 2 resor vunna: 0 spelare, 0 %",
    ]);
    expect(boardPanel(container)).toBeNull();
  });

  test("a joined player's finish is sent at once and ranked", async () => {
    const server = api();
    await seedBoard(server, [0]);
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    const container = await mountItinerary({ storage, fetch: serverFetch(server) });

    await playThrough(container);
    await click(buttonNamed(container, "Global statistik"));

    const panel = boardPanel(container)!;
    expect(boardRows(panel)).toMatchObject([
      { rank: "1", you: false },
      { rank: "2", you: true },
    ]);
    expect(panel.textContent).not.toContain("Ditt resultat");
  });
});

/** `testSource` with 40 more kommuner hanging off 0101, each a wasted guess, so an unlimited trip can run long. */
const MANY_WASTED = Array.from({ length: 40 }, (_, index) => `02${String(index + 10)}`);
function roomyWorld(): DailyTripSource {
  const world = testSource();
  return {
    ...world,
    graphVersionFiles: async (id) => {
      const files = await world.graphVersionFiles(id);
      return {
        ...files,
        kommuner: files.kommuner + MANY_WASTED.map((code) => `\n${code},${code}`).join(""),
        neighbors: files.neighbors + MANY_WASTED.map((code) => `\n0101,${code},land`).join(""),
      };
    },
  };
}

describe("a long itinerary", () => {
  test("of 645 guesses counts and shows as its own row", async () => {
    const server = api(DEC_20, gameDataFrom(roomyWorld()));
    const unlimited = (trip: LinkedTrip): LinkedTrip => ({ ...trip, mode: { kind: "unlimited" } });
    // 15 trips of 43 guesses: 645, over the 600 the Free plan's CPU limit once capped it at.
    const trips = Array.from({ length: 15 }, (_, index) => unlimited(TRIPS[index % 2]!));
    const games = trips.map((trip, index) => ({
      ...newGame(trip, freePlayRules(trip.mode)),
      guesses: [...MANY_WASTED, ...(index % 2 === 0 ? ROUTE : [...ROUTE].reverse())],
      startedAt: DEC_20 - 60_000,
    }));
    const storage = memoryStorage();
    storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
    saveItinerary(storage, {
      versionOrdinal: 0,
      title: "Fram och tillbaka",
      trips,
      play: { begun: true, current: trips.length, games },
    });
    // The app's sweep on load sends the saved itinerary, as one request.
    await globalStatsOver(storage, serverFetch(server)).sender.sweep("load");
    const link = encodeLinkPayload({ versionOrdinal: 0, trips });
    const container = await mountItinerary({
      storage,
      fetch: serverFetch(server),
      source: roomyWorld(),
      link,
    });

    await click(buttonNamed(container, "Global statistik"));

    const panel = boardPanel(container)!;
    expect(boardRows(panel)).toMatchObject([{ rank: "1", you: true }]);
    expect(panel.textContent).not.toContain("Ditt resultat");
  });
});

describe("joining", () => {
  /** Opens the app on today's finished daily trip and joins from its Global statistik tab. */
  async function joinFromApp(storage: KeyValueStorage, server: ReturnType<typeof api>) {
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
    return JSON.parse(storage.getItem(PLAYER_KEY)!) as string;
  }

  const startedGame = (trip: LinkedTrip, guesses: string[]) => ({
    ...newGame(trip, freePlayRules(trip.mode)),
    guesses,
    startedAt: DEC_20 - 60_000,
  });

  test("backfills finished itinerary saves onto their boards, but not unfinished ones", async () => {
    const server = api();
    const storage = memoryStorage();
    saveItinerary(storage, {
      versionOrdinal: 0,
      title: "Fram och tillbaka",
      trips: TRIPS,
      play: {
        begun: true,
        current: 2,
        games: [startedGame(THERE, ROUTE), startedGame(BACK, [...ROUTE].reverse())],
      },
    });
    const unfinishedTrips = [BACK, THERE];
    saveItinerary(storage, {
      versionOrdinal: 0,
      trips: unfinishedTrips,
      play: { begun: true, current: 0, games: [startedGame(BACK, ["0104"])] },
    });

    const id = await joinFromApp(storage, server);

    const board = await (
      await server.get(`/api/boards/itinerary/${LINK}`, { "Akle-Player-Id": id })
    ).json();
    expect(board.own).toMatchObject({ rank: 1, tripsWon: 2, trips: 2, score: -2 });
    const unfinished = encodeLinkPayload({ versionOrdinal: 0, trips: unfinishedTrips });
    expect((await (await server.get(`/api/boards/itinerary/${unfinished}`)).json()).players).toBe(
      0,
    );
  });

  test("backfills a finished trip save kept before saves were flagged finished", async () => {
    const server = api();
    const storage = memoryStorage();
    const trip: LinkedTrip = { ...THERE, mode: { kind: "unlimited" } };
    saveTrip(storage, {
      versionOrdinal: 0,
      trip,
      game: { ...newGame(trip, freePlayRules(trip.mode)), guesses: ["0191", ...ROUTE] },
      drawn: false,
    });
    // As kept before the flag: a finished game without `finished`.
    const kept = JSON.parse(storage.getItem("akle:free-play-trips")!);
    for (const save of kept.saves) delete save.finished;
    storage.setItem("akle:free-play-trips", JSON.stringify(kept));

    const id = await joinFromApp(storage, server);

    const link = encodeLinkPayload({ versionOrdinal: 0, trips: [trip] });
    const board = await (
      await server.get(`/api/boards/trip/${link}`, { "Akle-Player-Id": id })
    ).json();
    expect(board.own).toMatchObject({ rank: 1, won: true, extra: 1 });
  });
});

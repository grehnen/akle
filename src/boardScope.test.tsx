import { describe, expect, test } from "bun:test";
import type { ResultItem } from "./api/contract";
import { newGame } from "./engine/game";
import { encodeLinkPayload, type LinkedTrip } from "./freePlay/linkPayload";
import { freePlayRules } from "./freePlay/modeRules";
import { saveItinerary } from "./freePlay/itinerarySaves";
import { saveTrip } from "./freePlay/tripSaves";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { api, DEC_20, FREE_PLAY_WASTED as WASTED, type SignedInDevice } from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

const { openTab, click, play } = await setUpAppPage();

type Server = ReturnType<typeof api>;

const PERFECT = ["B", "C", "D", "E"];
const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const TRIP_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE] });
const ITINERARY_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE, BACK] });
const began = DEC_20 - 60_000;

const wonGame = (trip: LinkedTrip, wasted = 0) => ({
  ...newGame(trip, freePlayRules(trip.mode)),
  guesses: [...WASTED.slice(0, wasted), ...(trip === THERE ? ROUTE : [...ROUTE].reverse())],
});

function signedInTo({ id, username }: Pick<SignedInDevice, "id" | "username">) {
  const storage = memoryStorage();
  storage.setItem("akle:account", JSON.stringify({ id, username, historyRevision: null }));
  return storage;
}

/** Each kind of play: its result with `wasted` guesses first, and how to have won it on a device. */
const KINDS = {
  "the daily trip": {
    board: "/api/boards/daily/56",
    result: (wasted: number): ResultItem => ({
      format: 1,
      kind: "daily",
      trip: 56,
      guesses: [...["X1", "X2", "X3"].slice(0, wasted), ...PERFECT],
      hints: 0,
    }),
    open: async (storage: KeyValueStorage, fetch: ReturnType<typeof recordingFetch>["fetch"]) => {
      const tab = await openTab(storage, fetch);
      await play(tab, ["X1", ...PERFECT]);
      return tab;
    },
  },
  "a free-play trip": {
    board: `/api/boards/trip/${TRIP_LINK}`,
    result: (wasted: number): ResultItem => ({
      format: 1,
      kind: "trip",
      link: TRIP_LINK,
      guesses: [...WASTED.slice(0, wasted), ...ROUTE],
      hints: 0,
    }),
    open: async (storage: KeyValueStorage, fetch: ReturnType<typeof recordingFetch>["fetch"]) => {
      const game = wonGame(THERE, 1);
      saveTrip(storage, { versionOrdinal: 0, trip: THERE, game, drawn: false, finished: true });
      return openTab(storage, fetch, { path: "/fri", search: `?r=${TRIP_LINK}` });
    },
  },
  "an itinerary": {
    board: `/api/boards/itinerary/${ITINERARY_LINK}`,
    result: (wasted: number): ResultItem => ({
      format: 1,
      kind: "itinerary",
      link: ITINERARY_LINK,
      trips: [
        { guesses: [...WASTED.slice(0, wasted), ...ROUTE], hints: 0, startedAt: began },
        { guesses: [...ROUTE].reverse(), hints: 0, startedAt: began + 30_000 },
      ],
    }),
    open: async (storage: KeyValueStorage, fetch: ReturnType<typeof recordingFetch>["fetch"]) => {
      const games = [
        { ...wonGame(THERE, 1), startedAt: began },
        { ...wonGame(BACK), startedAt: began + 30_000 },
      ];
      const played = { begun: true, current: 2, games };
      saveItinerary(storage, { versionOrdinal: 0, trips: [THERE, BACK], play: played });
      return openTab(storage, fetch, { path: "/resplan", search: `?r=${ITINERARY_LINK}` });
    },
  },
};
const kinds = Object.entries(KINDS);

/** Has an account finish something on another device. */
async function finish(server: Server, account: SignedInDevice, item: ResultItem) {
  const body = JSON.stringify({ items: [item] });
  const response = await server.post("/api/results", body, account.gameHeaders);
  expect(await response.json()).toEqual({ answers: ["accepted"] });
}

async function showBoard(tab: HTMLElement) {
  await click(buttonNamed(tab, "Global statistik"));
  await click(buttonNamed(tab, "Topplista"));
  return tab.querySelector<HTMLElement>("#result-panel-global")!;
}

describe("Topplista for an account", () => {
  test.each(kinds)("%s: says which username shows, changed at /konto", async (_, kind) => {
    const server = api();
    const ada = await server.signIn("Ada");
    const { fetch } = recordingFetch(server, { cookie: ada.cookie });

    const panel = await showBoard(await kind.open(signedInTo(ada), fetch));

    const line = panel.querySelector(".leaderboard-nickname");
    expect(line?.textContent).toBe("Du syns som Ada. Ändra på kontosidan");
    expect(line?.querySelector("a")?.getAttribute("href")).toBe("/konto");
    expect(line?.querySelector("button")).toBeNull();
  });

  test("a counted result other than the device's is called the best, not the first", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const kind = KINDS["a free-play trip"];
    await finish(server, ada, kind.result(0));
    const { fetch } = recordingFetch(server, { cookie: ada.cookie });

    const panel = await showBoard(await kind.open(signedInTo(ada), fetch));
    expect(panel.textContent).toContain("Topplistan räknar ditt bästa resultat");

    await click(buttonNamed(panel, "Fördelning"));
    expect(panel.textContent).toContain("Fördelningen räknar ditt bästa resultat");
  });
});

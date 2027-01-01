import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { encodeLinkPayload, type LinkedTrip } from "./freePlay/linkPayload";
import type { ApiFetch } from "./globalStats/apiClient";
import { globalStatsOver } from "./globalStats/globalStats";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import { api, DEC_20, testEnv, testSource } from "./server/testApi";
import { FreePlayView } from "./ui/FreePlayView";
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

const today = new Date(DEC_20);

/** The test world's free-play path, 0101 to 0105 three apart (0102, 0103, 0104), there and back. */
const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const TRIP_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE] });
const ITINERARY_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE, BACK] });

/** The Worker in-process, recording each request's method and path as the app makes it. */
function recordingFetch(server: ReturnType<typeof api>) {
  const requests: string[] = [];
  const fetch: ApiFetch = (path, init) => {
    requests.push(`${init?.method ?? "GET"} ${path}`);
    return server.worker.fetch(
      new Request(new URL(path, "https://akle.example"), init),
      testEnv(server.d1),
    );
  };
  return { fetch, requests };
}

const roots: Root[] = [];
afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

/** Mounts a view in a container of its own, so a free-play trip and an itinerary sit side by side. */
async function mount(view: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      <PacingContext value={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}>{view}</PacingContext>,
    ),
  );
  await settle();
  return container;
}

const mountFreePlay = (storage: KeyValueStorage, fetch: ApiFetch) =>
  mount(
    <FreePlayView
      source={testSource()}
      now={today}
      linkPayload={TRIP_LINK}
      storage={storage}
      sessionStorage={memoryStorage()}
      globalStats={globalStatsOver(storage, fetch)}
    />,
  );

const mountItinerary = (storage: KeyValueStorage, fetch: ApiFetch) =>
  mount(
    <ItineraryView
      source={testSource()}
      now={today}
      linkPayload={ITINERARY_LINK}
      title="Fram och tillbaka"
      onPlay={() => {}}
      storage={storage}
      sessionStorage={memoryStorage()}
      globalStats={globalStatsOver(storage, fetch)}
    />,
  );

const setInputValue = Object.getOwnPropertyDescriptor(
  dom.window.HTMLInputElement.prototype,
  "value",
);

async function type(input: HTMLInputElement, text: string) {
  await act(async () => {
    setInputValue?.set?.call(input, text);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

async function play(container: HTMLElement, ...names: string[]) {
  for (const name of names) {
    await type(container.querySelector<HTMLInputElement>("#guess-input")!, name);
    await act(async () =>
      container.querySelector<HTMLElement>('.guess-input button[type="submit"]')?.click(),
    );
  }
  await settle();
}

function buttonNamed(container: HTMLElement, name: string): HTMLElement {
  const button = [...container.querySelectorAll<HTMLElement>("button")].find(
    (candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent?.trim()) === name,
  );
  if (!button) throw new Error(`No button named ${name}`);
  return button;
}

async function click(element: HTMLElement) {
  await act(async () => element.click());
  await settle();
}

/** The name on the player's own row, and who the Smeknamn line says they show as. */
function shownAs(panel: HTMLElement) {
  return {
    row: panel.querySelector('.leaderboard-row[aria-current="true"] .leaderboard-name-text')
      ?.textContent,
    line: panel.querySelector(".leaderboard-nickname strong")?.textContent,
  };
}

const nicknameInput = (panel: HTMLElement) =>
  panel.querySelector<HTMLInputElement>("input[name=nickname]")!;

describe("a Smeknamn", () => {
  test("saved, changed and cleared on one board shows on every board, sent only on Spara", async () => {
    const server = api();
    const storage = memoryStorage();
    const { fetch, requests } = recordingFetch(server);
    const nicknameRequests = () => requests.filter((request) => request.includes("/nickname"));

    const trip = await mountFreePlay(storage, fetch);
    await play(trip, "0102", "0103", "0104");
    await click(buttonNamed(trip, "Global statistik"));
    await click(buttonNamed(trip, "Gå med"));
    const tripBoard = trip.querySelector<HTMLElement>("#result-panel-global")!;
    expect(shownAs(tripBoard)).toEqual({ row: "Anonym", line: "Anonym" });

    const itinerary = await mountItinerary(storage, fetch);
    await click(buttonNamed(itinerary, "Starta resplanen"));
    await play(itinerary, "0102", "0103", "0104");
    await click(buttonNamed(itinerary, "Nästa resa"));
    await play(itinerary, "0104", "0103", "0102");
    await click(buttonNamed(itinerary, "Visa sammanfattning →"));
    await click(buttonNamed(itinerary, "Global statistik"));
    const itineraryBoard = () => itinerary.querySelector<HTMLElement>(".itinerary-leaderboard")!;
    expect(shownAs(itineraryBoard())).toEqual({ row: "Anonym", line: "Anonym" });

    // Choose: the suggestion and its re-roll stay on the device until Spara.
    await click(buttonNamed(tripBoard, "Välj smeknamn"));
    await click(buttonNamed(tripBoard, "Slumpa"));
    const suggestion = nicknameInput(tripBoard).value;
    expect(suggestion).toMatch(/^\p{L}+\d{1,2}$/u);
    expect(nicknameRequests()).toEqual([]);
    await click(buttonNamed(tripBoard, "Spara"));
    expect(nicknameRequests()).toEqual(["PUT /api/player/nickname"]);
    expect(shownAs(tripBoard)).toEqual({ row: suggestion, line: suggestion });
    expect(document.activeElement).toBe(buttonNamed(tripBoard, "Ändra smeknamn"));
    await reopenItineraryBoard();
    expect(shownAs(itineraryBoard())).toEqual({ row: suggestion, line: suggestion });

    // Change it on the itinerary's board: the trip's row is renamed too.
    await click(buttonNamed(itineraryBoard(), "Ändra smeknamn"));
    expect(nicknameInput(itineraryBoard()).value).toBe(suggestion);
    await type(nicknameInput(itineraryBoard()), "  Snabb   Älg ");
    await click(buttonNamed(itineraryBoard(), "Spara"));
    expect(shownAs(itineraryBoard())).toEqual({ row: "Snabb Älg", line: "Snabb Älg" });
    await reopenTripBoard();
    expect(shownAs(tripBoard)).toEqual({ row: "Snabb Älg", line: "Snabb Älg" });

    // Clear it on the trip's board: Anonym again on both.
    await click(buttonNamed(tripBoard, "Ändra smeknamn"));
    await click(buttonNamed(tripBoard, "Rensa"));
    expect(shownAs(tripBoard)).toEqual({ row: "Anonym", line: "Anonym" });
    await reopenItineraryBoard();
    expect(shownAs(itineraryBoard())).toEqual({ row: "Anonym", line: "Anonym" });

    expect(nicknameRequests()).toEqual([
      "PUT /api/player/nickname",
      "PUT /api/player/nickname",
      "DELETE /api/player/nickname",
    ]);

    /** A tab's board loads each time it opens: away and back shows what the server holds now. */
    async function reopenItineraryBoard() {
      await click(buttonNamed(itinerary, "Sammanfattning"));
      await click(buttonNamed(itinerary, "Global statistik"));
    }
    async function reopenTripBoard() {
      await click(buttonNamed(trip, "Min rutt"));
      await click(buttonNamed(trip, "Global statistik"));
    }
  });
});

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { globalStatsOver } from "../globalStats/globalStats";
import { buildGraphVersion } from "../graph/graphVersion";
import { saveGame } from "../progress/savedGame";
import { type KeyValueStorage, memoryStorage } from "../progress/storage";
import { DailyTripView } from "./DailyTripView";
import { PacingContext } from "./pacing";
import { settle } from "../testSupport/settle";
import { loadMapLibre } from "../map/mapLibreLoader";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>');
// The satellite map asks for the touch-screen media query; jsdom has no matchMedia.
const matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
Object.assign(dom.window, { matchMedia });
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

const graph = buildGraphVersion({
  id: "test",
  startsAtTrip: 1,
  kommuner: [
    { code: "0192", name: "Nynäshamn" },
    { code: "0181", name: "Södertälje" },
    { code: "0488", name: "Trosa" },
    { code: "0136", name: "Haninge" },
  ],
  links: [
    { between: ["0192", "0181"], kind: "land" },
    { between: ["0181", "0488"], kind: "land" },
  ],
});

const trip = { number: 21, start: "0192", destination: "0488", n: 1 };

let mounted: { root: Root; container: HTMLElement } | undefined;

function unmount() {
  if (!mounted) return;
  const { root, container } = mounted;
  act(() => root.unmount());
  container.remove();
  mounted = undefined;
}

afterEach(unmount);

/** Opens today's finished trip (won with Södertälje) as a page load would. */
async function openFinishedGame(sessionStorage: KeyValueStorage, tripNumber = trip.number) {
  unmount();
  const today = { ...trip, number: tripNumber };
  const storage = memoryStorage();
  saveGame(storage, { trip: today, guesses: ["0181"] });
  const container = dom.window.document.createElement("div");
  dom.window.document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  await act(async () =>
    root.render(
      <DailyTripView
        daily={{ kind: "trip", trip: today, graph }}
        storage={storage}
        sessionStorage={sessionStorage}
        now={new Date(2026, 9, 21, 13, 5, 9)}
      />,
    ),
  );
  return container;
}

/** Today's trip with the Global statistik tab, unplayed, or finished as a page load would see it. */
async function openWithGlobalStats(
  sessionStorage: KeyValueStorage,
  { finished = false }: { finished?: boolean } = {},
) {
  unmount();
  const storage = memoryStorage();
  if (finished) saveGame(storage, { trip, guesses: ["0181"] });
  // Not joined, the tab shows Gå med and asks the server nothing.
  const offline = async () => new Response(null, { status: 503 });
  const container = dom.window.document.createElement("div");
  dom.window.document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  await act(async () =>
    root.render(
      <PacingContext value={{ winLingerMs: 0, lossLingerMs: 0, tickMs: 5 }}>
        <DailyTripView
          daily={{ kind: "trip", trip, graph }}
          storage={storage}
          sessionStorage={sessionStorage}
          now={new Date(2026, 9, 21, 13, 5, 9)}
          globalStats={globalStatsOver(storage, offline)}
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
  await settle();
}

/** A button's accessible name: its aria-label, or its text without the aria-hidden parts. */
function accessibleName(element: Element): string {
  const label = element.getAttribute("aria-label");
  if (label !== null) return label;
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return (copy.textContent ?? "").trim();
}

function buttonNamed(container: HTMLElement, name: string): HTMLButtonElement {
  const button = [...container.querySelectorAll("button")].find(
    (candidate) => accessibleName(candidate) === name,
  );
  if (!button) throw new Error(`No button named ${name}`);
  return button;
}

const tabNames = (container: HTMLElement) =>
  [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);

const selectedTab = (container: HTMLElement) =>
  container.querySelector('[role="tab"][aria-selected="true"]')?.textContent;

const resultCardOpen = (container: HTMLElement) =>
  container.querySelector('[aria-labelledby="result-heading"]') !== null;

describe("the finished game's result", () => {
  test("Stäng resultat collapses the card into a strip with the score and Dela resultat, bringing back the board", async () => {
    const container = await openFinishedGame(memoryStorage());
    await act(async () => buttonNamed(container, "Stäng resultat").click());

    expect(resultCardOpen(container)).toBe(false);
    const strip = container.querySelector(".result-strip");
    expect(strip?.textContent).toContain("Perfekt!");
    expect(strip?.textContent).toContain("Dela resultat");
    expect(dom.window.document.activeElement?.textContent).toContain("Visa resultat");
    expect(container.querySelector('[aria-label="Karta över Nynäshamn och Trosa"]')).not.toBeNull();
    expect(container.textContent).toContain("Tidigare gissningar");
  });

  test("Visa resultat expands the card again and moves focus to its heading", async () => {
    const container = await openFinishedGame(memoryStorage());
    await act(async () => buttonNamed(container, "Stäng resultat").click());
    await act(async () => buttonNamed(container, "Visa resultat").click());

    expect(resultCardOpen(container)).toBe(true);
    expect(container.querySelector(".result-strip")).toBeNull();
    expect(dom.window.document.activeElement?.id).toBe("result-heading");
  });

  test("stays collapsed after a reload in the same session, but opens for another trip", async () => {
    const session = memoryStorage();
    const container = await openFinishedGame(session);
    await act(async () => buttonNamed(container, "Stäng resultat").click());

    expect(resultCardOpen(await openFinishedGame(session))).toBe(false);
    expect(resultCardOpen(await openFinishedGame(session, trip.number + 1))).toBe(true);
  });

  test("a clicked tab is selected and kept for the rest of the session", async () => {
    const session = memoryStorage();
    const container = await openFinishedGame(session);
    expect(selectedTab(container)).toBe("Min rutt");
    await act(async () => buttonNamed(container, "Min statistik").click());

    expect(selectedTab(container)).toBe("Min statistik");
    expect(container.textContent).toContain("Spelade");
    expect(selectedTab(await openFinishedGame(session))).toBe("Min statistik");
    expect(selectedTab(await openFinishedGame(session, trip.number + 1))).toBe("Min statistik");
  });

  test("switching between Min rutt and Kortaste rutt keeps the same map, redrawing its route", async () => {
    const container = await openFinishedGame(memoryStorage());
    const map = container.querySelector(".satellite-map");
    expect(map?.getAttribute("aria-label")).toBe(
      "Bästa vägen med dina gissningar från Nynäshamn till Trosa",
    );
    await act(async () => buttonNamed(container, "Kortaste rutt").click());

    expect(container.querySelector(".satellite-map")).toBe(map);
    expect(map?.getAttribute("aria-label")).toBe("Kortaste rutten från Nynäshamn till Trosa");
    expect(container.querySelector("#result-panel-shortest")?.contains(map!)).toBe(true);
    await act(async () => buttonNamed(container, "Min rutt").click());

    expect(container.querySelector(".satellite-map")).toBe(map);
    expect(container.querySelector("#result-panel-mine")?.contains(map!)).toBe(true);
  });

  test("Din rutt var en av de kortaste! sits over the map's corner, moving nothing", async () => {
    const container = await openFinishedGame(memoryStorage());
    const frame = container.querySelector(".map-frame");
    expect(frame).not.toBeNull();
    expect(container.textContent).not.toContain("Din rutt var en av de kortaste!");
    await act(async () => buttonNamed(container, "Kortaste rutt").click());

    expect(container.querySelector(".map-frame")).toBe(frame);
    expect(frame?.querySelector(".map-corner")?.textContent).toBe(
      "Din rutt var en av de kortaste!",
    );
  });

  test("every tab controls a panel that exists", async () => {
    const container = await openFinishedGame(memoryStorage());
    for (const name of ["Min rutt", "Kortaste rutt", "Min statistik"]) {
      await act(async () => buttonNamed(container, name).click());
      for (const tab of container.querySelectorAll('[role="tab"]')) {
        const panel = container.querySelector(`#${tab.getAttribute("aria-controls")}`);
        expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
      }
    }
  });

  test("arrow keys, Home and End move between tabs, selecting and focusing them", async () => {
    const container = await openFinishedGame(memoryStorage());
    const press = (key: string) =>
      act(async () => {
        dom.window.document.activeElement?.dispatchEvent(
          new dom.window.KeyboardEvent("keydown", { key, bubbles: true }),
        );
      });
    buttonNamed(container, "Min rutt").focus();

    await press("ArrowRight");
    expect(selectedTab(container)).toBe("Kortaste rutt");
    expect(dom.window.document.activeElement?.textContent).toBe("Kortaste rutt");
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(selectedTab(container)).toBe("Min statistik");
    await press("Home");
    expect(dom.window.document.activeElement?.textContent).toBe("Min rutt");
    await press("End");
    expect(selectedTab(container)).toBe("Min statistik");
  });
});

describe("the daily trip's Global statistik tab", () => {
  const pressOn = (key: string) =>
    act(async () => {
      dom.window.document.activeElement?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { key, bubbles: true }),
      );
    });

  test("comes first, and a finish opens on it, whatever tab the session remembers", async () => {
    const session = memoryStorage();
    session.setItem("akle:result-tab", JSON.stringify("stats"));
    const container = await openWithGlobalStats(session);
    await guess(container, "Södertälje");

    expect(tabNames(container)).toEqual([
      "Global statistik",
      "Min rutt",
      "Kortaste rutt",
      "Min statistik",
    ]);
    expect(selectedTab(container)).toBe("Global statistik");
    expect(container.querySelector("#result-panel-global")?.textContent).toContain("Gå med");
  });

  test("reopening the result keeps the tab last chosen", async () => {
    const session = memoryStorage();
    const container = await openWithGlobalStats(session);
    await guess(container, "Södertälje");
    await act(async () => buttonNamed(container, "Kortaste rutt").click());
    await act(async () => buttonNamed(container, "Stäng resultat").click());
    await act(async () => buttonNamed(container, "Visa resultat").click());

    expect(selectedTab(container)).toBe("Kortaste rutt");
    expect(selectedTab(await openWithGlobalStats(session, { finished: true }))).toBe(
      "Kortaste rutt",
    );
  });

  test("a finished trip reloaded opens on it while the session remembers no tab", async () => {
    const container = await openWithGlobalStats(memoryStorage(), { finished: true });
    expect(selectedTab(container)).toBe("Global statistik");
  });

  test("a finish's tab is remembered, so a reload opens on it again", async () => {
    const session = memoryStorage();
    session.setItem("akle:result-tab", JSON.stringify("stats"));
    const container = await openWithGlobalStats(session);
    await guess(container, "Södertälje");

    expect(selectedTab(await openWithGlobalStats(session, { finished: true }))).toBe(
      "Global statistik",
    );
  });

  test("arrow keys, Home and End follow the order on screen", async () => {
    const container = await openWithGlobalStats(memoryStorage(), { finished: true });
    buttonNamed(container, "Global statistik").focus();

    await pressOn("ArrowRight");
    expect(selectedTab(container)).toBe("Min rutt");
    await pressOn("End");
    expect(dom.window.document.activeElement?.textContent).toBe("Min statistik");
    await pressOn("ArrowRight");
    expect(selectedTab(container)).toBe("Global statistik");
    await pressOn("ArrowLeft");
    await pressOn("Home");
    expect(dom.window.document.activeElement?.textContent).toBe("Global statistik");
  });
});

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { DailyTripSource } from "./daily/loadDailyTrip";
import type { GraphVersionFiles } from "./graph/graphVersionFiles";
import type { LoadMapLibre } from "./map/mapLibreLoader";
import { memoryStorage } from "./progress/storage";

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
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

// Nynäshamn ── Haninge ── Salem ── Trosa.
const files: GraphVersionFiles = {
  version: { id: "current", startsAtTrip: 1 },
  kommuner: "code,name\n0192,Nynäshamn\n0136,Haninge\n0128,Salem\n0488,Trosa\n",
  neighbors: "a,b,link\n0192,0136,land\n0136,0128,land\n0128,0488,land\n",
  shapes: { type: "FeatureCollection", features: [] },
};

/** Launch is 2026-11-01, so 2026-11-03 is trip #3. Trip 1 is 2 long, trip 2 only 1. */
const source: DailyTripSource = {
  scheduleConfig: async () => ({
    epoch: "2026-11-01",
    seed: "test",
    cooldownDays: 30,
    cooldownDaysByGraphVersion: {},
    lanCooldownDays: 3,
    lanCooldownDaysByGraphVersion: {},
  }),
  scheduleChunk: async (chunk) =>
    chunk === 1
      ? "trip,start,destination,n\n1,0192,0488,2\n2,0192,0128,1\n3,0136,0488,1\n"
      : undefined,
  graphVersions: async () => [{ id: "current", startsAtTrip: 1 }],
  graphVersionFiles: async () => files,
};

const loadMap: LoadMapLibre = () => Promise.resolve(undefined);

let mounted: Root | undefined;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = undefined;
  document.body.innerHTML = "";
});

async function mountApp(history: object, appSource = source): Promise<HTMLElement> {
  const storage = memoryStorage();
  storage.setItem("akle:history", JSON.stringify(history));
  const container = document.createElement("div");
  document.body.append(container);
  mounted = createRoot(container);
  await act(async () =>
    mounted?.render(
      <App
        globalStatsOpen={false}
        source={appSource}
        now={() => new Date(2026, 10, 3, 12, 0)}
        storage={storage}
        sessionStorage={memoryStorage()}
        path="/"
        loadMap={loadMap}
      />,
    ),
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
  return container;
}

async function openHeaderStats(history: object, appSource = source): Promise<HTMLElement> {
  const container = await mountApp(history, appSource);
  const open = container.querySelector<HTMLButtonElement>('[aria-label="Visa statistik"]');
  await act(async () => open?.click());
  const dialog = container.querySelector<HTMLElement>("dialog[open]");
  if (!dialog) throw new Error("The Statistik modal didn't open");
  return dialog;
}

const rowText = (dialog: HTMLElement, label: string) =>
  [...dialog.querySelectorAll("li")]
    .map((row) => row.textContent ?? "")
    .find((text) => text.startsWith(label));

describe("the header's Statistik modal", () => {
  test("a schedule chunk that fails for past losses leaves today's trip playable", async () => {
    // A loss recorded for trip 1001, whose chunk can't be read; today's chunk reads fine.
    const flaky: DailyTripSource = {
      ...source,
      scheduleChunk: (chunk) =>
        chunk === 2
          ? Promise.reject(new TypeError("Failed to fetch"))
          : source.scheduleChunk(chunk),
    };
    const lost = {
      won: false,
      extra: null,
      perfect: false,
      hintsUsed: 0,
      emojiLine: "🟥🟥🟥🟥🟥🟥",
    };
    const container = await mountApp({ 1001: lost }, flaky);

    expect(container.textContent).not.toContain("Kunde inte ladda dagens resa");
    expect(container.querySelector("#trip-heading")?.textContent).toContain("Haninge");
  });

  test("places a past loss by its trip's distance in the schedule", async () => {
    // Trip 1 is 2 long; one ✅ leaves it 1 ifrån. Trip 2 is a win.
    const dialog = await openHeaderStats({
      1: { won: false, extra: null, perfect: false, hintsUsed: 0, emojiLine: "✅🟥🟥🟥🟥🟥" },
      2: { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅" },
    });
    expect(rowText(dialog, "1 ifrån")).toBe("1 ifrån1");
    expect(rowText(dialog, "2 ifrån")).toBe("2 ifrån0");
    expect(rowText(dialog, "Perfekt")).toBe("Perfekt1");
  });

  test("shows the four new figures under the chart", async () => {
    const dialog = await openHeaderStats({
      1: { won: false, extra: null, perfect: false, hintsUsed: 2, emojiLine: "🟥🟥🟥🟥🟥🟥" },
      2: { won: true, extra: 0, perfect: true, hintsUsed: 0, emojiLine: "✅" },
    });
    const minor = [...dialog.querySelectorAll(".stats-figures-minor > div")].map((figure) => [
      figure.querySelector("dt")?.textContent,
      figure.querySelector("dd")?.textContent,
    ]);
    expect(minor).toEqual([
      ["Perfekt %", "50"],
      ["Utan ledtråd %", "50"],
      ["Ledtrådar", "2"],
      ["Senaste 10", "50"],
    ]);
  });
});

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { DailyTripSource } from "./daily/loadDailyTrip";
import { itineraryLinkPath } from "./freePlay/itineraryLink";
import { encodeLinkPayload, type LinkedTrip } from "./freePlay/linkPayload";
import { tripLinkPath } from "./freePlay/tripLink";
import type { GraphVersionFiles } from "./graph/graphVersionFiles";
import type { LoadMapLibre } from "./map/mapLibreLoader";
import { LOSS_SCORE_EXAMPLE, LOSS_SCORE_EXPLANATION } from "./ui/messages";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
  url: "https://akle.example/",
});
// The satellite map asks for the touch-screen media query; jsdom has no matchMedia.
const matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
Object.assign(dom.window, { matchMedia });
// jsdom doesn't scroll; each scroll the page asks for is recorded instead.
const scrolls: [number, number][] = [];
Object.assign(dom.window, { scrollTo: (x: number, y: number) => void scrolls.push([x, y]) });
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
// What the share button copies.
const copied: string[] = [];
Object.defineProperty(globalThis.navigator, "clipboard", {
  configurable: true,
  value: { writeText: async (text: string) => void copied.push(text) },
});
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
  Reflect.deleteProperty(globalThis.navigator, "clipboard");
});

// Nynäshamn ── Haninge ── Salem ── Trosa.
const currentFiles: GraphVersionFiles = {
  version: { id: "current", startsAtTrip: 1 },
  kommuner: "code,name\n0192,Nynäshamn\n0136,Haninge\n0128,Salem\n0488,Trosa\n",
  neighbors: "a,b,link\n0192,0136,land\n0136,0128,land\n0128,0488,land\n",
  shapes: { type: "FeatureCollection", features: [] },
};

/**
 * Launch is 2026-11-01 and the tests run before it, on trip #1's version "current", ordinal 0;
 * "later" starts at trip #500 and can't be loaded.
 */
const source: DailyTripSource = {
  scheduleConfig: async () => ({
    epoch: "2026-11-01",
    seed: "test",
    cooldownDays: 30,
    cooldownDaysByGraphVersion: {},
    lanCooldownDays: 3,
    lanCooldownDaysByGraphVersion: {},
  }),
  scheduleChunk: async () => undefined,
  graphVersions: async () => [
    { id: "later", startsAtTrip: 500 },
    { id: "current", startsAtTrip: 1 },
  ],
  graphVersionFiles: async (id) => {
    if (id !== "current") throw new Error(`no files for ${id}`);
    return currentFiles;
  },
};

/** A storage that records every write, holding some daily progress already. */
function dailyProgress() {
  const storage = memoryStorage();
  storage.setItem("akle:game", JSON.stringify({ tripNumber: 3, guesses: ["0136"] }));
  storage.setItem("akle:history", JSON.stringify({ 2: { won: true, extra: 0, perfect: true } }));
  storage.setItem("akle:free-play-trips", "stored trips");
  const writes: string[] = [];
  const recording: KeyValueStorage = {
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => {
      writes.push(key);
      storage.setItem(key, value);
    },
    removeItem: (key) => {
      writes.push(key);
      storage.removeItem(key);
    },
  };
  return { storage: recording, writes };
}

const OPENED_AT = new Date(2026, 9, 24, 12, 0).getTime();
/** The app's clock, which a test moves on to let real time pass. */
let clockTime = OPENED_AT;

/** Lingers and ticks shortened, so the tests wait on no real time to speak of. */
const pacing = { winLingerMs: 0, lossLingerMs: 0, tickMs: 5 };
/** Lets the shortened linger and a tick or two pass. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

let mounted: { root: Root; container: HTMLElement } | undefined;

/**
 * Stands in for MapLibre, which jsdom can't run: each map finds none and so is ready at once,
 * unless a test holds the maps back with {@link holdMaps}.
 */
let heldMaps: (() => void)[] | undefined;
const loadMap: LoadMapLibre = () =>
  heldMaps === undefined
    ? Promise.resolve(undefined)
    : new Promise((resolve) => heldMaps?.push(() => resolve(undefined)));
/** Holds every map back from being ready until the returned `drawMaps` is called. */
function holdMaps() {
  heldMaps = [];
  return () =>
    act(async () => {
      const waiting = heldMaps ?? [];
      heldMaps = undefined;
      for (const draw of waiting) draw();
    });
}

afterEach(() => {
  clockTime = OPENED_AT;
  heldMaps = undefined;
  copied.length = 0;
  scrolls.length = 0;
  if (!mounted) return;
  const { root, container } = mounted;
  act(() => root.unmount());
  container.remove();
  mounted = undefined;
  dom.window.history.replaceState(null, "", "/");
});

async function mountApp(path: string, storage: KeyValueStorage = memoryStorage()) {
  dom.window.history.replaceState(null, "", path);
  const { pathname, search } = dom.window.location;
  const container = dom.window.document.createElement("div");
  dom.window.document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  await act(async () =>
    root.render(
      <App
        globalStatsOpen={false}
        source={source}
        now={() => new Date(clockTime)}
        storage={storage}
        sessionStorage={memoryStorage()}
        path={pathname}
        search={search}
        pacing={pacing}
        loadMap={loadMap}
      />,
    ),
  );
  // The pinned version loads after the first render.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  return container;
}

const query = <E extends Element = HTMLElement>(container: HTMLElement, selector: string) =>
  container.querySelector(selector) as E;

/** A resume banner's lines, each its own element: what it is, how far it got, and the way back. */
const resumeLines = (banner: Element) => Array.from(banner.children, (line) => line.textContent);
/** What an element shows on screen, without its words for screen readers only. */
function seenText(element: Element): string {
  const shown = element.cloneNode(true) as Element;
  for (const hidden of shown.querySelectorAll(".visually-hidden")) hidden.remove();
  return shown.textContent ?? "";
}
const text = (container: HTMLElement, selector: string) =>
  query(container, selector)?.textContent ?? undefined;
/** An itinerary label's lines: the title, then the trip's place, mode and the running total. */
const labelLines = (container: HTMLElement, selector: string) =>
  [...query(container, selector).children].map((line) => line.textContent);
const button = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;

async function click(element: Element | undefined) {
  if (element === undefined) throw new Error("nothing to click");
  await act(async () => (element as HTMLElement).click());
}

async function type(input: HTMLInputElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value");
  await act(async () => {
    setValue?.set?.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
}

async function guess(container: HTMLElement, name: string) {
  await type(query<HTMLInputElement>(container, "#guess-input"), name);
  await click(query(container, '.guess-input button[type="submit"]'));
}

/** The summary's rows, each field by its class; a field a trip doesn't have is undefined. */
const summaryRows = (container: HTMLElement) =>
  [...container.querySelectorAll(".itinerary-summary-trip")].map((row) => {
    const field = (name: string) => {
      const element = row.querySelector(`.itinerary-summary-${name}`);
      return element === null ? undefined : seenText(element);
    };
    return {
      pair: field("pair"),
      mode: field("mode"),
      outcome: field("outcome"),
      time: field("time"),
      score: field("score"),
    };
  });

/** The footer right under the summary's trips: each total's name and value. */
const summaryTotals = (container: HTMLElement) =>
  [
    ...query(container, ".itinerary-summary-trips + .itinerary-summary-totals").querySelectorAll(
      "dt",
    ),
  ].map((term) => [seenText(term), term.nextElementSibling && seenText(term.nextElementSibling)]);

/** A finished trip keeps the board up for a moment before the result view opens. */

/** The mode each element's colour stands for. */
const colouredModes = (container: HTMLElement, selector: string) =>
  [...container.querySelectorAll(selector)].map((element) => element.getAttribute("data-mode"));

const trip = (start: string, destination: string, mode: LinkedTrip["mode"]): LinkedTrip => ({
  start,
  destination,
  mode,
});
// Nynäshamn → Salem and Haninge → Trosa are both at distance 1.
const nynashamnSalem = trip("0192", "0128", { kind: "standard" });
const haningeTrosa = trip("0136", "0488", { kind: "timed", thinkingTime: 10 });
const trosaHaninge = trip("0488", "0136", { kind: "tie-breaker" });
const fridayLink = itineraryLinkPath(0, "Fredagsresan", [
  nynashamnSalem,
  haningeTrosa,
  trosaHaninge,
]);

describe("an itinerary from its link", () => {
  test("a trip's card loads its board behind Starta, which waits for the map; the trip starts at the reveal", async () => {
    const storage = memoryStorage();
    const written: string[] = [];
    const recording: KeyValueStorage = {
      ...storage,
      setItem: (key, value) => {
        written.push(value);
        storage.setItem(key, value);
      },
    };
    const drawMaps = holdMaps();
    const container = await mountApp(
      itineraryLinkPath(0, "Fredagsresan", [haningeTrosa, nynashamnSalem]),
      recording,
    );
    await click(button(container, "Starta resplanen"));

    const starta = query(container, ".start-gate-button");
    expect(starta.getAttribute("aria-disabled")).toBe("true");
    expect(query(container, ".play-screen").hasAttribute("inert")).toBe(true);
    expect(dom.window.document.body.outerHTML).not.toMatch(/Haninge|Trosa/);
    clockTime += 20_000;
    await click(starta);
    expect(container.querySelector("#trip-heading")).toBeNull();
    await drawMaps();
    expect(starta.hasAttribute("aria-disabled")).toBe(false);
    expect(written.join()).not.toContain("startedAt");

    clockTime += 3_000;
    await click(starta);
    expect(text(container, "#trip-heading")).toBe("Från: Haninge Till: Trosa");
    expect(text(container, '.thinking-time [role="timer"]')).toBe("10");
    expect(written.at(-1)).toContain(`"startedAt":${clockTime}`);
  });

  test("opens on its intro: the title, its trips as a route with ends hidden, each mode explained once", async () => {
    const container = await mountApp(
      itineraryLinkPath(0, "Fredagsresan", [
        nynashamnSalem,
        haningeTrosa,
        trosaHaninge,
        trosaHaninge,
      ]),
    );

    expect(text(container, "#itinerary-intro-heading")).toBe("Fredagsresan");
    expect(text(container, ".itinerary-intro-eyebrow")).toBe("Resplan · 4 resor");
    const stops = [...container.querySelectorAll(".itinerary-route li")];
    expect(
      stops.map((stop) => [
        stop.querySelector(".itinerary-stop-number")?.textContent,
        stop.querySelector(".itinerary-stop-mode")?.textContent,
        stop.querySelector(".itinerary-stop-ends")?.textContent,
      ]),
    ).toEqual([
      ["1", "Standard", "? → ?"],
      ["2", "Tidspress · 10 s", "? → ?"],
      ["3", "Tidtagning", "? → ?"],
      ["4", "Tidtagning", "? → ?"],
    ]);
    const legend = [...container.querySelectorAll(".itinerary-legend > div")].map((entry) => [
      entry.querySelector("dt")?.textContent,
      entry.querySelector("dd")?.textContent,
    ]);
    expect(legend).toEqual([
      ["Standard", "Som dagens resa: gissningarna räcker till avståndet och lite till."],
      [
        "Tidspress",
        "Varje gissning måste göras inom betänketiden. Varje gång tiden går ut kostar en poäng.",
      ],
      ["Tidtagning", "Tiden tas. Vid lika poäng vinner den snabbaste."],
    ]);
    expect(colouredModes(container, ".itinerary-stop-number")).toEqual([
      "standard",
      "timed",
      "tie-breaker",
      "tie-breaker",
    ]);
    expect(colouredModes(container, ".itinerary-legend > div")).toEqual([
      "standard",
      "timed",
      "tie-breaker",
    ]);
    expect(text(container, ".itinerary-intro-score")).toBe(
      `Lägre poäng är bättre. En perfekt resa ger −1 poäng; varje extra gissning, ledtråd och ⏱ kostar 1. ${LOSS_SCORE_EXPLANATION}${LOSS_SCORE_EXAMPLE}`,
    );
    expect(text(container, ".itinerary-intro-score em")).toBe("perfekt");
    expect(container.textContent).not.toContain("Nynäshamn");
    expect(container.querySelector("#guess-input")).toBeNull();
    expect(dom.window.document.activeElement).toBe(button(container, "Starta resplanen") ?? null);
  });

  test("without a title the intro is headed Resplan", async () => {
    const container = await mountApp(itineraryLinkPath(0, "", [nynashamnSalem, haningeTrosa]));
    expect(text(container, "#itinerary-intro-heading")).toBe("Resplan");
    expect(text(container, ".itinerary-intro-eyebrow")).toBe("Resplan · 2 resor");
  });

  test("the intro's Kopiera länk, left of Starta resplanen, copies the itinerary's link", async () => {
    const container = await mountApp(fridayLink);
    const actions = [...container.querySelectorAll(".itinerary-intro-actions button")];
    expect(actions.map((action) => action.textContent)).toEqual([
      "Kopiera länk",
      "Starta resplanen",
    ]);

    await click(button(container, "Kopiera länk"));
    expect(copied).toEqual([`https://akle.grehn.net${fridayLink}`]);
    expect(text(container, ".copy-link-toast")).toBe("Kopierat!");
    expect(text(container, "#itinerary-intro-heading")).toBe("Fredagsresan");
  });

  test("a failed copy on the intro shows the link to copy by hand, until it's closed", async () => {
    const container = await mountApp(fridayLink);
    const clipboard = globalThis.navigator.clipboard;
    Object.defineProperty(globalThis.navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
    try {
      await click(button(container, "Kopiera länk"));
    } finally {
      Object.defineProperty(globalThis.navigator, "clipboard", {
        configurable: true,
        value: clipboard,
      });
    }

    const field = query<HTMLInputElement>(container, ".copy-link-fallback input");
    expect(field.value).toBe(`https://akle.grehn.net${fridayLink}`);
    expect(dom.window.document.activeElement).toBe(field);
    await click(query(container, '.copy-link-fallback button[aria-label="Stäng"]'));
    expect(container.querySelector(".copy-link-fallback")).toBeNull();
  });

  test("plays through each trip, a card only before one on the clock, to a total score", async () => {
    const container = await mountApp(fridayLink);
    await click(button(container, "Starta resplanen"));

    // Trip 1: off the clock, so straight on the board under Standard, ready for a guess.
    expect(container.querySelector(".start-gate")).toBeNull();
    expect(labelLines(container, ".trip-number")).toEqual([
      "Fredagsresan",
      "Resa 1 av 3 · Standard · 0 vunna · Totalt 0 poäng",
    ]);
    expect(text(container, "#trip-heading")).toContain("Nynäshamn");
    expect(dom.window.document.activeElement?.id).toBe("guess-input");
    expect(container.querySelector(".thinking-time")).toBeNull();
    // No way past a trip being played but to finish it.
    expect(button(container, "Nästa resa")).toBeUndefined();
    await guess(container, "Haninge");
    await settle();

    // Trip end: the result with the shortest route, the trip's score and the running total.
    expect(text(container, "#result-heading")).toBe("Perfekt!");
    expect(container.textContent).toContain("Kortaste rutt");
    expect(text(container, ".result-score")).toBe("−1 poäng");
    expect(text(container, ".result-score-detail")).toBe("+0 (Perfekt)");
    expect(text(container, ".itinerary-progress .tooltip")).toBe("Totalt −1 poäng");
    expect(labelLines(container, ".trip-number")).toEqual([
      "Fredagsresan",
      "Resa 1 av 3 · Standard · 1 vunnen · Totalt −1 poäng",
    ]);
    expect(container.querySelector(".share-button")).toBeNull();
    expect(query(container, ".result-view .itinerary-next").textContent).toBe("Nästa resa");
    await click(button(container, "Nästa resa"));

    // Trip 2: Tidspress, on its card until Starta, its thinking time running from then.
    expect(labelLines(container, ".start-gate .trip-number")).toEqual([
      "Fredagsresan",
      "Resa 2 av 3 · Tidspress · 10 s · 1 vunnen · Totalt −1 poäng",
    ]);
    expect(container.textContent).not.toContain("Trosa");
    expect(container.textContent).toContain("Tiden går även om du lämnar sidan.");
    expect(colouredModes(container, ".start-gate-rules")).toEqual(["timed"]);
    expect(colouredModes(container, ".itinerary-progress .mode-name")).toEqual(["timed"]);
    expect(text(container, ".start-gate-rules")).toBe(
      "Varje gissning måste göras inom betänketiden. Varje gång tiden går ut kostar en poäng.",
    );
    // Its trips are played in order, once: no way back to setup.
    expect(container.querySelector(".start-gate a")).toBeNull();
    await click(button(container, "Starta"));
    expect(container.querySelector(".thinking-time")).not.toBeNull();
    // 25 s on one guess: two timeouts, so Perfect (−1) and 2 ⏱ = 1.
    clockTime += 25_000;
    await guess(container, "Salem");
    await settle();
    expect(text(container, ".result-score")).toBe("1 poäng");
    expect(seenText(query(container, ".result-score-detail"))).toBe("+0 (Perfekt, 2 ⏱)");
    expect(text(container, ".itinerary-progress .tooltip")).toBe("Totalt 0 poäng");
    await click(button(container, "Nästa resa"));

    // Trip 3: Tidtagning, its clock on the board, given up after a wrong guess: 1 − 1 + 3·1.
    expect(labelLines(container, ".start-gate .trip-number")).toEqual([
      "Fredagsresan",
      "Resa 3 av 3 · Tidtagning · 2 vunna · Totalt 0 poäng",
    ]);
    expect(text(container, ".start-gate-rules")).toBe(
      "Tiden tas. Vid lika poäng vinner den snabbaste.",
    );
    await click(button(container, "Starta"));
    expect(container.querySelector(".trip-clock")).not.toBeNull();
    expect(query<HTMLButtonElement>(container, ".give-up-button").disabled).toBe(false);
    await guess(container, "Nynäshamn");
    await click(query(container, ".give-up-button"));
    await click(query(container, "dialog.give-up-dialog .give-up-confirm"));
    await settle();
    expect(text(container, "#result-heading")).toBe("Gav upp");
    expect(text(container, ".result-score")).toBe("3 poäng");
    expect(text(container, ".result-score-detail")).toBe("Gav upp (1 ifrån)");
    expect(text(container, ".itinerary-progress .tooltip")).toBe("Totalt 3 poäng");
    expect(container.querySelector(".share-button")).toBeNull();
    expect(button(container, "Nästa resa")).toBeUndefined();
    await click(button(container, "Visa sammanfattning →"));

    // The summary: the title, then a row per trip with all it has.
    expect(text(container, "#itinerary-summary-heading")).toBe("Fredagsresan");
    expect(text(container, ".itinerary-summary-subtitle")).toBe("Sammanfattning");
    expect(colouredModes(container, ".itinerary-summary-trip")).toEqual([
      "standard",
      "timed",
      "tie-breaker",
    ]);
    expect(summaryRows(container)).toEqual([
      {
        pair: "Nynäshamn → Salem",
        mode: "Standard",
        outcome: "+0 (Perfekt)",
        time: undefined,
        score: "−1 poäng",
      },
      {
        pair: "Haninge → Trosa",
        mode: "Tidspress · 10 s",
        outcome: "+0 (Perfekt, 2 ⏱)",
        time: undefined,
        score: "1 poäng",
      },
      {
        pair: "Trosa → Haninge",
        mode: "Tidtagning",
        outcome: "Gav upp (1 ifrån)",
        time: "5:00,0",
        score: "3 poäng",
      },
    ]);
    // Two of three trips won; the lost tie-breaker trip counts as 5 minutes, and no counts line.
    expect(text(container, ".itinerary-summary-headline")).toBe("2 av 3 vunna");
    expect(summaryTotals(container)).toEqual([
      ["Totalt", "3 poäng"],
      ["Total tid", "5:00,0"],
    ]);
    expect(container.querySelector(".itinerary-summary-counts")).toBeNull();
    expect(container.querySelectorAll(".itinerary-summary-time .tooltip")).toHaveLength(1);
    expect(button(container, "Nästa resa")).toBeUndefined();
    expect(button(container, "Spela igen")).toBeUndefined();

    await click(query(container, ".itinerary-summary .share-button"));
    expect(copied).toEqual([
      [
        "#åkle Resplan · Fredagsresan · 3 resor",
        "2 av 3 vunna · Totalt 3 poäng",
        "1. Standard · +0 (Perfekt) · −1 poäng",
        "2. Tidspress · 10 s · +0 (Perfekt, 2 ⏱) · 1 poäng",
        "3. Tidtagning · Gav upp (1 ifrån) · 3 poäng",
        `https://akle.grehn.net${fridayLink}`,
      ].join("\n"),
    ]);
  });

  test("Ge upp works from the start of a trip, before any guess", async () => {
    const container = await mountApp(fridayLink);
    await click(button(container, "Starta resplanen"));

    const giveUp = query<HTMLButtonElement>(container, ".give-up-button");
    expect(giveUp.disabled).toBe(false);
    await click(giveUp);
    await click(query(container, "dialog.give-up-dialog .give-up-confirm"));
    await settle();
    expect(text(container, "#result-heading")).toBe("Gav upp");
    expect(text(container, ".result-score")).toBe("3 poäng");
    expect(text(container, ".result-score-detail")).toBe("Gav upp (1 ifrån)");
    expect(text(container, ".itinerary-progress .tooltip")).toBe("Totalt 3 poäng");
    expect(button(container, "Nästa resa")).toBeDefined();
  });

  test("shows each won tie-breaker trip's time, sums it, and shares it all", async () => {
    const link = itineraryLinkPath(0, "", [trosaHaninge, nynashamnSalem]);
    const container = await mountApp(link);
    await click(button(container, "Starta resplanen"));
    // Untitled, it's named Resplan as on its intro.
    expect(labelLines(container, ".start-gate .trip-number")).toEqual([
      "Resplan",
      "Resa 1 av 2 · Tidtagning · 0 vunna · Totalt 0 poäng",
    ]);
    await click(button(container, "Starta"));
    clockTime += 12_340;
    await guess(container, "Salem");
    await settle();
    await click(button(container, "Nästa resa"));
    // Off the clock: Nästa resa puts it straight on the board.
    expect(container.querySelector(".start-gate")).toBeNull();
    expect(text(container, "#trip-heading")).toContain("Nynäshamn");
    expect(dom.window.document.activeElement?.id).toBe("guess-input");
    await click(query(container, ".hint-button"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Visa sammanfattning →"));

    expect(text(container, "#itinerary-summary-heading")).toBe("Resplan");
    expect(
      summaryRows(container).map(({ outcome, time, score }) => ({
        outcome,
        time,
        score,
      })),
    ).toEqual([
      { outcome: "+0 (Perfekt)", time: "0:12,3", score: "−1 poäng" },
      { outcome: "+0 (1 ledtråd)", time: undefined, score: "1 poäng" },
    ]);
    expect(text(container, ".itinerary-summary-headline")).toBe("2 av 2 vunna");
    expect(summaryTotals(container)).toEqual([
      ["Totalt", "0 poäng"],
      ["Total tid", "0:12,3"],
    ]);
    expect(container.querySelector(".itinerary-summary-counts")).toBeNull();
    expect(container.querySelector(".itinerary-summary-time .tooltip")).toBeNull();

    await click(query(container, ".itinerary-summary .share-button"));
    expect(copied).toEqual([
      [
        "#åkle Resplan · 2 resor",
        "2 av 2 vunna · Totalt 0 poäng · 1 i Tidtagning",
        "1. Tidtagning · +0 (Perfekt) · −1 poäng · 0:12,3",
        "2. Standard · +0 (1 ledtråd) · 1 poäng",
        `https://akle.grehn.net${link}`,
      ].join("\n"),
    ]);
  });

  test("the summary has no Total tid without a tie-breaker trip, and leads to today's trip and free play", async () => {
    const container = await mountApp(itineraryLinkPath(0, "", [nynashamnSalem, haningeTrosa]));
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await click(button(container, "Starta"));
    await guess(container, "Salem");
    await settle();
    await click(button(container, "Visa sammanfattning →"));

    expect(summaryTotals(container)).toEqual([["Totalt", "−2 poäng"]]);
    expect(container.textContent).not.toContain("Total tid");
    // Dela resultat first, as the primary, then the ways on stacked in a Vidare group below it.
    const share = query(container, ".itinerary-summary .share-button");
    expect(share.classList.contains("primary-button")).toBe(true);
    const onward = query(container, '.itinerary-summary nav[aria-label="Vidare"]');
    expect(onward.classList.contains("button-group")).toBe(true);
    expect(
      share.compareDocumentPosition(onward) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect([...onward.children].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Bygg en resplan", "/resplan"],
      ["Dagens resa", "/"],
      ["Fri resa", "/fri"],
    ]);
    expect(onward.querySelector(".primary-link")).toBeNull();

    // Within the app, without loading the page again.
    await click(onward.firstElementChild ?? undefined);
    expect(dom.window.location.pathname).toBe("/resplan");
    expect(text(container, "#itinerary-heading")).toBe("Bygg en resplan");
  });

  test("the label's total and the summary's scores explain the score when focused", async () => {
    const scoreExplanation =
      "Lägre poäng är bättre. En perfekt resa ger −1 poäng; varje extra gissning, ledtråd och ⏱ kostar 1.";
    /** What focusing the score `trigger` shows, then hides on Escape. */
    async function explanationOn(trigger: HTMLButtonElement | undefined) {
      if (trigger === undefined) return undefined;
      await act(async () => trigger.focus());
      const shown = container.querySelector('[role="tooltip"]');
      const describes = trigger.getAttribute("aria-describedby") === shown?.id;
      await act(async () => {
        trigger.dispatchEvent(
          new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
      });
      expect(container.querySelector('[role="tooltip"]')).toBeNull();
      return describes ? shown?.textContent : undefined;
    }
    const container = await mountApp(itineraryLinkPath(0, "", [nynashamnSalem, haningeTrosa]));
    await click(button(container, "Starta resplanen"));

    expect(await explanationOn(button(container, "Totalt 0 poäng"))).toBe(scoreExplanation);
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await click(button(container, "Starta"));
    await guess(container, "Salem");
    await settle();
    await click(button(container, "Visa sammanfattning →"));

    const summaryScores = [
      ...container.querySelectorAll<HTMLButtonElement>(".itinerary-summary button"),
    ].filter((trigger) => trigger.textContent?.includes("poäng"));
    expect(summaryScores.map((trigger) => trigger.textContent)).toEqual([
      "−1 poäng",
      "−1 poäng",
      "−2 poäng",
    ]);
    for (const trigger of summaryScores) {
      expect(await explanationOn(trigger)).toBe(scoreExplanation);
    }
  });

  test("offers no retry: a finished trip's result has no way to play it again", async () => {
    const container = await mountApp(fridayLink);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    const labels = [...container.querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(labels).not.toContain("Starta");
    expect(labels).not.toContain("Slumpa ny resa");
    expect(container.querySelector("#guess-input")).toBeNull();
  });

  test("leaves trips' saves, streak, stats and history untouched", async () => {
    const { storage, writes } = dailyProgress();
    const container = await mountApp(
      itineraryLinkPath(0, "", [nynashamnSalem, haningeTrosa]),
      storage,
    );
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await click(button(container, "Starta"));
    await guess(container, "Salem");
    await settle();
    await click(button(container, "Visa sammanfattning →"));

    // Only the itinerary's save is written.
    expect(new Set(writes)).toEqual(new Set(["akle:itineraries"]));
    expect(storage.getItem("akle:free-play-trips")).toBe("stored trips");
  });
});

/** Leaves the page and opens `path` again on the same storage, as a reload does. */
async function reopen(path: string, storage: KeyValueStorage) {
  if (mounted) {
    const { root, container } = mounted;
    act(() => root.unmount());
    container.remove();
    mounted = undefined;
  }
  return mountApp(path, storage);
}

/** The board's guesses as shown, each its color square and name. */
const guessNames = (container: HTMLElement) =>
  [...container.querySelectorAll('ol[aria-label="Gissningar"] li span[aria-hidden="true"]')].map(
    (span) => span.textContent,
  );

describe("resuming an itinerary", () => {
  test("a reload mid-itinerary returns to its trip, with past results and the trip's guesses", async () => {
    const storage = memoryStorage();
    let container = await mountApp(fridayLink, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await click(button(container, "Starta"));
    await guess(container, "Nynäshamn");

    container = await reopen(fridayLink, storage);
    expect(labelLines(container, ".trip-number")).toEqual([
      "Fredagsresan",
      "Resa 2 av 3 · Tidspress · 10 s · 1 vunnen · Totalt −1 poäng",
    ]);
    expect(text(container, "#trip-heading")).toContain("Haninge");
    expect(guessNames(container)).toEqual(["1. Nynäshamn 🟧"]);
    await guess(container, "Salem");
    await settle();
    // The first trip's −1 is still in the total: +1 for the wrong guess.
    expect(text(container, ".result-score")).toBe("1 poäng");
    expect(text(container, ".result-score-detail")).toBe("+1");
    expect(text(container, ".itinerary-progress .tooltip")).toBe("Totalt 0 poäng");
  });

  test("a reload on a trip's card returns to the card", async () => {
    const storage = memoryStorage();
    let container = await mountApp(fridayLink, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    container = await reopen(fridayLink, storage);
    expect(labelLines(container, ".start-gate .trip-number")).toEqual([
      "Fredagsresan",
      "Resa 2 av 3 · Tidspress · 10 s · 1 vunnen · Totalt −1 poäng",
    ]);
    expect(button(container, "Starta resplanen")).toBeUndefined();
  });

  test("its exact link, once finished, shows the summary and share text again, with no replay", async () => {
    const storage = memoryStorage();
    const link = itineraryLinkPath(0, "Kort", [nynashamnSalem, haningeTrosa]);
    let container = await mountApp(link, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await click(button(container, "Starta"));
    await guess(container, "Salem");
    await settle();
    await click(button(container, "Visa sammanfattning →"));

    container = await reopen(link, storage);
    expect(text(container, "#itinerary-summary-heading")).toBe("Kort");
    expect(summaryTotals(container)).toEqual([["Totalt", "−2 poäng"]]);
    expect(button(container, "Starta resplanen")).toBeUndefined();
    expect(button(container, "Starta")).toBeUndefined();
    await click(query(container, ".itinerary-summary .share-button"));
    expect(copied[0]?.split("\n")[0]).toBe("#åkle Resplan · Kort · 2 resor");
  });

  test("beginning another itinerary never resets one already begun", async () => {
    const storage = memoryStorage();
    let container = await mountApp(fridayLink, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Trosa");

    // Opened, not begun: it gets no save, so it opens on its intro again.
    const other = itineraryLinkPath(0, "Lördag", [haningeTrosa, nynashamnSalem]);
    container = await reopen(other, storage);
    expect(button(container, "Starta resplanen")).toBeDefined();
    container = await reopen(other, storage);
    expect(button(container, "Starta resplanen")).toBeDefined();

    // Begun: each keeps its own save, and the first goes on where it was.
    await click(button(container, "Starta resplanen"));
    container = await reopen(fridayLink, storage);
    expect(guessNames(container)).toEqual(["1. Trosa 🟧"]);
    container = await reopen(other, storage);
    expect(labelLines(container, ".start-gate .trip-number")).toEqual([
      "Lördag",
      "Resa 1 av 2 · Tidspress · 10 s · 0 vunna · Totalt 0 poäng",
    ]);
  });

  test("a finished itinerary's link reopens its summary after another is played", async () => {
    const storage = memoryStorage();
    const link = itineraryLinkPath(0, "Kort", [nynashamnSalem, haningeTrosa]);
    let container = await mountApp(link, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await click(button(container, "Starta"));
    await guess(container, "Salem");
    await settle();
    await click(button(container, "Visa sammanfattning →"));

    container = await reopen(fridayLink, storage);
    await click(button(container, "Starta resplanen"));
    container = await reopen(link, storage);
    expect(text(container, "#itinerary-summary-heading")).toBe("Kort");
    expect(button(container, "Starta resplanen")).toBeUndefined();
  });

  test("a free-play trip never touches itineraries' saves", async () => {
    const storage = memoryStorage();
    let container = await mountApp(fridayLink, storage);
    await click(button(container, "Starta resplanen"));
    const stored = storage.getItem("akle:itineraries");

    container = await reopen(tripLinkPath(0, nynashamnSalem), storage);
    await guess(container, "Haninge");
    await settle();
    expect(text(container, "#result-heading")).toBe("Perfekt!");
    expect(storage.getItem("akle:itineraries")).toBe(stored);
  });

  test("a tie-breaker trip's time runs on while the page is closed", async () => {
    const storage = memoryStorage();
    const link = itineraryLinkPath(0, "", [trosaHaninge, nynashamnSalem]);
    let container = await mountApp(link, storage);
    await click(button(container, "Starta resplanen"));
    await click(button(container, "Starta"));
    clockTime += 2_000;

    container = await reopen(link, storage);
    clockTime += 60_000;
    await guess(container, "Salem");
    await settle();
    expect(text(container, ".result-time")).toBe("Tid 1:02,0");
  });

  test("every thinking time that ran out while away counts as a timeout", async () => {
    const storage = memoryStorage();
    const link = itineraryLinkPath(0, "", [haningeTrosa, nynashamnSalem]);
    let container = await mountApp(link, storage);
    await click(button(container, "Starta resplanen"));
    await click(button(container, "Starta"));

    container = await reopen(link, storage);
    // Away for 15 minutes: 90 thinking times of 10 s, uncapped.
    clockTime += 900_000;
    await guess(container, "Salem");
    await settle();
    expect(text(container, ".result-score")).toBe("89 poäng");
    expect(seenText(query(container, ".result-score-detail"))).toBe("+0 (Perfekt, 90 ⏱)");
  });
});

describe("a trip going on the board", () => {
  const focusedId = () => dom.window.document.activeElement?.id;
  const untimedLink = itineraryLinkPath(0, "", [
    nynashamnSalem,
    trip("0136", "0488", { kind: "unlimited" }),
  ]);

  test("Starta resplanen and Nästa resa onto an untimed trip scroll to the top and focus its input", async () => {
    const container = await mountApp(untimedLink);
    await click(button(container, "Starta resplanen"));
    expect(focusedId()).toBe("guess-input");
    expect(scrolls).toEqual([[0, 0]]);
    await guess(container, "Haninge");
    await settle();

    (dom.window.document.activeElement as HTMLElement | null)?.blur();
    scrolls.length = 0;
    await click(button(container, "Nästa resa"));
    expect(focusedId()).toBe("guess-input");
    expect(scrolls).toEqual([[0, 0]]);
  });

  test("a reload onto a trip leaves focus and scroll alone, but the banner's Fortsätt focuses it", async () => {
    const storage = memoryStorage();
    let container = await mountApp(untimedLink, storage);
    await click(button(container, "Starta resplanen"));
    (dom.window.document.activeElement as HTMLElement | null)?.blur();
    scrolls.length = 0;

    container = await reopen(untimedLink, storage);
    expect(text(container, "#trip-heading")).toContain("Nynäshamn");
    expect(dom.window.document.activeElement).toBe(dom.window.document.body);
    expect(scrolls).toEqual([]);

    container = await reopen("/resplan", storage);
    await click(query(container, ".itinerary-resume"));
    expect(text(container, "#trip-heading")).toContain("Nynäshamn");
    expect(focusedId()).toBe("guess-input");
    expect(scrolls).toEqual([[0, 0]]);
  });
});

describe("the builder's banner", () => {
  const banner = (container: HTMLElement) =>
    query<HTMLAnchorElement>(container, ".itinerary-resume");

  test("links back to an unfinished itinerary, naming its title and trip", async () => {
    const storage = memoryStorage();
    let container = await mountApp(fridayLink, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));

    container = await reopen("/resplan", storage);
    expect(banner(container).textContent).toBe(
      "Oavslutad resplan Fredagsresan · resa 2 av 3 Fortsätt",
    );
    expect(banner(container).getAttribute("href")).toBe(fridayLink);
    expect(resumeLines(banner(container))).toEqual([
      "Oavslutad resplan",
      "Fredagsresan · resa 2 av 3",
      "Fortsätt",
    ]);
    // Above the heading, so it's the first thing in the builder and in its tab order.
    expect(query(container, ".itinerary-builder").firstElementChild).toBe(banner(container));
    await click(banner(container));
    expect(dom.window.location.pathname + dom.window.location.search).toBe(fridayLink);
    expect(labelLines(container, ".start-gate .trip-number")).toEqual([
      "Fredagsresan",
      "Resa 2 av 3 · Tidspress · 10 s · 1 vunnen · Totalt −1 poäng",
    ]);
  });

  test("at a trip's result, before Nästa resa, names the next trip", async () => {
    const storage = memoryStorage();
    let container = await mountApp(fridayLink, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    expect(button(container, "Nästa resa")).toBeDefined();

    container = await reopen("/resplan", storage);
    expect(banner(container).textContent).toBe(
      "Oavslutad resplan Fredagsresan · resa 2 av 3 Fortsätt",
    );
  });

  test("names an untitled itinerary by its trip alone", async () => {
    const storage = memoryStorage();
    const link = itineraryLinkPath(0, "", [nynashamnSalem, haningeTrosa]);
    let container = await mountApp(link, storage);
    await click(button(container, "Starta resplanen"));
    container = await reopen("/resplan", storage);
    expect(banner(container).textContent).toBe("Oavslutad resplan resa 1 av 2 Fortsätt");
  });

  test("is not there without an unfinished itinerary", async () => {
    const storage = memoryStorage();
    let container = await mountApp("/resplan", storage);
    expect(banner(container)).toBeNull();

    const link = itineraryLinkPath(0, "", [nynashamnSalem, haningeTrosa]);
    container = await reopen(link, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await click(button(container, "Starta"));
    await guess(container, "Salem");
    await settle();
    await click(button(container, "Visa sammanfattning →"));
    container = await reopen("/resplan", storage);
    expect(banner(container)).toBeNull();
  });

  test("is only for the most recently played itinerary, never an older unfinished one", async () => {
    const storage = memoryStorage();
    let container = await mountApp(fridayLink, storage);
    await click(button(container, "Starta resplanen"));

    // A shorter itinerary played to its end after it.
    const link = itineraryLinkPath(0, "", [nynashamnSalem, nynashamnSalem]);
    container = await reopen(link, storage);
    await click(button(container, "Starta resplanen"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Nästa resa"));
    await guess(container, "Haninge");
    await settle();
    await click(button(container, "Visa sammanfattning →"));
    container = await reopen("/resplan", storage);
    expect(banner(container)).toBeNull();

    // Opening the unfinished one makes it the most recently played again.
    container = await reopen(fridayLink, storage);
    container = await reopen("/resplan", storage);
    expect(banner(container).textContent).toBe(
      "Oavslutad resplan Fredagsresan · resa 1 av 3 Fortsätt",
    );
  });
});

describe("an invalid itinerary link", () => {
  const page = (title: string | undefined, payload: string) => {
    const params = new URLSearchParams();
    if (title !== undefined) params.set("namn", title);
    params.set("r", payload);
    return `/resplan?${params}`;
  };
  const packed = (versionOrdinal: number, ...trips: LinkedTrip[]) =>
    encodeLinkPayload({ versionOrdinal, trips });

  test.each([
    ["a bad checksum", page(undefined, `${packed(0, nynashamnSalem, haningeTrosa).slice(0, -1)}A`)],
    [
      "an unknown format version",
      page(undefined, `I${packed(0, nynashamnSalem, haningeTrosa).slice(1)}`),
    ],
    ["one trip", page(undefined, packed(0, nynashamnSalem))],
    ["an ordinal no started version has", page(undefined, packed(1, nynashamnSalem, haningeTrosa))],
    [
      "an unknown code",
      page(undefined, packed(0, nynashamnSalem, trip("0192", "0999", { kind: "standard" }))),
    ],
    ["a title over 40 characters", page("x".repeat(41), packed(0, nynashamnSalem, haningeTrosa))],
  ])("with %s shows the error screen, naming no trip", async (_, path) => {
    const container = await mountApp(path);
    expect(text(container, "#free-play-error-heading")).toBe("Länken fungerar inte");
    expect(text(container, ".free-play-error p")).toBe(
      "Länken till resplanen är trasig eller ogiltig.",
    );
    const actions = query(container, '.free-play-error nav[aria-label="Vidare"]');
    expect(actions.classList.contains("button-group")).toBe(true);
    expect([...actions.children].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Bygg en resplan", "/resplan"],
      ["Dagens resa", "/"],
      ["Fri resa", "/fri"],
    ]);
    expect(actions.firstElementChild?.classList.contains("primary-link")).toBe(true);
    expect(button(container, "Starta resplanen")).toBeUndefined();

    // Within the app, without loading the page again.
    await click(actions.firstElementChild ?? undefined);
    expect(dom.window.location.pathname).toBe("/resplan");
    expect(text(container, "#itinerary-heading")).toBe("Bygg en resplan");
  });

  test.each([
    [
      "the same start and destination",
      trip("0128", "0128", { kind: "standard" }),
      "Salem",
      "Salem",
    ],
    ["neighbors", trip("0128", "0488", { kind: "unlimited" }), "Salem", "Trosa"],
  ])("with %s names the trip", async (_, bad, start, destination) => {
    const container = await mountApp(page("Fredag", packed(0, nynashamnSalem, bad)));
    expect(text(container, ".free-play-error p")).toBe(
      `Resan från ${start} till ${destination} i länken kan inte spelas.`,
    );
  });
});

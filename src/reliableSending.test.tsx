import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { ResultItem } from "./api/contract";
import { type DailyTripLoad, loadDailyTrip } from "./daily/loadDailyTrip";
import type { ApiFetch } from "./globalStats/apiClient";
import type { SweepLocks } from "./globalStats/resultSender";
import { saveGame } from "./progress/savedGame";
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

/** How the stub answers one `POST /api/results`: pass it to the server, or fail. */
type Sending = "server" | "network-error" | number | { status: number; retryAfter: number };

/**
 * A `fetch` whose pool reads reach the server and whose sends answer as `sending` says, which
 * tests change between steps. It counts the items each send carried.
 */
function stubFetch(server: Server, initially: Sending = "server") {
  const stub = {
    sending: initially as Sending,
    pools: "server" as "server" | "network-error",
    sends: [] as ResultItem[][],
    fetch: (async (path, init) => {
      if (path === "/api/results") {
        stub.sends.push(JSON.parse(String(init?.body)).items);
        const sending = stub.sending;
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
      fetch={fetch}
      globalStatsOpen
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

const markedRow = (panel: HTMLElement) =>
  panel.querySelector('[aria-label="Alla spelares fördelning"] li[aria-current="true"]')
    ?.textContent;

const poolShown = (panel: HTMLElement) =>
  panel.querySelector('[aria-label="Alla spelares fördelning"]') !== null;

const joined = (storage = memoryStorage()) => {
  storage.setItem(PLAYER_KEY, JSON.stringify(PLAYER_ID));
  return storage;
};

async function poolPlayers(server: Server): Promise<number> {
  return (await (await server.get(`/api/daily/${tripNumber}`)).json()).players;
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

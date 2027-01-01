import { afterAll, afterEach } from "bun:test";
import { JSDOM } from "jsdom";
import { act, type ComponentProps, createElement } from "react";
import type { Root } from "react-dom/client";
import type { App } from "../App";
import type { ApiFetch } from "../globalStats/apiClient";
import type { SweepLocks } from "../globalStats/resultSender";
import { type KeyValueStorage, memoryStorage } from "../progress/storage";
import { type api, DEC_20, TEST_SITE, testEnv, testSource } from "../server/testApi";
import { settle } from "./settle";

/** One request as the app made it. Headers are listed as sent, names in lower case. */
export type RecordedRequest = {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
};

type Recorder = {
  requests: RecordedRequest[];
  /** The `Cookie` header's value the browser sends with every request; set by the answers. */
  cookie: string | undefined;
  intercept:
    | ((request: RecordedRequest) => Promise<Response | undefined> | Response | undefined)
    | undefined;
  fetch: ApiFetch;
  /** The requests made, as `METHOD path`. */
  calls(): string[];
};

/**
 * The Worker's real handler in-process, as the app's `fetch`, noting every request. `intercept`
 * may answer one itself, or throw, instead of the server; `cookie` signs the browser in, as logging
 * in through it does.
 */
export function recordingFetch(
  server: ReturnType<typeof api>,
  { cookie }: { cookie?: string } = {},
): Recorder {
  const recorder: Recorder = {
    requests: [],
    cookie,
    intercept: undefined,
    fetch: async (path, init) => {
      const request: RecordedRequest = {
        method: init?.method ?? "GET",
        path,
        headers: Object.fromEntries(new Headers(init?.headers)),
        body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      };
      recorder.requests.push(request);
      const intercepted = await recorder.intercept?.(request);
      if (intercepted) return intercepted;
      const sent = new Request(new URL(path, TEST_SITE), init);
      if (recorder.cookie !== undefined) sent.headers.set("Cookie", recorder.cookie);
      // As browsers add by themselves to anything but a GET.
      if (request.method !== "GET") sent.headers.set("Origin", TEST_SITE);
      const response = await server.worker.fetch(sent, testEnv(server.d1));
      const set = /^([^=]+=([^;]*));/.exec(response.headers.get("Set-Cookie") ?? "");
      if (set) recorder.cookie = set[2] === "" ? undefined : set[1];
      return response;
    },
    calls: () => recorder.requests.map(({ method, path }) => `${method} ${path}`),
  };
  return recorder;
}

/** `navigator.locks` as the tabs of one browser share it: queued, or `ifAvailable`. */
export function sharedLocks(): SweepLocks {
  const queues = new Map<string, Promise<unknown>>();
  return {
    async request(name, options, callback) {
      const held = queues.get(name);
      if (held && options.ifAvailable) return callback(null);
      const run = (held ?? Promise.resolve()).catch(() => {}).then(() => callback({ name }));
      queues.set(name, run);
      try {
        return await run;
      } finally {
        if (queues.get(name) === run) queues.delete(name);
      }
    },
  };
}

/**
 * Sets up a browser page to mount the whole app on, in the test world of `testApi.ts`, cleared
 * away after the file's tests. Call it once, at the file's top level. Each app mounted is a tab.
 */
export async function setUpAppPage() {
  const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
    url: `${TEST_SITE}/`,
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
  const globals = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  Object.assign(globalThis, globals);
  // Imported only now: react-dom checks for a DOM once, when it loads, to pick its event handling.
  const { createRoot } = await import("react-dom/client");
  const { App: TheApp } = await import("../App");
  // Loaded ahead, as `settle` can't see the app load them when they're first shown.
  await Promise.all([
    import("../ui/konto/AccountPage"),
    import("../ui/PrivacyNotice"),
    import("../ui/profil/ProfilePage"),
  ]);
  afterAll(() => {
    for (const name of Object.keys(globals)) Reflect.deleteProperty(globalThis, name);
  });

  let mounted: Root[] = [];
  const closeTabs = () => {
    act(() => {
      for (const root of mounted) root.unmount();
    });
    mounted = [];
    dom.window.document.body.innerHTML = "";
  };
  afterEach(closeTabs);

  /** Opens the app in a new tab, on noon of 2026-12-20 unless told otherwise. */
  async function openTab(
    storage: KeyValueStorage,
    fetch: ApiFetch,
    props: Partial<ComponentProps<typeof App>> = {},
  ): Promise<HTMLElement> {
    const tab = dom.window.document.createElement("div");
    dom.window.document.body.append(tab);
    const root = createRoot(tab);
    mounted.push(root);
    await act(async () =>
      root.render(
        createElement(TheApp, {
          source: testSource(),
          now: () => new Date(DEC_20),
          storage,
          sessionStorage: memoryStorage(),
          path: "/",
          loadMap: () => Promise.resolve(undefined),
          apiFetch: fetch,
          globalStatsOpen: true,
          pacing: { winLingerMs: 0, lossLingerMs: 0, tickMs: 5 },
          ...props,
        }),
      ),
    );
    await settle();
    return tab;
  }

  async function click(element: HTMLElement) {
    await act(async () => {
      element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, button: 0 }));
    });
    await settle();
  }

  /** Guesses the kommuner by name on the board. */
  async function play(tab: HTMLElement, names: string[]) {
    const setValue = Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      "value",
    );
    for (const name of names) {
      const input = tab.querySelector<HTMLInputElement>("#guess-input");
      if (!input) throw new Error("No guess input");
      await act(async () => {
        setValue?.set?.call(input, name);
        input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await act(async () =>
        tab.querySelector<HTMLElement>('.guess-input button[type="submit"]')?.click(),
      );
    }
    await settle();
  }

  /** What the browser does in every other tab when one changes the storage they share. */
  async function tellOtherTabs(key: string) {
    await act(async () =>
      dom.window.dispatchEvent(new dom.window.StorageEvent("storage", { key })),
    );
    await settle();
  }

  async function comeBackOnline() {
    await act(async () => dom.window.dispatchEvent(new dom.window.Event("online")));
    await settle();
  }

  return { dom, openTab, closeTabs, click, play, settle, tellOtherTabs, comeBackOnline };
}

/** The button that says `name`, or has it as its accessible name. */
export function buttonNamed(within: HTMLElement, name: string): HTMLElement {
  const found = [...within.querySelectorAll<HTMLElement>("button")].find(
    (button) => button.textContent?.trim() === name || button.ariaLabel === name,
  );
  if (!found) throw new Error(`No button named ${name}`);
  return found;
}

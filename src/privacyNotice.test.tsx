import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { App } from "./App";
import type { DailyTripSource } from "./daily/loadDailyTrip";
import { memoryStorage } from "./progress/storage";
import { DEC_20, testSource } from "./server/testApi";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
  url: "https://akle.example/",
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
Object.assign(dom.window, { scrollTo() {} });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  IS_REACT_ACT_ENVIRONMENT: true,
});
// Imported only now: react-dom checks for a DOM once, when it loads, to pick its event handling.
const { createRoot } = await import("react-dom/client");
// The page loads this by itself, though not before a test looks for it.
await import("./ui/PrivacyNotice");
afterAll(() => {
  for (const name of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

const neverLoads: DailyTripSource = {
  scheduleConfig: () => new Promise(() => {}),
  scheduleChunk: () => new Promise(() => {}),
  graphVersions: () => new Promise(() => {}),
  graphVersionFiles: () => new Promise(() => {}),
};

let mounted: { root: Root; container: HTMLElement } | undefined;

afterEach(() => {
  if (!mounted) return;
  const { root, container } = mounted;
  act(() => root.unmount());
  container.remove();
  mounted = undefined;
  dom.window.history.replaceState(null, "", "/");
});

async function mountApp(path: string, source: DailyTripSource = neverLoads) {
  dom.window.history.replaceState(null, "", path);
  const container = dom.window.document.createElement("div");
  dom.window.document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  await act(async () =>
    root.render(
      <App
        globalStatsOpen={false}
        source={source}
        now={() => new Date(DEC_20)}
        storage={memoryStorage()}
        sessionStorage={memoryStorage()}
        path={path}
        loadMap={() => Promise.resolve(undefined)}
      />,
    ),
  );
  return container;
}

async function click(element: Element) {
  await act(async () => {
    element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, button: 0 }));
  });
}

function byLabel(container: HTMLElement, label: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (!element) throw new Error(`nothing labelled ${label}`);
  return element;
}

function link(container: HTMLElement, text: string): HTMLAnchorElement {
  const found = [...container.querySelectorAll("a")].find((a) => a.textContent === text);
  if (!found) throw new Error(`no link ${text}`);
  return found;
}

const noticeHeading = (container: HTMLElement) =>
  [...container.querySelectorAll("h2")].find(
    (heading) => heading.textContent === "Integritetspolicy",
  );

describe("finding the privacy notice", () => {
  test.each(["/integritet", "/integritet/", "/integritet.html"])("it is at %p", async (path) => {
    const container = await mountApp(path);

    expect(noticeHeading(container)).toBeDefined();
    expect(container.textContent).not.toContain("Laddar");
  });

  test("the bottom of Så spelar du links to it, and following the link closes the rules", async () => {
    const container = await mountApp("/");
    await click(byLabel(container, "Så spelar du"));
    const rulesLink = link(container, "Integritetspolicy");
    expect(rulesLink.getAttribute("href")).toBe("/integritet");

    await click(rulesLink);

    expect(dom.window.location.pathname).toBe("/integritet");
    expect(noticeHeading(container)).toBeDefined();
    expect(container.querySelector("dialog")).toBeNull();
  });

  test.each(["/fri", "/resplan"])(
    "at %p, with no trip board, a footer at the bottom of the page links to it",
    async (path) => {
      const container = await mountApp(path);
      const footer = container.querySelector("main > footer:last-child");
      const footerLink = footer?.querySelector("a");

      expect(footerLink?.textContent).toBe("Integritetspolicy");
      expect(footerLink?.getAttribute("href")).toBe("/integritet");

      await click(footerLink as HTMLAnchorElement);

      expect(dom.window.location.pathname).toBe("/integritet");
      expect(noticeHeading(container)).toBeDefined();
    },
  );

  test("on a trip board it sits beside Rapportera fel, and the page's footer line is left out", async () => {
    const container = await mountApp("/", testSource());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const credits = container.querySelector("footer.credits");
    const links = [...(credits?.children ?? [])]
      .filter((child) => child.tagName === "A")
      .map((child) => child.textContent);

    expect(links).toEqual(["Rapportera fel", "Integritetspolicy"]);
    expect(container.querySelector(".site-footer")).toBeNull();
    expect(container.querySelectorAll('a[href="/integritet"]')).toHaveLength(1);

    await click(byLabel(container, "Fri resa"));
    expect(container.querySelector(".site-footer a")?.textContent).toBe("Integritetspolicy");
    await click(link(container, "Åkle"));
    expect(container.querySelector(".site-footer")).toBeNull();

    await click(link(container, "Integritetspolicy"));

    expect(dom.window.location.pathname).toBe("/integritet");
    expect(noticeHeading(container)).toBeDefined();
  });

  test("the notice itself has no footer link to itself", async () => {
    const container = await mountApp("/integritet");

    expect(container.querySelector('footer a[href="/integritet"]')).toBeNull();
  });
});

describe("the contact address", () => {
  const button = (container: HTMLElement) =>
    [...container.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === "Visa e-postadress",
    );

  test("is hidden until Visa e-postadress, which gives way to it as a focused mailto link", async () => {
    const container = await mountApp("/integritet");
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(container.textContent).not.toMatch(/[\w.-]+@[\w-]+\.\w+/);

    await click(button(container) as HTMLButtonElement);

    const mailto = container.querySelector<HTMLAnchorElement>('a[href^="mailto:"]');
    expect(mailto?.textContent).toMatch(/^[\w.-]+@[\w-]+(\.[\w-]+)+$/);
    expect(mailto?.getAttribute("href")).toBe(`mailto:${mailto?.textContent}`);
    expect(dom.window.document.activeElement).toBe(mailto);
    expect(button(container)).toBeUndefined();
  });
});

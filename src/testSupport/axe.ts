import { afterAll } from "bun:test";
import { JSDOM } from "jsdom";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** One page for every test file in the run: axe-core stays bound to the one it first loads with. */
let page: JSDOM | undefined;

/**
 * Sets up a page for a test file to check for accessibility faults, cleared away after its tests.
 * Call it once, at the file's top level: `const { seriousViolations } = await setUpAxe();`. For a
 * file that renders with `createRoot`, import `react-dom/client` only after this.
 */
export async function setUpAxe() {
  page ??= new JSDOM(
    '<!doctype html><html lang="sv"><head><title>Åkle</title></head><body></body></html>',
    { pretendToBeVisual: true },
  );
  const dom = page;
  // axe-core reads the page through the globals it finds when it loads.
  Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  const { default: axe } = await import("axe-core");
  afterAll(() => {
    dom.window.document.body.innerHTML = "";
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });

  /** Serious and critical axe violations on the page as it stands. */
  async function seriousViolationsOnPage(): Promise<string[]> {
    const results = await axe.run(dom.window.document.documentElement, {
      // jsdom can't lay out or paint, so contrast is checked by eye.
      rules: { "color-contrast": { enabled: false } },
    });
    return results.violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.html).join(" ")}`);
  }

  /** Serious and critical axe violations on a page made of `body`, as App lays it out. */
  async function seriousViolations(body: ReactNode): Promise<string[]> {
    const header = createElement(
      "header",
      { className: "site-header" },
      createElement("h1", null, "Åkle"),
    );
    dom.window.document.body.innerHTML = renderToStaticMarkup(
      createElement("main", null, header, body),
    );
    return seriousViolationsOnPage();
  }

  return { dom, seriousViolations, seriousViolationsOnPage };
}

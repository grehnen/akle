import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import { JoinCard } from "./JoinCard";

const dom = new JSDOM('<!doctype html><html lang="sv"><body></body></html>', {
  url: "https://akle.example/",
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

let mounted: Root | undefined;
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = undefined;
  document.body.innerHTML = "";
});

function mountCard(shows: "Global statistik" | "Topplistan") {
  const container = document.createElement("div");
  document.body.append(container);
  mounted = createRoot(container);
  act(() => mounted?.render(<JoinCard shows={shows} onJoin={() => {}} />));
  return container;
}

/** The card's text as a screen reader gets it: everything outside aria-hidden. */
function spokenText(container: HTMLElement): string {
  const copy = container.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? "";
}

describe("the Gå med card", () => {
  for (const shows of ["Global statistik", "Topplistan"] as const) {
    test(`for ${shows}, a hidden, inert teaser labelled Exempel heads it`, () => {
      const container = mountCard(shows);
      const card = container.querySelector("section.join-card") as HTMLElement;
      const teaser = card.firstElementChild as HTMLElement;

      expect(teaser.getAttribute("aria-hidden")).toBe("true");
      expect(teaser.hasAttribute("inert")).toBe(true);
      expect(teaser.querySelector(".join-teaser-label")?.textContent).toBe("Exempel");
      expect(spokenText(container)).not.toContain("Exempel");
    });
  }

  test("Global statistik's teaser is a column chart, Topplistan's a few board rows", () => {
    expect(mountCard("Global statistik").querySelector(".join-teaser .pool-chart")).not.toBeNull();
    act(() => mounted?.unmount());
    expect(mountCard("Topplistan").querySelectorAll(".join-teaser .leaderboard-row")).toHaveLength(
      3,
    );
  });

  test("says what joining shows and sends, with the privacy link and both buttons", () => {
    const container = mountCard("Global statistik");
    const spoken = spokenText(container);

    expect(container.querySelector("h3")?.textContent).toBe("Jämför dig med alla");
    expect(spoken).toContain(
      "Gå med i Åkles globala statistik för att se hur andra spelade. Dina resultat skickas pseudonymiserade till Åkles server.",
    );
    expect(container.querySelector('a[href="/integritet"]')?.textContent).toBe(
      "Så hanteras din data",
    );
    const buttons = [...container.querySelectorAll("button")].map((button) => button.textContent);
    expect(buttons).toEqual(["Gå med", "Inte nu"]);
  });

  test("Inte nu folds it to a line naming what joining shows, without the teaser", () => {
    const container = mountCard("Topplistan");
    const notNow = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Inte nu",
    );
    act(() => notNow?.click());

    expect(container.textContent).toBe("Topplistan visas när du går med. Gå med");
    expect(container.querySelector(".join-teaser")).toBeNull();
  });
});

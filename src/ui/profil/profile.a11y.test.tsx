import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import type { Root } from "react-dom/client";
import type { ProfileResponse } from "../../api/accountContract";
import { globalStatsOver } from "../../globalStats/globalStats";
import { deriveStats } from "../../progress/stats";
import { memoryStorage } from "../../progress/storage";
import { setUpAxe } from "../../testSupport/axe";

const { dom, seriousViolationsOnPage } = await setUpAxe();
const { createRoot } = await import("react-dom/client");
const { ProfilePage } = await import("./ProfilePage");

const win = { won: true, extra: 2, perfect: false, hintsUsed: 1, emojiLine: "" };
const items = {
  statistics: deriveStats({ 1: win }, 1, {}),
  recentTrips: [
    { trip: 55, won: true, perfect: true, extra: 0, away: null, hintsUsed: 0 },
    { trip: 54, won: false, perfect: false, extra: null, away: 2, hintsUsed: 1 },
  ],
} satisfies Partial<ProfileResponse>;
const visibility = { statistics: "anyone", recentTrips: "nobody" } as const;

const profile = (reply: Omit<ProfileResponse, "username">) => async () =>
  Response.json({ username: "Ada", ...reply });

const states: Record<string, () => Promise<Response>> = {
  loading: () => new Promise(() => {}),
  "not found": async () => new Response(null, { status: 404 }),
  "that can't be loaded": async () => new Response(null, { status: 500 }),
  "with nothing shared, signed out": profile({ viewer: "signed-out" }),
  "with nothing shared, and a request waiting": profile({ viewer: "requested" }),
  "with every item, to a friend": profile({ viewer: "friend", ...items }),
  "with no trips": profile({ viewer: "friend", recentTrips: [] }),
  "to a stranger, with the button to ask": profile({ viewer: "stranger", ...items }),
  "of someone who takes no requests": profile({ viewer: "stranger", requestsOff: true }),
  "of someone who takes no requests, signed out": profile({
    viewer: "signed-out",
    requestsOff: true,
  }),
  "of someone who has asked": profile({ viewer: "asked" }),
  "to its holder": profile({ viewer: "holder", visibility, ...items }),
  "to its holder, not asked yet": profile({ viewer: "holder", visibility: null, ...items }),
  "with the session over": async () => new Response(null, { status: 401 }),
};

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

describe("a profile has no serious accessibility faults", () => {
  test.each(Object.entries(states))("%s", async (_state, answer) => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    dom.window.document.body.innerHTML = '<main><h1>Åkle</h1><div id="page"></div></main>';
    const storage = memoryStorage();
    storage.setItem(
      "akle:account",
      JSON.stringify({ id: "acc-1", username: "Bo", historyRevision: 0 }),
    );
    root = createRoot(dom.window.document.getElementById("page")!);
    await act(async () =>
      root?.render(
        <ProfilePage
          open
          username="Ada"
          device={{ storage, ...globalStatsOver(storage, answer) }}
        />,
      ),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));

    expect(dom.window.document.querySelector("h2")?.textContent).toMatch(/^(Ada|Profil)$/);
    expect(await seriousViolationsOnPage()).toEqual([]);
  });
});

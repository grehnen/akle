import { describe, expect, test } from "bun:test";
import { act } from "react";
import { PLAYER_ID_HEADER, type ResultItem } from "./api/contract";
import { newGame } from "./engine/game";
import { encodeLinkPayload, type LinkedTrip } from "./freePlay/linkPayload";
import { freePlayRules } from "./freePlay/modeRules";
import { saveItinerary } from "./freePlay/itinerarySaves";
import { saveTrip } from "./freePlay/tripSaves";
import { type KeyValueStorage, memoryStorage } from "./progress/storage";
import {
  api,
  DEC_20,
  FREE_PLAY_WASTED as WASTED,
  PLAYER_ID,
  type SignedInDevice,
} from "./server/testApi";
import { buttonNamed, recordingFetch, setUpAppPage } from "./testSupport/appPage";

const { openTab, click, play } = await setUpAppPage();

type Server = ReturnType<typeof api>;

const PERFECT = ["B", "C", "D", "E"];
const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const TRIP_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE] });
const ITINERARY_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE, BACK] });
const began = DEC_20 - 60_000;

const wonGame = (trip: LinkedTrip, wasted = 0) => ({
  ...newGame(trip, freePlayRules(trip.mode)),
  guesses: [...WASTED.slice(0, wasted), ...(trip === THERE ? ROUTE : [...ROUTE].reverse())],
});

function signedInTo({ id, username }: Pick<SignedInDevice, "id" | "username">) {
  const storage = memoryStorage();
  storage.setItem("akle:account", JSON.stringify({ id, username, historyRevision: null }));
  return storage;
}

/** Each kind of play: its result with `wasted` guesses first, and how to have won it on a device. */
const KINDS = {
  "the daily trip": {
    board: "/api/boards/daily/56",
    result: (wasted: number): ResultItem => ({
      format: 1,
      kind: "daily",
      trip: 56,
      guesses: [...["X1", "X2", "X3"].slice(0, wasted), ...PERFECT],
      hints: 0,
    }),
    open: async (storage: KeyValueStorage, fetch: ReturnType<typeof recordingFetch>["fetch"]) => {
      const tab = await openTab(storage, fetch);
      await play(tab, ["X1", ...PERFECT]);
      return tab;
    },
  },
  "a free-play trip": {
    board: `/api/boards/trip/${TRIP_LINK}`,
    result: (wasted: number): ResultItem => ({
      format: 1,
      kind: "trip",
      link: TRIP_LINK,
      guesses: [...WASTED.slice(0, wasted), ...ROUTE],
      hints: 0,
    }),
    open: async (storage: KeyValueStorage, fetch: ReturnType<typeof recordingFetch>["fetch"]) => {
      const game = wonGame(THERE, 1);
      saveTrip(storage, { versionOrdinal: 0, trip: THERE, game, drawn: false, finished: true });
      return openTab(storage, fetch, { path: "/fri", search: `?r=${TRIP_LINK}` });
    },
  },
  "an itinerary": {
    board: `/api/boards/itinerary/${ITINERARY_LINK}`,
    result: (wasted: number): ResultItem => ({
      format: 1,
      kind: "itinerary",
      link: ITINERARY_LINK,
      trips: [
        { guesses: [...WASTED.slice(0, wasted), ...ROUTE], hints: 0, startedAt: began },
        { guesses: [...ROUTE].reverse(), hints: 0, startedAt: began + 30_000 },
      ],
    }),
    open: async (storage: KeyValueStorage, fetch: ReturnType<typeof recordingFetch>["fetch"]) => {
      const games = [
        { ...wonGame(THERE, 1), startedAt: began },
        { ...wonGame(BACK), startedAt: began + 30_000 },
      ];
      const played = { begun: true, current: 2, games };
      saveItinerary(storage, { versionOrdinal: 0, trips: [THERE, BACK], play: played });
      return openTab(storage, fetch, { path: "/resplan", search: `?r=${ITINERARY_LINK}` });
    },
  },
};
const kinds = Object.entries(KINDS);
const DAILY = KINDS["the daily trip"];

/** Has an account finish something on another device. */
async function finish(server: Server, account: SignedInDevice, item: ResultItem) {
  const body = JSON.stringify({ items: [item] });
  const response = await server.post("/api/results", body, account.gameHeaders);
  expect(await response.json()).toEqual({ answers: ["accepted"] });
}

async function showBoard(tab: HTMLElement) {
  await click(buttonNamed(tab, "Global statistik"));
  await click(buttonNamed(tab, "Topplista"));
  return tab.querySelector<HTMLElement>("#result-panel-global")!;
}

describe("Topplista for an account", () => {
  test.each(kinds)(
    "%s: says which username shows, changed in the account's settings",
    async (_, kind) => {
      const server = api();
      const ada = await server.signIn("Ada");
      const { fetch } = recordingFetch(server, { cookie: ada.cookie });

      const panel = await showBoard(await kind.open(signedInTo(ada), fetch));

      const line = panel.querySelector(".leaderboard-nickname");
      expect(line?.textContent).toBe("Du syns som Ada. Ändra på kontosidan");
      expect(line?.querySelector("a")?.getAttribute("href")).toBe("/konto/installningar");
      expect(line?.querySelector("button")).toBeNull();
    },
  );

  test("a counted result other than the device's is called the first, as without an account", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const kind = KINDS["a free-play trip"];
    await finish(server, ada, kind.result(0));
    const { fetch } = recordingFetch(server, { cookie: ada.cookie });

    const panel = await showBoard(await kind.open(signedInTo(ada), fetch));
    expect(panel.textContent).toContain("Topplistan räknar ditt första resultat");

    await click(buttonNamed(panel, "Fördelning"));
    expect(panel.textContent).toContain("Statistiken räknar ditt första resultat");
  });
});

const scopeGroup = (within: HTMLElement) =>
  within.querySelector<HTMLElement>('[role="group"][aria-label="Visa topplista för"]');
const pressed = (within: HTMLElement) =>
  scopeGroup(within)?.querySelector('[aria-pressed="true"]')?.textContent;
/** The board's rows as rank and name, an account's _linked_ and the player's own marked. */
const rows = (within: HTMLElement) =>
  [...within.querySelectorAll<HTMLElement>(".leaderboard-row")].map((row) => {
    const rank = row.querySelector(".leaderboard-rank")?.textContent;
    const account = row.querySelector(".leaderboard-account a")?.textContent;
    const name = account
      ? `_${account}_`
      : row.querySelector(".leaderboard-name-text")?.textContent;
    return `${rank} ${name}${row.getAttribute("aria-current") ? " (Du)" : ""}`;
  });

async function becomeFriends(server: Server, one: SignedInDevice, other: SignedInDevice) {
  for (const [from, to] of [
    [one, other],
    [other, one],
  ] as const) {
    const response = await server.send("POST", "/api/friends/requests", {
      body: JSON.stringify({ username: to.username }),
      headers: { ...from.gameHeaders, ...from.accountHeaders },
    });
    expect(response.status).toBe(200);
  }
}

/** Ada's device, and boards where Cia, a stranger, is ahead of her friend Bo. */
async function adaAndHerFriend(kind: (typeof KINDS)[keyof typeof KINDS]) {
  const server = api();
  const [ada, bo, cia] = [
    await server.signIn("Ada"),
    await server.signIn("Bo"),
    await server.signIn("Cia"),
  ];
  await becomeFriends(server, ada, bo);
  await finish(server, cia, kind.result(0));
  await finish(server, bo, kind.result(2));
  const recorder = recordingFetch(server, { cookie: ada.cookie });
  return { server, recorder, storage: signedInTo(ada) };
}

const boardCalls = (recorder: ReturnType<typeof recordingFetch>) =>
  recorder.calls().filter((call) => /boards|friends/.test(call));

/** Holds back the answers to requests for a path until they're let go. */
function holdBack(recorder: ReturnType<typeof recordingFetch>, path: string) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  recorder.intercept = async (request) => {
    if (request.path === path) await held;
    return undefined;
  };
  return () => letGo();
}

describe("Alla / Vänner", () => {
  test.each(kinds)("%s: Vänner ranks the player among friends only", async (_, kind) => {
    const { recorder, storage } = await adaAndHerFriend(kind);
    const panel = await showBoard(await kind.open(storage, recorder.fetch));
    expect(pressed(panel)).toBe("Alla");
    expect(rows(panel)).toEqual(["1 _Cia_", "2 _Ada_ (Du)", "3 _Bo_"]);

    await click(buttonNamed(panel, "Vänner"));

    expect(pressed(panel)).toBe("Vänner");
    expect(rows(panel)).toEqual(["1 _Ada_ (Du)", "2 _Bo_"]);
    expect(panel.querySelector(".leaderboard-players")?.textContent).toBe("2 spelare");
    expect(boardCalls(recorder)).toEqual([`GET ${kind.board}`, `GET ${kind.board}/friends`]);

    await click(buttonNamed(panel, "Alla"));
    expect(rows(panel)).toEqual(["1 _Cia_", "2 _Ada_ (Du)", "3 _Bo_"]);
  });

  test("a Smeknamn that is an account's username doesn't link to its profile", async () => {
    const { server, recorder, storage } = await adaAndHerFriend(DAILY);
    await server.submit([DAILY.result(3)]);
    await server.send("PUT", "/api/player/nickname", {
      body: JSON.stringify({ nickname: "Cia" }),
      headers: { [PLAYER_ID_HEADER]: PLAYER_ID },
    });

    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));

    expect(rows(panel)).toEqual(["1 _Cia_", "2 _Ada_ (Du)", "3 _Bo_", "4 Cia"]);
    expect(
      [...panel.querySelectorAll(".leaderboard-name a")].map((link) => link.getAttribute("href")),
    ).toEqual(["/profil?namn=Cia", "/profil?namn=Ada", "/profil?namn=Bo"]);
    expect(panel.querySelector('.leaderboard-name [role="tooltip"]')).toBeNull();
  });

  test("a click on a name opens the profile in the app, and one for a new tab is the browser's", async () => {
    const { recorder, storage } = await adaAndHerFriend(DAILY);
    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));
    const link = panel.querySelector<HTMLElement>(".leaderboard-account a")!;
    const press = async (init: MouseEventInit) => {
      const event = new window.MouseEvent("click", { bubbles: true, cancelable: true, ...init });
      // Stands in for the browser, which jsdom can't open a tab in.
      let leftToBrowser = false;
      const settle = (seen: Event) => {
        leftToBrowser = !seen.defaultPrevented;
        seen.preventDefault();
      };
      window.addEventListener("click", settle, { once: true });
      await act(async () => {
        link.dispatchEvent(event);
      });
      return leftToBrowser;
    };

    const before = window.location.href;
    expect(await press({ ctrlKey: true })).toBe(true);
    expect(await press({ metaKey: true })).toBe(true);
    expect(window.location.href).toBe(before);

    expect(await press({})).toBe(false);
    expect(window.location.pathname + window.location.search).toBe("/profil?namn=Cia");
  });

  test.each(kinds)("%s: Fördelning has no such choice", async (_, kind) => {
    const { recorder, storage } = await adaAndHerFriend(kind);
    const panel = await showBoard(await kind.open(storage, recorder.fetch));

    await click(buttonNamed(panel, "Fördelning"));

    expect(scopeGroup(panel)).toBeNull();
  });

  test("the choice is kept on the device, for every board", async () => {
    const { recorder, storage } = await adaAndHerFriend(DAILY);
    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));
    await click(buttonNamed(panel, "Vänner"));

    await click(panel.querySelector<HTMLElement>('[aria-label="Föregående resa"]')!);
    expect(pressed(panel)).toBe("Vänner");
    expect(boardCalls(recorder)).toContain("GET /api/boards/daily/55/friends");

    const itinerary = await KINDS["an itinerary"].open(storage, recorder.fetch);
    expect(pressed(await showBoard(itinerary))).toBe("Vänner");
  });

  test.each(kinds)(
    "%s: without an account there is no choice, and no other request",
    async (_, kind) => {
      const recorder = recordingFetch(api());
      const storage = memoryStorage();
      storage.setItem("akle:player", JSON.stringify(PLAYER_ID));
      // Left from an account the device has signed out from.
      storage.setItem("akle:board-scope", JSON.stringify("friends"));

      const panel = await showBoard(await kind.open(storage, recorder.fetch));

      expect(scopeGroup(panel)).toBeNull();
      expect(panel.querySelector('[role="status"]')).toBeNull();
      expect(rows(panel)).toEqual(["1 Anonym (Du)"]);
      expect(boardCalls(recorder)).toEqual([`GET ${kind.board}`]);
      expect(buttonNamed(panel, "Välj smeknamn")).toBeDefined();
    },
  );

  test("Visa alla asks for every friend, and the player's own row stays below the top", async () => {
    const { recorder, storage } = await adaAndHerFriend(DAILY);
    const row = (rank: number, you = false) => ({
      rank,
      name: you ? "Ada" : `Vän ${rank}`,
      you,
      account: true,
      won: true,
      perfect: false,
      extra: 1,
      away: null,
      hintsUsed: 0,
    });
    const everyone = [...Array.from({ length: 21 }, (_, index) => row(index + 1)), row(22, true)];
    recorder.intercept = ({ path }) => {
      if (!path.startsWith("/api/boards/daily/56/friends")) return undefined;
      const shown = path.endsWith("/all") ? everyone : everyone.slice(0, 20);
      return Response.json({ players: 22, rows: shown, own: row(22, true), nickname: "Ada" });
    };
    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));
    await click(buttonNamed(panel, "Vänner"));
    expect(rows(panel)).toHaveLength(21);
    expect(rows(panel).at(-1)).toBe("22 _Ada_ (Du)");

    await click(buttonNamed(panel, "Visa alla 22"));

    expect(rows(panel)).toHaveLength(22);
    expect(boardCalls(recorder).at(-1)).toBe("GET /api/boards/daily/56/friends/all");
  });
});

describe("Vänner with nobody to show", () => {
  const status = (panel: HTMLElement) => panel.querySelector<HTMLElement>('[role="status"]');

  test("no friends yet: says so, with a link to add some", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const { fetch } = recordingFetch(server, { cookie: ada.cookie });
    const panel = await showBoard(await DAILY.open(signedInTo(ada), fetch));
    expect(status(panel)?.textContent).toBe("");

    await click(buttonNamed(panel, "Vänner"));

    expect(status(panel)?.textContent).toBe("Du har inga vänner här än. Lägg till vänner");
    expect(status(panel)?.querySelector("a")?.getAttribute("href")).toBe("/konto/vanner");
    expect(rows(panel)).toEqual([]);

    await click(buttonNamed(panel, "Alla"));
    expect(status(panel)?.textContent).toBe("");
    expect(rows(panel)).toEqual(["1 _Ada_ (Du)"]);
  });

  test("no friend has played: says so, over the player's own row", async () => {
    const server = api();
    const [ada, bo] = [await server.signIn("Ada"), await server.signIn("Bo")];
    await becomeFriends(server, ada, bo);
    const { fetch } = recordingFetch(server, { cookie: ada.cookie });
    const panel = await showBoard(await DAILY.open(signedInTo(ada), fetch));

    await click(buttonNamed(panel, "Vänner"));

    expect(status(panel)?.textContent).toBe("Ingen av dina vänner har spelat den här än.");
    expect(rows(panel)).toEqual(["1 _Ada_ (Du)"]);
  });
});

describe("Vänner when the answer is late, or never comes", () => {
  test("a late answer never replaces the board chosen since", async () => {
    const { recorder, storage } = await adaAndHerFriend(DAILY);
    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));
    const letGo = holdBack(recorder, "/api/boards/daily/56/friends");

    await click(buttonNamed(panel, "Vänner"));
    expect(panel.textContent).toContain("Laddar topplistan…");
    expect(rows(panel)).toEqual([]);
    await click(buttonNamed(panel, "Alla"));
    letGo();
    await click(buttonNamed(panel, "Alla"));

    expect(pressed(panel)).toBe("Alla");
    expect(rows(panel)).toHaveLength(3);
  });

  test("a late answer for one day never shows on another", async () => {
    const { recorder, storage } = await adaAndHerFriend(DAILY);
    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));
    const letGo = holdBack(recorder, "/api/boards/daily/56/friends");
    await click(buttonNamed(panel, "Vänner"));

    await click(panel.querySelector<HTMLElement>('[aria-label="Föregående resa"]')!);
    letGo();
    await click(buttonNamed(panel, "Vänner"));

    expect(rows(panel)).toEqual([]);
    expect(panel.textContent).toContain("Ingen av dina vänner har spelat den här än.");
  });

  test("offline says so, and Försök igen loads the friends' board", async () => {
    const { recorder, storage } = await adaAndHerFriend(DAILY);
    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));
    recorder.intercept = () => {
      throw new TypeError("Failed to fetch");
    };
    await click(buttonNamed(panel, "Vänner"));
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain(
      "Topplista kan inte visas just nu",
    );

    recorder.intercept = undefined;
    await click(buttonNamed(panel, "Försök igen"));

    expect(rows(panel)).toEqual(["1 _Ada_ (Du)", "2 _Bo_"]);
  });

  test("not knowing whether there are friends is no claim that there are none", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const recorder = recordingFetch(server, { cookie: ada.cookie });
    const panel = await showBoard(await DAILY.open(signedInTo(ada), recorder.fetch));
    recorder.intercept = ({ path }) =>
      path === "/api/friends" ? new Response(null, { status: 503 }) : undefined;

    await click(buttonNamed(panel, "Vänner"));

    expect(panel.querySelector('[role="alert"]')?.textContent).toContain(
      "Topplista kan inte visas just nu",
    );
    expect(panel.textContent).not.toContain("inga vänner");
  });

  test("signed out in the middle: says so, and keeps an unsent result", async () => {
    const { recorder, storage } = await adaAndHerFriend(DAILY);
    recorder.intercept = ({ method }) => {
      if (method === "POST") throw new TypeError("Failed to fetch");
      return undefined;
    };
    const panel = await showBoard(await DAILY.open(storage, recorder.fetch));
    const history = storage.getItem("akle:history");
    recorder.intercept = undefined;
    recorder.cookie = undefined;

    await click(buttonNamed(panel, "Vänner"));

    expect(panel.querySelector('[role="alert"]')?.textContent).toBe(
      "Du är utloggad. Logga in igen.",
    );
    expect(storage.getItem("akle:history")).toBe(history);
    expect(JSON.parse(history!)[56].sent?.answer).toBeUndefined();
    expect(JSON.parse(storage.getItem("akle:account")!)).toMatchObject({ username: "Ada" });
  });
});

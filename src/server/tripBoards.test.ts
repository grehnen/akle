import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { encodeLinkPayload, type ModeSetting } from "../freePlay/linkPayload";
import { api, DEC_20, FREE_PLAY_WASTED as WASTED, PLAYER_ID } from "./testApi";

const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";

/** The trip link payload of 0101 → 0105 in `mode` on the first graph version. */
const linkOf = (mode: ModeSetting = { kind: "standard" }, versionOrdinal = 0) =>
  encodeLinkPayload({
    versionOrdinal,
    trips: [{ start: "0101", destination: "0105", mode }],
  });

const ROUTE = ["0102", "0103", "0104"];

/** A free-play trip item as the app sends it: the link and the game, never its outcome. */
const tripItem = (
  guesses: string[],
  {
    mode = { kind: "standard" } as ModeSetting,
    link = linkOf(mode),
    hints = 0,
    ...stamps
  }: {
    mode?: ModeSetting;
    link?: string;
    hints?: number;
    givenUp?: boolean;
    startedAt?: number;
    wonAt?: number;
    guessedAt?: readonly number[];
    endedAt?: number;
  } = {},
) => ({ format: 1, kind: "trip", link, guesses, hints, ...stamps });

/** A player ID per number, so a test can field many players. */
const playerNumber = (number: number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

describe("POST /api/results with a free-play trip", () => {
  test("replays a won game and ranks it on its link's board", async () => {
    const { submit, get } = api();

    const response = await submit([tripItem([...ROUTE.slice(0, 2), WASTED[0], ROUTE[2]])]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const board = await (
      await get(`/api/boards/trip/${linkOf()}`, { [PLAYER_ID_HEADER]: PLAYER_ID })
    ).json();
    expect(board.players).toBe(1);
    expect(board.rows).toEqual([
      {
        rank: 1,
        name: null,
        you: true,
        account: false,
        won: true,
        perfect: false,
        extra: 1,
        away: null,
        givenUp: false,
        hintsUsed: 0,
        timeouts: 0,
        score: 1,
        time: null,
      },
    ]);
    expect(board.own).toEqual(board.rows[0]);
  });
});

const T0 = DEC_20 - 60_000;

/** The board for `link`, as `playerId` sees it. */
async function boardOf(
  get: ReturnType<typeof api>["get"],
  link = linkOf(),
  { playerId = PLAYER_ID, all = false } = {},
) {
  const response = await get(`/api/boards/trip/${link}${all ? "/all" : ""}`, {
    [PLAYER_ID_HEADER]: playerId,
  });
  return response.json();
}

describe("a replayed free-play trip", () => {
  test.each([
    ["a Perfect win", ROUTE, {}, { won: true, perfect: true, extra: 0, score: -1 }],
    ["a win with a hint", ROUTE, { hints: 1 }, { won: true, perfect: false, score: 1 }],
    [
      "a loss at the guess limit",
      [ROUTE[0], ...WASTED.slice(0, 6)],
      {},
      { won: false, away: 2, givenUp: false, score: 4 + 2 * 2 },
    ],
    [
      "a give-up",
      [ROUTE[0], WASTED[0]],
      { givenUp: true },
      { won: false, away: 2, givenUp: true, score: 0 + 3 * 2 },
    ],
    [
      "an unlimited win far past the distance",
      [...WASTED, ...ROUTE],
      { mode: { kind: "unlimited" } as ModeSetting },
      { won: true, extra: 9, score: 9 },
    ],
    [
      "a tie-breaker win, with its time",
      ROUTE,
      { mode: { kind: "tie-breaker" } as ModeSetting, startedAt: T0, wonAt: T0 + 12_345 },
      { won: true, score: -1, time: 123 },
    ],
    [
      "a tie-breaker loss, with no time",
      [ROUTE[0]],
      { mode: { kind: "tie-breaker" } as ModeSetting, startedAt: T0, givenUp: true },
      { won: false, time: null },
    ],
    [
      "a timed win with its timeouts",
      ROUTE,
      {
        mode: { kind: "timed", thinkingTime: 10 } as ModeSetting,
        startedAt: T0,
        guessedAt: [T0 + 25_000, T0 + 26_000, T0 + 27_000],
        endedAt: T0 + 27_000,
      },
      { won: true, perfect: true, timeouts: 2, score: 1, time: null },
    ],
  ] as const)("ranks %s as the server works it out", async (_, guesses, options, expected) => {
    const { submit, get } = api();

    const response = await submit([tripItem([...guesses], options)]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const board = await boardOf(get, linkOf("mode" in options ? options.mode : undefined));
    expect(board.own).toMatchObject(expected);
  });

  test.each([
    [
      "a link holding two trips",
      {
        link: encodeLinkPayload({
          versionOrdinal: 0,
          trips: [
            { start: "0101", destination: "0105", mode: { kind: "standard" } },
            { start: "0105", destination: "0101", mode: { kind: "standard" } },
          ],
        }),
      },
    ],
    ["a link that doesn't decode", { link: "not-a-link" }],
    ["a graph version not out anywhere yet", { link: linkOf({ kind: "standard" }, 1) }],
    ["a time in a mode that keeps none", { startedAt: T0 }],
  ])("rejects %s", async (_, options) => {
    const { submit } = api();

    const response = await submit([tripItem(ROUTE, options)]);

    expect(await response.json()).toEqual({ answers: ["rejected"] });
  });

  test.each([
    ["a tie-breaker win without its time", { startedAt: T0 }],
    ["a tie-breaker game without its start", { wonAt: T0 }],
    ["a tie-breaker win faster than half a second per guess", { startedAt: T0, wonAt: T0 + 1_499 }],
  ])("rejects %s", async (_, stamps) => {
    const { submit } = api();

    const response = await submit([tripItem(ROUTE, { mode: { kind: "tie-breaker" }, ...stamps })]);

    expect(await response.json()).toEqual({ answers: ["rejected"] });
  });

  test("accepts a tie-breaker win of exactly half a second per counted guess", async () => {
    const { submit } = api();

    const response = await submit([
      tripItem([WASTED[0], ...ROUTE], {
        mode: { kind: "tie-breaker" },
        startedAt: T0,
        wonAt: T0 + 2_000,
      }),
    ]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
  });

  test("rejects a timed game without a time for each guess", async () => {
    const { submit } = api();

    const response = await submit([
      tripItem(ROUTE, {
        mode: { kind: "timed", thinkingTime: 10 },
        startedAt: T0,
        guessedAt: [T0 + 1_000],
        endedAt: T0 + 3_000,
      }),
    ]);

    expect(await response.json()).toEqual({ answers: ["rejected"] });
  });

  test("counts only the first result per link and player", async () => {
    const { submit, get } = api();

    await submit([tripItem([WASTED[0], ...ROUTE])]);
    const again = await submit([tripItem(ROUTE)]);

    expect(await again.json()).toEqual({ answers: ["duplicate"] });
    const board = await boardOf(get);
    expect(board.players).toBe(1);
    expect(board.own).toMatchObject({ extra: 1 });
  });

  test("keeps each mode of the same trip on a board of its own", async () => {
    const { submit, get } = api();

    await submit([tripItem(ROUTE), tripItem(ROUTE, { mode: { kind: "unlimited" } })]);

    expect((await boardOf(get, linkOf({ kind: "standard" }))).players).toBe(1);
    expect((await boardOf(get, linkOf({ kind: "unlimited" }))).players).toBe(1);
    expect((await boardOf(get, linkOf({ kind: "timed", thinkingTime: 10 }))).players).toBe(0);
  });
});

describe("GET /api/boards/trip/<payload>", () => {
  test("ranks wins first, then lower score, then shorter time; ties share a rank", async () => {
    const { submit, get, passTime } = api();
    const tieBreaker = { kind: "tie-breaker" } as ModeSetting;
    const win = (extra: number, seconds: number) =>
      tripItem([...WASTED.slice(0, extra), ...ROUTE], {
        mode: tieBreaker,
        startedAt: T0,
        wonAt: T0 + seconds * 1000,
      });
    const results = [
      ["loss", tripItem([ROUTE[0]], { mode: tieBreaker, startedAt: T0, givenUp: true })],
      ["+1 in 20 s", win(1, 20)],
      ["Perfekt in 30 s", win(0, 30)],
      ["+1 in 10 s", win(1, 10)],
      ["+1 in 20 s, later", win(1, 20)],
    ] as const;
    for (const [index, [, item]] of results.entries()) {
      await submit([item], playerNumber(index + 1));
      passTime(1000);
    }

    const board = await boardOf(get, linkOf(tieBreaker), { playerId: playerNumber(5) });

    expect(board.players).toBe(5);
    expect(
      board.rows.map((row: { rank: number; score: number; time: number | null }) => [
        row.rank,
        row.score,
        row.time,
      ]),
    ).toEqual([
      [1, -1, 300],
      [2, 1, 100],
      [3, 1, 200],
      [3, 1, 200],
      [5, 6, null],
    ]);
    expect(board.rows.map((row: { you: boolean }) => row.you)).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
    expect(board.own).toMatchObject({ rank: 3, you: true });
  });

  test("lists the top 20, and the caller's own row below them with its rank", async () => {
    const { submit, get, passTime } = api();
    for (let player = 1; player <= 22; player++) {
      await submit([tripItem(ROUTE)], playerNumber(player));
      passTime(1000);
    }
    await submit([tripItem([WASTED[0], ...ROUTE])], PLAYER_ID);

    const board = await boardOf(get);

    expect(board.players).toBe(23);
    expect(board.rows).toHaveLength(20);
    expect(
      board.rows.every((row: { rank: number; you: boolean }) => row.rank === 1 && !row.you),
    ).toBe(true);
    expect(board.own).toMatchObject({ rank: 23, you: true, name: null });
  });

  test("lists every row for Visa alla", async () => {
    const { submit, get } = api();
    for (let player = 1; player <= 25; player++) {
      await submit([tripItem(ROUTE)], playerNumber(player));
    }

    const board = await boardOf(get, linkOf(), { all: true });

    expect(board.players).toBe(25);
    expect(board.rows).toHaveLength(25);
    expect(board.own).toBeNull();
  });

  test("shows a board without a player ID, with no own row", async () => {
    const { submit, get } = api();
    await submit([tripItem(ROUTE)], OTHER_PLAYER_ID);

    const response = await get(`/api/boards/trip/${linkOf()}`);

    expect(response.status).toBe(200);
    const board = await response.json();
    expect(board.rows).toHaveLength(1);
    expect(board.own).toBeNull();
  });

  test("answers 404 for a payload that isn't one trip", async () => {
    const { get } = api();

    expect((await get("/api/boards/trip/not-a-link")).status).toBe(404);
  });
});

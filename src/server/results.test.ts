import { describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { gameDataFrom } from "./gameData";
import { MAX_GUESSES_PER_ITEM } from "../api/contract";
import { api, DEC_20, PLAYER_HASH, PLAYER_ID, testSource } from "./testApi";

const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";
const WASTED = ["X1", "X2", "X3", "X4", "X5", "X6", "X7", "X8", "X9"];

const storedResults = (sqlite: Database) => sqlite.query("SELECT * FROM daily_results").all();

/** A daily trip item as the app sends it: the game, never its outcome. */
const daily = (guesses: string[], { trip = 50, hints = 0 } = {}) => ({
  format: 1,
  kind: "daily",
  trip,
  guesses,
  hints,
});

const poolRow = (outcome: string, results: number, withHints = 0) => ({
  outcome,
  results,
  withHints,
});

describe("POST /api/results with a live daily trip", () => {
  test("replays a won game and counts it in its pool", async () => {
    const { submit, get } = api();

    const response = await submit([daily(["B", "C", "X1", "X2", "D", "E"])]);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const pool = await (await get("/api/daily/50")).json();
    expect(pool.players).toBe(1);
    expect(pool.wins).toBe(1);
    expect(pool.rows).toContainEqual(poolRow("+2", 1));
  });
});

describe("a replayed daily game", () => {
  test.each([
    ["a Perfect win", ["B", "C", "D", "E"], 0, "Perfekt", 0],
    ["a win with a hint", ["B", "C", "D", "E"], 2, "+0", 1],
    ["a win guessed out of order", ["E", "D", "C", "B"], 0, "+0", 0],
    ["a loss one away", ["B", "C", "D", ...WASTED.slice(0, 6)], 1, "1 ifrån", 1],
    ["a loss two away", ["B", "C", ...WASTED.slice(0, 7)], 0, "2 ifrån", 0],
    ["a loss four away", WASTED, 0, "3+ ifrån", 0],
  ] as const)("counts %s in its row", async (_, guesses, hints, outcome, withHints) => {
    const { submit, get } = api();

    const response = await submit([daily([...guesses], { hints })]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const pool = await (await get("/api/daily/50")).json();
    expect(pool.players).toBe(1);
    expect(pool.rows).toContainEqual(poolRow(outcome, 1, withHints));
  });

  test("is stored as derived values only, with the scoring version and the time it arrived", async () => {
    const { submit, sqlite } = api();

    await submit([daily(["B", "C", "D", ...WASTED.slice(0, 6)], { hints: 3 })]);

    expect(storedResults(sqlite)).toEqual([
      {
        trip_number: 50,
        scoring_version: 1,
        player_hash: PLAYER_HASH,
        won: 0,
        extra: null,
        away: 1,
        perfect: 0,
        hints_used: 3,
        backfilled: 0,
        received_at: Date.UTC(2026, 11, 20, 12, 0),
      },
    ]);
  });

  test("from an unknown ID makes it a player, first and last seen today", async () => {
    const { submit, sqlite } = api();

    await submit([daily(["B", "C", "D", "E"])]);

    expect(sqlite.query("SELECT * FROM players").all()).toEqual([
      { id_hash: PLAYER_HASH, first_seen: "2026-12-20", last_seen: "2026-12-20", nickname: null },
    ]);
  });

  test("never mixes into a pool counted under another scoring version", async () => {
    const { submit, get, sqlite } = api();
    sqlite
      .query(
        `INSERT INTO daily_histogram (trip_number, scoring_version, outcome, results, results_with_hints)
         VALUES (50, 2, '+5', 7, 0)`,
      )
      .run();

    await submit([daily(["B", "C", "D", "E"])]);

    const pool = await (await get("/api/daily/50")).json();
    expect(pool.players).toBe(1);
    expect(pool.rows).toContainEqual(poolRow("+5", 0));
  });
});

describe("a daily item that can't count", () => {
  test.each([
    ["an unknown kommun", daily(["B", "C", "Q", "D", "E"])],
    ["a repeated guess", daily(["B", "C", "C", "D", "E"])],
    ["the start as a guess", daily(["A", "B", "C", "D", "E"])],
    ["a guess after the win", daily(["B", "C", "D", "E", "X1"])],
    ["a guess past the limit", daily([...WASTED, "B"])],
    ["a game still being played", daily(["B", "C"])],
    ["a give-up, which daily trips don't have", { ...daily(["B"]), givenUp: true }],
    ["timestamps, which daily trips don't keep", { ...daily(["B", "C", "D", "E"]), startedAt: 1 }],
    ["more than three hints", daily(["B", "C", "D", "E"], { hints: 4 })],
    ["a fractional hint count", daily(["B", "C", "D", "E"], { hints: 0.5 })],
    ["a trip number not yet opened in any time zone", daily(["B", "C", "D", "E"], { trip: 58 })],
    ["trip number 0", daily(["B", "C", "D", "E"], { trip: 0 })],
    ["an unknown format", { ...daily(["B", "C", "D", "E"]), format: 2 }],
    ["an unknown kind", { ...daily(["B", "C", "D", "E"]), kind: "weekly" }],
    ["guesses that aren't codes", daily([1, 2] as unknown as string[])],
    ["no item at all", null],
  ])("is rejected for %s and stores nothing", async (_, item) => {
    const { submit, get, sqlite } = api();

    const response = await submit([item]);

    expect(await response.json()).toEqual({ answers: ["rejected"] });
    expect(storedResults(sqlite)).toEqual([]);
    expect(sqlite.query("SELECT * FROM players").all()).toEqual([]);
    expect((await (await get("/api/daily/50")).json()).players).toBe(0);
  });

  test("counts for today's trip in the earliest time zone, and any past trip", async () => {
    const { submit } = api();

    const response = await submit([
      daily(["B", "C", "D", "E"], { trip: 57 }),
      daily(["B", "C", "D", "E"], { trip: 1 }),
    ]);

    expect(await response.json()).toEqual({ answers: ["accepted", "accepted"] });
  });

  test("is rejected unreplayed when it holds more guesses than the cap", async () => {
    const world = gameDataFrom(testSource());
    const replayedTrips: number[] = [];
    const { submit, sqlite } = api(DEC_20, {
      ...world,
      dailyTrip: (trip) => {
        replayedTrips.push(trip);
        return world.dailyTrip(trip);
      },
    });
    const tooMany = Array.from({ length: MAX_GUESSES_PER_ITEM + 1 }, (_, index) => `G${index}`);

    const response = await submit([
      daily(tooMany, { trip: 40 }),
      daily(["B", "C", "D", "E"], { trip: 41 }),
    ]);

    expect(await response.json()).toEqual({ answers: ["rejected", "accepted"] });
    expect(replayedTrips).toEqual([41]);
    expect(storedResults(sqlite)).toHaveLength(1);
  });

  test("doesn't stop the other items from counting", async () => {
    const { submit } = api();

    const response = await submit([
      daily(["B", "C", "D", "E"], { trip: 58 }),
      daily(["B", "C", "D", "E"], { trip: 40 }),
    ]);

    expect(await response.json()).toEqual({ answers: ["rejected", "accepted"] });
  });
});

describe("a second result for the same trip", () => {
  test("is a duplicate: the first counts, once", async () => {
    const { submit, get, sqlite } = api();

    await submit([daily(["B", "C", "D", "E"])]);
    const response = await submit([daily(WASTED)]);

    expect(await response.json()).toEqual({ answers: ["duplicate"] });
    const pool = await (await get("/api/daily/50")).json();
    expect(pool.players).toBe(1);
    expect(pool.rows).toContainEqual(poolRow("Perfekt", 1));
    expect(pool.rows).toContainEqual(poolRow("3+ ifrån", 0));
    expect(storedResults(sqlite)).toHaveLength(1);
  });

  test("in the same request is a duplicate of the first", async () => {
    const { submit } = api();

    const response = await submit([daily(["B", "C", "D", "E"]), daily(WASTED)]);

    expect(await response.json()).toEqual({ answers: ["accepted", "duplicate"] });
  });

  test("racing the first counts once, whichever wins", async () => {
    const { submit, get } = api();

    const answers = await Promise.all(
      [daily(["B", "C", "D", "E"]), daily(["B", "C", "D", "E"])].map(async (item) => {
        const response = await submit([item]);
        return (await response.json()).answers[0];
      }),
    );

    expect([...answers].sort()).toEqual(["accepted", "duplicate"]);
    expect((await (await get("/api/daily/50")).json()).players).toBe(1);
  });

  test("from another player counts on its own", async () => {
    const { submit, get } = api();

    await submit([daily(["B", "C", "D", "E"])]);
    const response = await submit([daily(["B", "C", "D", "E"])], OTHER_PLAYER_ID);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    expect((await (await get("/api/daily/50")).json()).rows).toContainEqual(poolRow("Perfekt", 2));
  });
});

describe("the whole request", () => {
  test("over 64 KB is refused before it's read", async () => {
    const { post, sqlite } = api();
    const body = JSON.stringify({
      items: [daily(["B", "C", "D", "E"])],
      padding: "x".repeat(65536),
    });

    const response = await post("/api/results", body, { "Akle-Player-Id": PLAYER_ID });

    expect(response.status).toBe(413);
    expect(storedResults(sqlite)).toEqual([]);
  });

  test("declared over 64 KB is refused without reading it", async () => {
    const { post } = api();
    let read = false;
    const body = new ReadableStream(
      {
        pull(controller) {
          read = true;
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );

    const response = await post("/api/results", body, {
      "Akle-Player-Id": PLAYER_ID,
      "Content-Length": String(64 * 1024 + 1),
    });

    expect(response.status).toBe(413);
    expect(read).toBe(false);
  });

  test("of exactly 64 KB is read", async () => {
    const { post } = api();
    const items = JSON.stringify([daily(["B", "C", "D", "E"])]);
    const padding = 64 * 1024 - `{"items":${items},"padding":""}`.length;
    const body = `{"items":${items},"padding":"${"x".repeat(padding)}"}`;

    const response = await post("/api/results", body, { "Akle-Player-Id": PLAYER_ID });

    expect(response.status).toBe(200);
  });

  test("whose items together hold more guesses than the cap is refused whole, unreplayed", async () => {
    const world = gameDataFrom(testSource());
    const replayedTrips: number[] = [];
    const { submit, sqlite } = api(DEC_20, {
      ...world,
      dailyTrip: (trip) => {
        replayedTrips.push(trip);
        return world.dailyTrip(trip);
      },
    });
    const overHalf = (trip: number) =>
      daily(
        Array.from({ length: MAX_GUESSES_PER_ITEM / 2 + 1 }, (_, index) => `G${index}`),
        { trip },
      );

    const response = await submit([overHalf(40), overHalf(41), daily(["B", "C", "D", "E"])]);

    expect(response.status).toBe(400);
    expect(replayedTrips).toEqual([]);
    expect(storedResults(sqlite)).toEqual([]);
  });

  test("whose items together hold exactly the cap is answered item by item", async () => {
    const { submit } = api();
    const rest = Array.from({ length: MAX_GUESSES_PER_ITEM - 4 }, (_, index) => `G${index}`);

    const response = await submit([daily(["B", "C", "D", "E"], { trip: 40 }), daily(rest)]);

    expect(await response.json()).toEqual({ answers: ["accepted", "rejected"] });
  });

  test("with more than 50 items is refused whole", async () => {
    const { submit, sqlite } = api();
    const items = Array.from({ length: 51 }, (_, index) =>
      daily(["B", "C", "D", "E"], { trip: index + 1 }),
    );

    const response = await submit(items);

    expect(response.status).toBe(400);
    expect(storedResults(sqlite)).toEqual([]);
  });

  test("with 50 items is answered item by item", async () => {
    const { submit } = api();
    const items = Array.from({ length: 50 }, (_, index) =>
      daily(["B", "C", "D", "E"], { trip: index + 1 }),
    );

    const response = await submit(items);

    expect((await response.json()).answers).toEqual(Array(50).fill("accepted"));
  });

  test.each([
    ["isn't JSON", "{items: ["],
    ["has no item list", '{"answers": []}'],
    ["is a bare list", "[]"],
  ])("is refused when it %s", async (_, body) => {
    const { post } = api();

    const response = await post("/api/results", body, { "Akle-Player-Id": PLAYER_ID });

    expect(response.status).toBe(400);
  });

  test("is refused without a player ID", async () => {
    const { post } = api();

    const response = await post("/api/results", JSON.stringify({ items: [] }));

    expect(response.status).toBe(400);
  });
});

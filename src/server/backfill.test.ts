import { describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { api } from "./testApi";

/**
 * An older daily entry as backfill sends it: only its trip number, emoji line and hints used.
 * Every test trip is A→F with distance 4 and a guess limit of 9.
 */
const backfilled = (emojiLine: string, { trip = 50, hints = 0 } = {}) => ({
  format: 1,
  kind: "daily-backfill",
  trip,
  emojiLine,
  hints,
});

const poolRow = (outcome: string, results: number, withHints = 0) => ({
  outcome,
  results,
  withHints,
});

const storedResults = (sqlite: Database) => sqlite.query("SELECT * FROM daily_results").all();

describe("a backfilled daily entry", () => {
  test("counts in its pool and is stored flagged as backfilled", async () => {
    const { submit, get, sqlite } = api();

    const response = await submit([backfilled("✅🟧✅🟩✅🟥")]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const pool = await (await get("/api/daily/50")).json();
    expect(pool.players).toBe(1);
    expect(pool.wins).toBe(1);
    expect(pool.rows).toContainEqual(poolRow("+2", 1));
    expect(storedResults(sqlite)).toEqual([
      expect.objectContaining({ won: 1, extra: 2, away: null, perfect: 0, backfilled: 1 }),
    ]);
  });
});

describe("a backfilled entry's outcome, derived from its emoji line and the distance", () => {
  test.each([
    ["a Perfect win", "✅✅✅✅", 0, "Perfekt", 0],
    ["a win on 🟩 too, which isn't Perfekt", "🟩✅🟩✅", 0, "+0", 0],
    ["a win with no extra but a hint", "✅✅✅✅", 1, "+0", 1],
    ["a win with extra guesses", "🟥✅🟧✅✅🟧✅", 0, "+3", 0],
    ["a win at the guess limit", "🟥🟥🟥🟥🟥✅✅✅✅", 0, "+5", 0],
    ["a loss one away", "✅✅✅🟥🟥🟥🟥🟥🟥", 2, "1 ifrån", 1],
    ["a loss two away", "✅🟩🟧🟧🟧🟧🟧🟧🟧", 0, "2 ifrån", 0],
    ["a loss four away", "🟥🟥🟥🟥🟥🟥🟥🟥🟥", 0, "3+ ifrån", 0],
  ])("counts %s in its row", async (_, emojiLine, hints, outcome, withHints) => {
    const { submit, get } = api();

    const response = await submit([backfilled(emojiLine, { hints })]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const pool = await (await get("/api/daily/50")).json();
    expect(pool.players).toBe(1);
    expect(pool.rows).toContainEqual(poolRow(outcome, 1, withHints));
  });

  test("is a duplicate of a live result for the same trip, which counts instead", async () => {
    const { submit, get } = api();
    await submit([{ format: 1, kind: "daily", trip: 50, guesses: ["B", "C", "D", "E"], hints: 0 }]);

    const response = await submit([backfilled("🟥🟥🟥🟥🟥🟥🟥🟥🟥")]);

    expect(await response.json()).toEqual({ answers: ["duplicate"] });
    expect((await (await get("/api/daily/50")).json()).rows).toContainEqual(poolRow("Perfekt", 1));
  });
});

/** Finished daily games: as played, and the emoji line and hints the device's history keeps. */
const FINISHED_GAMES: [string, { guesses: string[]; hints: number }, string][] = [
  ["a Perfekt", { guesses: ["B", "C", "D", "E"], hints: 0 }, "✅✅✅✅"],
  ["a +0 with a guess ahead of the route", { guesses: ["C", "B", "D", "E"], hints: 0 }, "🟩✅✅✅"],
  ["a win with a hint", { guesses: ["B", "C", "D", "E"], hints: 1 }, "✅✅✅✅"],
  [
    "a loss",
    { guesses: ["B", "X1", "X2", "X3", "X4", "X5", "X6", "X7", "X8"], hints: 0 },
    "✅🟥🟥🟥🟥🟥🟥🟥🟥",
  ],
];

describe("the same finished game sent live and backfilled", () => {
  test.each(FINISHED_GAMES)("counts alike: %s", async (_, game, emojiLine) => {
    const live = api();
    const older = api();
    await live.submit([{ format: 1, kind: "daily", trip: 50, ...game }]);
    await older.submit([backfilled(emojiLine, { hints: game.hints })]);

    const [liveResult] = storedResults(live.sqlite);
    expect(liveResult).toMatchObject({ backfilled: 0 });
    expect(storedResults(older.sqlite)).toEqual([{ ...(liveResult as object), backfilled: 1 }]);
  });

  test.each(FINISHED_GAMES)(
    "changes nothing for an account whose device sends it again: %s",
    async (_, game, emojiLine) => {
      const { signIn, post, get, sqlite, passTime } = api();
      const { gameHeaders } = await signIn();
      const send = async (item: unknown) =>
        (await post("/api/results", JSON.stringify({ items: [item] }), gameHeaders)).json();
      const pool = async () => (await get("/api/daily/50")).json();
      expect(await send({ format: 1, kind: "daily", trip: 50, ...game })).toEqual({
        answers: ["accepted"],
      });
      const stored = storedResults(sqlite);
      const counted = await pool();
      passTime(24 * 60 * 60 * 1000);

      const answer = await send(backfilled(emojiLine, { hints: game.hints }));

      expect(answer).toEqual({ answers: ["duplicate"] });
      expect(storedResults(sqlite)).toEqual(stored);
      expect(await pool()).toEqual(counted);
    },
  );
});

describe("a backfilled entry that isn't plausible", () => {
  test.each([
    ["more guesses than the trip's limit", backfilled("🟥🟥🟥🟥🟥🟥✅✅✅✅")],
    ["more ✅ + 🟩 than the distance", backfilled("✅✅✅🟩✅")],
    ["an empty line", backfilled("")],
    ["a symbol that isn't feedback", backfilled("✅✅⬜✅✅")],
    ["more than three hints", backfilled("✅✅✅✅", { hints: 4 })],
    ["a fractional hint count", backfilled("✅✅✅✅", { hints: 1.5 })],
    ["a trip number not yet opened in any time zone", backfilled("✅✅✅✅", { trip: 58 })],
    ["trip number 0", backfilled("✅✅✅✅", { trip: 0 })],
    ["guesses besides the line", { ...backfilled("✅✅✅✅"), guesses: ["B", "C", "D", "E"] }],
    ["a line that isn't text", { ...backfilled(""), emojiLine: ["✅", "✅", "✅", "✅"] }],
  ])("is rejected for %s and stores nothing", async (_, item) => {
    const { submit, get, sqlite } = api();

    const response = await submit([item]);

    expect(await response.json()).toEqual({ answers: ["rejected"] });
    expect(storedResults(sqlite)).toEqual([]);
    expect((await (await get("/api/daily/50")).json()).players).toBe(0);
  });
});

import { describe, expect, test } from "bun:test";
import { api } from "./testApi";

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

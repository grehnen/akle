import { describe, expect, test } from "bun:test";
import { DAILY_OUTCOMES, type DailyOutcome, type DailyPool } from "../api/contract";
import { poolPercentile } from "./percentile";

/** A pool holding the given number of results per outcome, none with hints. */
function poolOf(results: Partial<Record<DailyOutcome, number>>): DailyPool {
  const rows = DAILY_OUTCOMES.map((outcome) => ({
    outcome,
    results: results[outcome] ?? 0,
    withHints: 0,
  }));
  const players = rows.reduce((total, row) => total + row.results, 0);
  const wins = rows
    .filter((row) => !row.outcome.endsWith("ifrån"))
    .reduce((total, row) => total + row.results, 0);
  return { players, wins, rows };
}

describe("topp X %", () => {
  test("counts a tie with the player: Perfekt with 30 % of the pool is topp 30 %", () => {
    expect(poolPercentile(poolOf({ Perfekt: 3, "+0": 4, "+2": 3 }), "Perfekt")).toBe(30);
  });

  test("counts everyone as good or better, Perfekt ahead of +0", () => {
    // 3 Perfekt + 4 on +0 + 1 on +1, of 10.
    expect(poolPercentile(poolOf({ Perfekt: 3, "+0": 4, "+1": 1, "+2": 2 }), "+1")).toBe(80);
  });

  test("rounds up", () => {
    // 1 of 12 is 8.3 %.
    expect(poolPercentile(poolOf({ Perfekt: 1, "+3": 11 }), "Perfekt")).toBe(9);
  });

  test("counts losses among the players but ranks no loss", () => {
    const pool = poolOf({ "+0": 5, "1 ifrån": 3, "3+ ifrån": 2 });
    expect(poolPercentile(pool, "+0")).toBe(50);
    expect(poolPercentile(pool, "1 ifrån")).toBeUndefined();
  });

  test("shows nothing under 10 players", () => {
    expect(poolPercentile(poolOf({ Perfekt: 9 }), "Perfekt")).toBeUndefined();
    expect(poolPercentile(poolOf({ Perfekt: 10 }), "Perfekt")).toBe(100);
  });
});

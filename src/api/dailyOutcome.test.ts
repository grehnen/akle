import { describe, expect, test } from "bun:test";
import { DAILY_OUTCOMES, type DailyPool } from "./contract";
import { possibleOutcomes, possibleRows } from "./dailyOutcome";

describe("the outcomes a daily trip can have", () => {
  test("stop wins at the guesses its guess limit leaves over the distance", () => {
    expect(possibleOutcomes(3)).toEqual([
      "Perfekt",
      "+0",
      "+1",
      "+2",
      "+3",
      "+4",
      "1 ifrån",
      "2 ifrån",
      "3+ ifrån",
    ]);
    expect(possibleOutcomes(6)).toContain("+5");
    expect(possibleOutcomes(6)).not.toContain("+6");
    expect(possibleOutcomes(13)).toEqual([...DAILY_OUTCOMES]);
  });

  test("stop losses at the distance", () => {
    expect(possibleOutcomes(1).filter((outcome) => outcome.endsWith("ifrån"))).toEqual(["1 ifrån"]);
    expect(possibleOutcomes(2).filter((outcome) => outcome.endsWith("ifrån"))).toEqual([
      "1 ifrån",
      "2 ifrån",
    ]);
  });
});

describe("a pool's possible rows", () => {
  const rows = DAILY_OUTCOMES.map((outcome) => ({ outcome, results: 0, withHints: 0 }));

  test("are every row when the distance isn't known", () => {
    expect(possibleRows({ players: 0, wins: 0, rows })).toEqual(rows);
  });

  test("leave out the rows the trip can't have", () => {
    const pool: DailyPool = { players: 0, wins: 0, rows, distance: 1 };
    expect(possibleRows(pool).map((row) => row.outcome)).toEqual([
      "Perfekt",
      "+0",
      "+1",
      "+2",
      "+3",
      "+4",
      "1 ifrån",
    ]);
  });

  test("keep a row that holds results even if the trip can't have it", () => {
    const counted = rows.map((row) => (row.outcome === "+8" ? { ...row, results: 1 } : row));
    const pool: DailyPool = { players: 1, wins: 1, rows: counted, distance: 3 };
    expect(possibleRows(pool).map((row) => row.outcome)).toContain("+8");
  });
});

import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { api, PLAYER_ID } from "./testApi";

const TRIP = 56;
const ROUTE = ["B", "C", "D", "E"];
const wasted = (count: number) => Array.from({ length: count }, (_, index) => `X${index + 1}`);

const dailyItem = (guesses: string[], hints = 0) => ({
  format: 1,
  kind: "daily",
  trip: TRIP,
  guesses,
  hints,
});

const playerNumber = (number: number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

async function boardOf(
  get: ReturnType<typeof api>["get"],
  { playerId = PLAYER_ID, all = "" } = {},
) {
  const response = await get(`/api/boards/daily/${TRIP}${all}`, { [PLAYER_ID_HEADER]: playerId });
  return response.json();
}

/** Sends each game a minute after the one before, from player 1 on. */
async function submitInTurn(server: ReturnType<typeof api>, items: unknown[]) {
  for (const [index, item] of items.entries()) {
    server.passTime(60_000);
    const response = await server.submit([item], playerNumber(index + 1));
    expect(await response.json()).toEqual({ answers: ["accepted"] });
  }
}

describe("GET /api/boards/daily/<number>", () => {
  test("ranks by outcome, then fewer hints, then who was received first", async () => {
    const server = api();
    await submitInTurn(server, [
      dailyItem(wasted(9)), // 4 away
      dailyItem([...wasted(6), "B", "C", "D"]), // 1 away
      dailyItem([...wasted(1), ...ROUTE], 1),
      dailyItem([...wasted(1), ...ROUTE]),
      dailyItem([...wasted(1), ...ROUTE]),
      dailyItem(ROUTE, 3),
      dailyItem(ROUTE),
    ]);

    const board = await boardOf(server.get, { playerId: playerNumber(5) });

    expect(board.players).toBe(7);
    expect(
      board.rows.map((row: Record<string, unknown>) => [
        row.rank,
        row.perfect,
        row.extra,
        row.away,
        row.hintsUsed,
        row.you,
      ]),
    ).toEqual([
      [1, true, 0, null, 0, false],
      [2, false, 0, null, 3, false],
      [3, false, 1, null, 0, false],
      [4, false, 1, null, 0, true],
      [5, false, 1, null, 1, false],
      [6, false, null, 1, 0, false],
      [7, false, null, 4, 0, false],
    ]);
    expect(board.own).toEqual(board.rows[3]);
  });

  test("ranks the caller below the top 20 as the full board does", async () => {
    const server = api();
    await submitInTurn(server, Array(22).fill(dailyItem(ROUTE)));
    const playerId = playerNumber(22);

    const top = await boardOf(server.get, { playerId });
    const all = await boardOf(server.get, { playerId, all: "/all" });

    expect(top.rows).toHaveLength(20);
    expect(top.own.rank).toBe(22);
    expect(all.rows).toHaveLength(22);
    expect(all.rows[21]).toEqual(top.own);
  });

  test("ranks backfilled results, as finished when they were received", async () => {
    const server = api();
    await submitInTurn(server, [
      dailyItem([...wasted(2), ...ROUTE]),
      { format: 1, kind: "daily-backfill", trip: TRIP, emojiLine: "🟥🟥✅✅✅✅", hints: 0 },
      { format: 1, kind: "daily-backfill", trip: TRIP, emojiLine: "✅✅✅✅", hints: 0 },
    ]);

    const board = await boardOf(server.get, { playerId: playerNumber(2) });

    expect(board.players).toBe(3);
    expect(board.rows).toMatchObject([
      { rank: 1, perfect: true, you: false },
      { rank: 2, extra: 2, you: false },
      { rank: 3, extra: 2, you: true },
    ]);
    expect(board.own).toEqual(board.rows[2]);
  });

  test("reads the board in order from its index", () => {
    const { sqlite } = api();
    const plan = sqlite
      .query<{ detail: string }, []>(
        `EXPLAIN QUERY PLAN SELECT * FROM daily_results AS results
         WHERE results.trip_number = 1 AND results.scoring_version = 1
         ORDER BY won DESC, perfect DESC, extra ASC, away ASC, hints_used ASC, received_at ASC`,
      )
      .all()
      .map(({ detail }) => detail)
      .join("; ");
    expect(plan).toContain("daily_results_ranked");
    expect(plan).not.toContain("TEMP B-TREE");
  });
});

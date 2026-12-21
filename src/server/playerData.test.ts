import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { api, DEC_20, PLAYER_HASH, PLAYER_ID, testEnv } from "./testApi";

const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";

const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const TRIP_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE] });
const ITINERARY_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE, BACK] });

/** One result of each kind: a live daily win, a backfilled daily loss, a trip and an itinerary. */
const ONE_OF_EACH = [
  { format: 1, kind: "daily", trip: 50, guesses: ["B", "X1", "C", "D", "E"], hints: 1 },
  { format: 1, kind: "daily-backfill", trip: 49, emojiLine: "🟥🟥🟥🟥🟥🟥🟥🟥✅", hints: 0 },
  { format: 1, kind: "trip", link: TRIP_LINK, guesses: ROUTE, hints: 0 },
  {
    format: 1,
    kind: "itinerary",
    link: ITINERARY_LINK,
    trips: [
      { guesses: ROUTE, hints: 0, startedAt: DEC_20 - 60_000 },
      { guesses: [...ROUTE].reverse(), hints: 0, startedAt: DEC_20 - 30_000 },
    ],
  },
];

const RECEIVED = new Date(DEC_20).toISOString();

describe("GET /api/player", () => {
  test("exports the player row and every stored result, with pool, values, flags and received time", async () => {
    const { submit, get } = api();
    expect(await (await submit(ONE_OF_EACH)).json()).toEqual({
      answers: ["accepted", "accepted", "accepted", "accepted"],
    });
    await submit([ONE_OF_EACH[0]], OTHER_PLAYER_ID);

    const response = await get("/api/player", { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      player: {
        idHash: PLAYER_HASH,
        firstSeen: "2026-12-20",
        lastSeen: "2026-12-20",
        nickname: null,
      },
      dailyResults: [
        {
          trip: 49,
          scoringVersion: 1,
          won: false,
          extra: null,
          away: 3,
          perfect: false,
          hintsUsed: 0,
          backfilled: true,
          receivedAt: RECEIVED,
        },
        {
          trip: 50,
          scoringVersion: 1,
          won: true,
          extra: 1,
          away: null,
          perfect: false,
          hintsUsed: 1,
          backfilled: false,
          receivedAt: RECEIVED,
        },
      ],
      tripResults: [
        {
          pool: TRIP_LINK,
          scoringVersion: 1,
          won: true,
          extra: 0,
          away: null,
          perfect: true,
          givenUp: false,
          hintsUsed: 0,
          timeouts: 0,
          score: -1,
          time: null,
          receivedAt: RECEIVED,
        },
      ],
      itineraryResults: [
        {
          pool: ITINERARY_LINK,
          scoringVersion: 1,
          tripsWon: 2,
          trips: 2,
          score: -2,
          tieBreakerTime: null,
          receivedAt: RECEIVED,
        },
      ],
    });
  });

  test("answers an unknown ID with nothing, creating no row", async () => {
    const { get, sqlite } = api();

    const response = await get("/api/player", { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(await response.json()).toEqual({
      player: null,
      dailyResults: [],
      tripResults: [],
      itineraryResults: [],
    });
    expect(sqlite.query("SELECT * FROM players").all()).toEqual([]);
  });

  test("needs a player ID", async () => {
    const { get } = api();

    expect((await get("/api/player")).status).toBe(400);
  });
});

describe("DELETE /api/player", () => {
  const remove = (
    worker: ReturnType<typeof api>["worker"],
    d1: ReturnType<typeof api>["d1"],
    headers: Record<string, string>,
  ) =>
    worker.fetch(
      new Request("https://akle.example/api/player", { method: "DELETE", headers }),
      testEnv(d1),
    );

  test("deletes the player and every result row, while the daily counts stay", async () => {
    const { submit, get, worker, d1 } = api();
    await submit(ONE_OF_EACH);
    await submit(ONE_OF_EACH, OTHER_PLAYER_ID);
    const poolsBefore = await Promise.all(
      [49, 50].map(async (trip) => (await get(`/api/daily/${trip}`)).json()),
    );

    const response = await remove(worker, d1, { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(response.status).toBe(204);
    const exported = await (await get("/api/player", { [PLAYER_ID_HEADER]: PLAYER_ID })).json();
    expect(exported).toEqual({
      player: null,
      dailyResults: [],
      tripResults: [],
      itineraryResults: [],
    });
    const poolsAfter = await Promise.all(
      [49, 50].map(async (trip) => (await get(`/api/daily/${trip}`)).json()),
    );
    expect(poolsAfter).toEqual(poolsBefore);
    expect(poolsAfter.map((pool) => pool.players)).toEqual([2, 2]);
    const other = await (await get("/api/player", { [PLAYER_ID_HEADER]: OTHER_PLAYER_ID })).json();
    expect(
      [other.dailyResults, other.tripResults, other.itineraryResults].map((rows) => rows.length),
    ).toEqual([2, 1, 1]);
    const tripBoard = await (await get(`/api/boards/trip/${TRIP_LINK}`)).json();
    expect(tripBoard.players).toBe(1);
  });

  test("answers an unknown ID as done", async () => {
    const { worker, d1 } = api();

    expect((await remove(worker, d1, { [PLAYER_ID_HEADER]: PLAYER_ID })).status).toBe(204);
  });

  test("needs a player ID", async () => {
    const { worker, d1 } = api();

    expect((await remove(worker, d1, {})).status).toBe(400);
  });
});

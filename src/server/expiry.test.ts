import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { api, DEC_20, PLAYER_ID, testEnv } from "./testApi";

const DAY = 24 * 60 * 60 * 1000;
const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";

const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const TRIP_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE] });
const ITINERARY_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE, BACK] });

const TRIP_RESULT = { format: 1, kind: "trip", link: TRIP_LINK, guesses: ROUTE, hints: 0 };

/** One result of each kind, sent at `sentAt`: a live and a backfilled daily, a trip, an itinerary. */
const oneOfEach = (sentAt: number) => [
  { format: 1, kind: "daily", trip: 50, guesses: ["B", "X1", "C", "D", "E"], hints: 1 },
  { format: 1, kind: "daily-backfill", trip: 49, emojiLine: "🟥🟥🟥🟥🟥🟥🟥🟥✅", hints: 0 },
  TRIP_RESULT,
  {
    format: 1,
    kind: "itinerary",
    link: ITINERARY_LINK,
    trips: [
      { guesses: ROUTE, hints: 0, startedAt: sentAt - 60_000 },
      { guesses: [...ROUTE].reverse(), hints: 0, startedAt: sentAt - 30_000 },
    ],
  },
];

const ACCEPTED = { answers: ["accepted", "accepted", "accepted", "accepted"] };

/** Noon UTC on 2027-12-21: 2026-12-20 is 12 months and a day ago, 2026-12-22 a day short of 12. */
const EXPIRY_RUN = Date.UTC(2027, 11, 21, 12, 0);

/** The Worker's API with two players: PLAYER_ID last seen 2026-12-20, OTHER_PLAYER_ID 2026-12-22. */
async function twoPlayers() {
  const harness = api(DEC_20);
  expect(await (await harness.submit(oneOfEach(DEC_20))).json()).toEqual(ACCEPTED);
  harness.passTime(2 * DAY);
  const later = DEC_20 + 2 * DAY;
  expect(await (await harness.submit(oneOfEach(later), OTHER_PLAYER_ID)).json()).toEqual(ACCEPTED);
  const runExpiry = (scheduledTime: number) =>
    harness.worker.scheduled({ scheduledTime }, testEnv(harness.d1));
  const exportOf = async (playerId: string) =>
    (await harness.get("/api/player", { [PLAYER_ID_HEADER]: playerId })).json();
  return { ...harness, runExpiry, exportOf };
}

describe("daily expiry", () => {
  test("deletes a player last seen over 12 months ago with every row, keeping the daily counts", async () => {
    const { runExpiry, exportOf, get } = await twoPlayers();
    const poolsBefore = await Promise.all(
      [49, 50].map(async (trip) => (await get(`/api/daily/${trip}`)).json()),
    );

    await runExpiry(EXPIRY_RUN);

    expect(await exportOf(PLAYER_ID)).toEqual({
      player: null,
      dailyResults: [],
      tripResults: [],
      itineraryResults: [],
    });
    const kept = await exportOf(OTHER_PLAYER_ID);
    expect(kept.player.lastSeen).toBe("2026-12-22");
    expect(
      [kept.dailyResults, kept.tripResults, kept.itineraryResults].map((rows) => rows.length),
    ).toEqual([2, 1, 1]);
    const poolsAfter = await Promise.all(
      [49, 50].map(async (trip) => (await get(`/api/daily/${trip}`)).json()),
    );
    expect(poolsAfter).toEqual(poolsBefore);
    expect(poolsAfter.map((pool) => pool.players)).toEqual([2, 2]);
  });

  test("accepts a later result from an expired ID, creating a fresh players row", async () => {
    const { runExpiry, exportOf, submit, passTime } = await twoPlayers();
    await runExpiry(EXPIRY_RUN);
    passTime(EXPIRY_RUN - (DEC_20 + 2 * DAY));

    const response = await submit([TRIP_RESULT]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const fresh = await exportOf(PLAYER_ID);
    expect(fresh.player).toMatchObject({ firstSeen: "2027-12-21", lastSeen: "2027-12-21" });
    expect([fresh.dailyResults, fresh.tripResults].map((rows) => rows.length)).toEqual([0, 1]);
  });
});

import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { api, DEC_20, FREE_PLAY_WASTED as WASTED, PLAYER_ID } from "./testApi";

const TRIP: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "unlimited" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const linkOf = (...trips: LinkedTrip[]) => encodeLinkPayload({ versionOrdinal: 0, trips });

const playerNumber = (number: number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

describe("GET /api/pools/trip/<payload>", () => {
  const tripItem = (guesses: string[], { hints = 0, givenUp = false } = {}) => ({
    format: 1,
    kind: "trip",
    link: linkOf(TRIP),
    guesses,
    hints,
    ...(givenUp && { givenUp }),
  });

  test("counts every outcome, +9 eller mer included, and names the caller's own", async () => {
    const { submit, get } = api();
    await submit([tripItem(ROUTE)], playerNumber(1));
    await submit([tripItem(ROUTE, { hints: 1 })], playerNumber(2));
    await submit([tripItem([...WASTED, ...ROUTE])]);
    await submit([tripItem([], { givenUp: true })], playerNumber(3));

    const response = await get(`/api/pools/trip/${linkOf(TRIP)}`, {
      [PLAYER_ID_HEADER]: PLAYER_ID,
    });

    const pool = await response.json();
    expect(pool).toMatchObject({ players: 4, wins: 3, own: "+9 eller mer" });
    expect(pool.rows).toHaveLength(14);
    expect(pool.rows.filter((row: { results: number }) => row.results > 0)).toEqual([
      { outcome: "Perfekt", results: 1, withHints: 0 },
      { outcome: "+0", results: 1, withHints: 1 },
      { outcome: "+9 eller mer", results: 1, withHints: 0 },
      { outcome: "3+ ifrån", results: 1, withHints: 0 },
    ]);
  });

  test("an empty pool has no own result, and a payload that isn't a trip is a 404", async () => {
    const { get } = api();
    const empty = await (await get(`/api/pools/trip/${linkOf(TRIP)}`)).json();
    expect(empty).toMatchObject({ players: 0, wins: 0, own: null });
    expect((await get(`/api/pools/trip/${linkOf(TRIP, BACK)}`)).status).toBe(404);
  });
});

describe("GET /api/pools/itinerary/<payload>", () => {
  const link = linkOf(TRIP, BACK);
  const itineraryItem = (won: [boolean, boolean]) => ({
    format: 1,
    kind: "itinerary",
    link,
    trips: [ROUTE, [...ROUTE].reverse()].map((route, index) => ({
      guesses: won[index] ? route : [],
      hints: 0,
      startedAt: DEC_20 - 60_000,
      ...(!won[index] && { givenUp: true }),
    })),
  });

  test("counts players by trips won, from all of them down to none", async () => {
    const { submit, get } = api();
    await submit([itineraryItem([true, true])], playerNumber(1));
    await submit([itineraryItem([true, true])], playerNumber(2));
    await submit([itineraryItem([false, true])]);

    const response = await get(`/api/pools/itinerary/${link}`, { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(await response.json()).toEqual({
      players: 3,
      trips: 2,
      rows: [
        { tripsWon: 2, results: 2 },
        { tripsWon: 1, results: 1 },
        { tripsWon: 0, results: 0 },
      ],
      own: 1,
    });
    expect((await get(`/api/pools/itinerary/${linkOf(TRIP)}`)).status).toBe(404);
  });
});

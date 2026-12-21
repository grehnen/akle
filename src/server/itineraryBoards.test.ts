import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { encodeLinkPayload, type LinkedTrip, type ModeSetting } from "../freePlay/linkPayload";
import { gameDataFrom } from "./gameData";
import { MAX_GUESSES_PER_ITEM } from "../api/contract";
import { api, DEC_20, FREE_PLAY_WASTED as WASTED, PLAYER_ID, testSource } from "./testApi";

const T0 = DEC_20 - 600_000;

/** 0101 → 0105 (distance 3, via 0102–0104) and back, in the modes given. */
const tripsIn = (...modes: ModeSetting[]): LinkedTrip[] =>
  modes.map((mode, index) =>
    index % 2 === 0
      ? { start: "0101", destination: "0105", mode }
      : { start: "0105", destination: "0101", mode },
  );

const STANDARD: ModeSetting = { kind: "standard" };
const TIE_BREAKER: ModeSetting = { kind: "tie-breaker" };

/** The itinerary link payload of `trips` on the first graph version: its `r`, never its title. */
const linkOf = (trips: LinkedTrip[]) => encodeLinkPayload({ versionOrdinal: 0, trips });

const THERE = ["0102", "0103", "0104"];
const BACK = ["0104", "0103", "0102"];

type TripGame = {
  guesses: string[];
  hints?: number;
  givenUp?: true;
  startedAt?: number;
  wonAt?: number;
  guessedAt?: number[];
  endedAt?: number;
};

/** An itinerary item as the app sends it: the link and every trip's game, never an outcome. */
const itineraryItem = (trips: LinkedTrip[], games: TripGame[], link = linkOf(trips)) => ({
  format: 1,
  kind: "itinerary",
  link,
  trips: games.map(({ hints = 0, ...game }) => ({ hints, ...game })),
});

/** A trip won by guessing its route straight off, started at `at`; tie-breaker trips keep `wonAt`. */
const wonStraight = (route: string[], at: number, mode: ModeSetting = STANDARD): TripGame => ({
  guesses: route,
  startedAt: at,
  ...(mode.kind === "tie-breaker" && { wonAt: at + 10_000 }),
});

/** A player ID per number, so a test can field many players. */
const playerNumber = (number: number) =>
  `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

async function boardOf(
  get: ReturnType<typeof api>["get"],
  link: string,
  { playerId = PLAYER_ID, all = false } = {},
) {
  const response = await get(`/api/boards/itinerary/${link}${all ? "/all" : ""}`, {
    [PLAYER_ID_HEADER]: playerId,
  });
  return response.json();
}

describe("POST /api/results with an itinerary", () => {
  test("replays every trip and ranks the itinerary on its link's board", async () => {
    const { submit, get } = api();
    const trips = tripsIn(STANDARD, TIE_BREAKER);

    const response = await submit([
      itineraryItem(trips, [
        { guesses: [THERE[0], WASTED[0], THERE[1], THERE[2]], startedAt: T0 },
        { guesses: BACK, startedAt: T0 + 60_000, wonAt: T0 + 72_345 },
      ]),
    ]);

    expect(await response.json()).toEqual({ answers: ["accepted"] });
    const board = await boardOf(get, linkOf(trips));
    expect(board.players).toBe(1);
    expect(board.rows).toEqual([
      { rank: 1, name: null, you: true, tripsWon: 2, trips: 2, score: 0, tieBreakerTime: 123 },
    ]);
    expect(board.own).toEqual(board.rows[0]);
  });
});

describe("a replayed itinerary", () => {
  test("is rejected whole when one tie-breaker trip was won too fast", async () => {
    const { submit, get } = api();
    const trips = tripsIn(STANDARD, TIE_BREAKER);

    const response = await submit([
      itineraryItem(trips, [
        wonStraight(THERE, T0),
        // Three counted guesses need 1.5 s.
        { guesses: BACK, startedAt: T0 + 60_000, wonAt: T0 + 61_499 },
      ]),
    ]);

    expect(await response.json()).toEqual({ answers: ["rejected"] });
    expect((await boardOf(get, linkOf(trips))).players).toBe(0);
  });

  test("is rejected when a trip's game couldn't have been played", async () => {
    const { submit } = api();
    const trips = tripsIn(STANDARD, STANDARD);

    const response = await submit([
      itineraryItem(trips, [wonStraight(THERE, T0), { guesses: ["0102"], startedAt: T0 }]),
      itineraryItem(trips, [wonStraight(THERE, T0)]),
      itineraryItem(trips, [{ guesses: THERE }, wonStraight(BACK, T0)]),
    ]);

    // Unfinished, a trip short, and a trip without the start every itinerary trip keeps.
    expect(await response.json()).toEqual({ answers: ["rejected", "rejected", "rejected"] });
  });

  test("is rejected unreplayed when its trips hold more guesses than the cap together", async () => {
    const world = gameDataFrom(testSource());
    const replayedVersions: number[] = [];
    const { submit } = api(DEC_20, {
      ...world,
      pinnedVersion: (ordinal, latest) => {
        replayedVersions.push(ordinal);
        return world.pinnedVersion(ordinal, latest);
      },
    });
    const trips = tripsIn(...Array<ModeSetting>(3).fill({ kind: "unlimited" }));
    // Over the cap only together: each trip holds a third of it, plus one.
    const third = MAX_GUESSES_PER_ITEM / 3 + 1;
    const tooMany = (start: number) =>
      Array.from({ length: third }, (_, index) => `G${start + index}`);

    const response = await submit([
      itineraryItem(
        trips,
        [0, 1, 2].map((trip) => ({ guesses: tooMany(trip * third), startedAt: T0 })),
      ),
    ]);

    expect(await response.json()).toEqual({ answers: ["rejected"] });
    expect(replayedVersions).toEqual([]);
  });

  test("counts only the first result per link and player", async () => {
    const { submit, get } = api();
    const trips = tripsIn(STANDARD, STANDARD);

    await submit([itineraryItem(trips, [wonStraight(THERE, T0), wonStraight(BACK, T0)])]);
    const again = await submit([
      itineraryItem(trips, [
        wonStraight([WASTED[0], ...THERE], T0),
        wonStraight([WASTED[0], ...BACK], T0),
      ]),
    ]);

    expect(await again.json()).toEqual({ answers: ["duplicate"] });
    expect((await boardOf(get, linkOf(trips))).own).toMatchObject({ score: -2 });
  });

  test("shares one board with every link of the same trips: the title is never part of it", async () => {
    const { submit, get } = api();
    const trips = tripsIn(STANDARD, STANDARD);
    const games = [wonStraight(THERE, T0), wonStraight(BACK, T0)];

    const titled = await submit([{ ...itineraryItem(trips, games), title: "Kustresan" }]);
    const untitled = await submit([itineraryItem(trips, games)]);

    expect(await titled.json()).toEqual({ answers: ["rejected"] });
    expect(await untitled.json()).toEqual({ answers: ["accepted"] });
    expect((await boardOf(get, linkOf(trips))).players).toBe(1);
  });
});

describe("GET /api/boards/itinerary/<payload>", () => {
  test("ranks by Standing: trips won, then lower score, then shorter time; ties share a rank", async () => {
    const { submit, get, passTime } = api();
    const trips = tripsIn(STANDARD, TIE_BREAKER);
    const lostTieBreaker: TripGame = {
      guesses: [BACK[0]],
      givenUp: true,
      startedAt: T0 + 60_000,
    };
    const tieBreakerIn = (ms: number): TripGame => ({
      guesses: BACK,
      startedAt: T0 + 60_000,
      wonAt: T0 + 60_000 + ms,
    });
    const results: [player: number, games: TripGame[]][] = [
      [1, [wonStraight([WASTED[0], ...THERE], T0), tieBreakerIn(20_000)]], // 2 won, 0, 200
      [2, [wonStraight(THERE, T0), lostTieBreaker]], // 1 won
      [3, [wonStraight(THERE, T0), tieBreakerIn(30_000)]], // 2 won, −2, 300
      [4, [wonStraight(THERE, T0), tieBreakerIn(20_000)]], // 2 won, −2, 200
      [5, [wonStraight(THERE, T0), tieBreakerIn(20_000)]], // ties with 4, received later
    ];
    for (const [player, games] of results) {
      await submit([itineraryItem(trips, games)], playerNumber(player));
      passTime(1_000);
    }

    const board = await boardOf(get, linkOf(trips), { playerId: playerNumber(2) });

    expect(
      board.rows.map(({ rank, you, tripsWon, score, tieBreakerTime }: Record<string, unknown>) => [
        rank,
        you,
        tripsWon,
        score,
        tieBreakerTime,
      ]),
    ).toEqual([
      [1, false, 2, -2, 200],
      [1, false, 2, -2, 200],
      [3, false, 2, -2, 300],
      [4, false, 2, 0, 200],
      // A lost tie-breaker trip counts as 5 minutes; the give-up scores 3 × 2 away.
      [5, true, 1, -1 + 6, 3000 + 0],
    ]);
    expect(board.own).toMatchObject({ rank: 5, tripsWon: 1, trips: 2 });
  });

  test("shows no time for an itinerary without a tie-breaker trip", async () => {
    const { submit, get } = api();
    const trips = tripsIn(STANDARD, STANDARD);

    await submit([itineraryItem(trips, [wonStraight(THERE, T0), wonStraight(BACK, T0)])]);

    expect((await boardOf(get, linkOf(trips))).own).toMatchObject({ tieBreakerTime: null });
  });

  test("lists the top 20, and every row for Visa alla", async () => {
    const { submit, get } = api();
    const trips = tripsIn(STANDARD, STANDARD);
    for (let player = 1; player <= 21; player++) {
      await submit(
        [itineraryItem(trips, [wonStraight(THERE, T0), wonStraight(BACK, T0)])],
        playerNumber(player),
      );
    }

    const top = await boardOf(get, linkOf(trips), { playerId: playerNumber(21) });
    const all = await boardOf(get, linkOf(trips), { playerId: playerNumber(21), all: true });

    expect([top.players, top.rows.length, top.own.you]).toEqual([21, 20, true]);
    expect(all.rows).toHaveLength(21);
  });

  test("answers 404 for a payload that isn't an itinerary", async () => {
    const { get } = api();
    const oneTrip = linkOf(tripsIn(STANDARD));

    expect((await get(`/api/boards/itinerary/${oneTrip}`)).status).toBe(404);
    expect((await get(`/api/boards/itinerary/not-a-payload`)).status).toBe(404);
  });
});

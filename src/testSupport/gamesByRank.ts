import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { DEC_20, FREE_PLAY_WASTED } from "../server/testApi";

/** Results that rank as equals, by the items the app would send for them. */
type Rung = unknown[];

/** One pool of `testApi`'s world, with games of it in rank order. */
export interface RankedPool {
  kind: "daily" | "trip" | "itinerary";
  /** The path of its leaderboard. */
  board: string;
  table: "daily_results" | "trip_results" | "itinerary_results";
  /** Worst first; the games on a rung tie. */
  ladder: Rung[];
}

const WASTED = Array.from({ length: 9 }, (_, index) => `X${index + 1}`);
const ROUTE = ["B", "C", "D", "E"];

/** Daily trip `trip`, from A to F with distance 4 and guess limit 9. */
export function dailyPool(trip: number): RankedPool {
  const live = (guesses: string[], hints = 0) => ({
    format: 1,
    kind: "daily",
    trip,
    guesses,
    hints,
  });
  const backfilled = (emojiLine: string, hints = 0) => ({
    format: 1,
    kind: "daily-backfill",
    trip,
    emojiLine,
    hints,
  });
  return {
    kind: "daily",
    board: `/api/boards/daily/${trip}`,
    table: "daily_results",
    ladder: [
      [live(WASTED), backfilled("🟥🟥🟥🟥🟥🟥🟥🟥🟥")],
      // Still "3+ ifrån" in the distribution, but closer.
      [live(["B", ...WASTED.slice(1)]), backfilled("🟥🟥🟥🟥🟥🟥🟥🟥✅")],
      [live(["B", "C", "D", ...WASTED.slice(3)], 2), backfilled("🟥🟥🟥🟥🟥🟥✅✅✅", 2)],
      [live(["B", "C", "D", ...WASTED.slice(3)]), backfilled("🟧🟥🟥🟥🟥🟥✅✅✅")],
      [live([...WASTED.slice(4), ...ROUTE], 3)],
      [live(["X1", ...ROUTE], 1), backfilled("✅🟥✅✅✅", 1)],
      [live(["X1", ...ROUTE]), live(["B", "X2", "C", "D", "E"]), backfilled("✅🟧✅✅✅")],
      [live(ROUTE, 1), backfilled("✅✅✅✅", 1)],
      [live(["C", "B", "D", "E"]), backfilled("🟩✅✅✅")],
      [live(ROUTE), backfilled("✅✅✅✅")],
    ],
  };
}

const THERE = ["0102", "0103", "0104"];
const BACK = [...THERE].reverse();
const T0 = DEC_20 - 600_000;

/** A tie-breaker free-play trip with distance 3 and no guess limit in reach but by giving up. */
export function tripPool(versionOrdinal = 0): RankedPool {
  const trip: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "tie-breaker" } };
  const link = encodeLinkPayload({ versionOrdinal, trips: [trip] });
  const item = (guesses: string[], end: { seconds: number } | "givenUp", hints = 0) => ({
    format: 1,
    kind: "trip",
    link,
    guesses,
    hints,
    startedAt: T0,
    ...(end === "givenUp" ? { givenUp: true } : { wonAt: T0 + end.seconds * 1000 }),
  });
  const [wasted, other] = FREE_PLAY_WASTED as [string, string];
  return {
    kind: "trip",
    board: `/api/boards/trip/${link}`,
    table: "trip_results",
    ladder: [
      [item([wasted], "givenUp"), item([], "givenUp")],
      [item(["0102", wasted], "givenUp"), item(["0102", other], "givenUp")],
      [item(["0102", "0103"], "givenUp")],
      [item([wasted, ...THERE], { seconds: 90 }), item(THERE, { seconds: 90 }, 1)],
      [item([wasted, ...THERE], { seconds: 30 })],
      [item(["0103", "0102", "0104"], { seconds: 80 })],
      [item(THERE, { seconds: 60 })],
      [item(THERE, { seconds: 20 })],
    ],
  };
}

/** An itinerary there and back, whose way back is a tie-breaker trip. */
export function itineraryPool(): RankedPool {
  const trips: LinkedTrip[] = [
    { start: "0101", destination: "0105", mode: { kind: "standard" } },
    { start: "0105", destination: "0101", mode: { kind: "tie-breaker" } },
  ];
  const link = encodeLinkPayload({ versionOrdinal: 0, trips });
  const lostThere = { guesses: ["0102"], hints: 0, startedAt: T0, givenUp: true };
  const wonThere = (hints = 0) => ({ guesses: THERE, hints, startedAt: T0 });
  const lostBack = { guesses: ["0104"], hints: 0, startedAt: T0 + 60_000, givenUp: true };
  const wonBack = (seconds: number, hints = 0) => ({
    guesses: BACK,
    hints,
    startedAt: T0 + 60_000,
    wonAt: T0 + 60_000 + seconds * 1000,
  });
  const item = (...games: unknown[]) => ({ format: 1, kind: "itinerary", link, trips: games });
  return {
    kind: "itinerary",
    board: `/api/boards/itinerary/${link}`,
    table: "itinerary_results",
    ladder: [
      [item(lostThere, lostBack)],
      [item(lostThere, wonBack(90))],
      [item(lostThere, wonBack(30))],
      [item(wonThere(2), wonBack(30))],
      [item(wonThere(1), wonBack(90)), item(wonThere(), wonBack(90, 1))],
      [item(wonThere(), wonBack(90))],
      [item(wonThere(), wonBack(30))],
    ],
  };
}

import type { DailyTripSource } from "../daily/loadDailyTrip";
import { PLAYER_ID_HEADER } from "../api/contract";
import { migratedD1 } from "../testSupport/sqliteD1";
import { type GameData, gameDataFrom } from "./gameData";
import { createWorker } from "./worker";

/** Noon UTC on 2026-12-20: trip #56 in Sweden, already #57 in the earliest time zone. */
export const DEC_20 = Date.UTC(2026, 11, 20, 12, 0);

/** Every scheduled trip in `testSource` runs from A to F, four kommuner apart. */
export const SCHEDULED_TRIPS = 100;

/**
 * A hand-built world for replaying daily trips: trips #1–#100 all run along the path
 * A–B–C–D–E–F (distance 4: B, C, D, E), and X1–X9 hang off A, each a wasted guess.
 */
export function testSource(): DailyTripSource {
  const wasted = Array.from({ length: 9 }, (_, index) => `X${index + 1}`);
  const path = ["A", "B", "C", "D", "E", "F"];
  let schedule = "trip,start,destination,n\n";
  for (let trip = 1; trip <= SCHEDULED_TRIPS; trip++) schedule += `${trip},A,F,4\n`;
  return {
    scheduleConfig: async () => ({
      epoch: "2026-10-26",
      seed: "test",
      cooldownDays: 30,
      cooldownDaysByGraphVersion: {},
      lanCooldownDays: 3,
      lanCooldownDaysByGraphVersion: {},
    }),
    scheduleChunk: async (chunk) => (chunk === 1 ? schedule : undefined),
    graphVersions: async () => [{ id: "test", startsAtTrip: 1 }],
    graphVersionFiles: async () => ({
      version: { id: "test", startsAtTrip: 1 },
      kommuner: "code,name\n" + [...path, ...wasted].map((code) => `${code},${code}`).join("\n"),
      neighbors:
        "a,b,link\n" +
        [
          ...path.slice(1).map((code, index) => `${path[index]},${code},land`),
          ...wasted.map((code) => `A,${code},land`),
        ].join("\n"),
      shapes: { type: "FeatureCollection", features: [] },
    }),
  };
}

export const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
// SHA-256 of PLAYER_ID, worked out with `printf %s <id> | sha256sum`.
export const PLAYER_HASH = "9ef0d8ece16599940c60087dc8443fcfb973a5be652e2d680eef7c77cb7b59cb";

/** The Worker over a fresh migrated database, the test world and a clock tests can move. */
export function api(startAt = DEC_20, gameData: GameData = gameDataFrom(testSource())) {
  const { d1, sqlite } = migratedD1();
  let now = startAt;
  const worker = createWorker({ clock: () => now, gameData });
  const get = (path: string, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`https://akle.example${path}`, { headers }), { DB: d1 });
  const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(`https://akle.example${path}`, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json", ...headers },
      }),
      { DB: d1 },
    );
  /** Sends results as a player, `PLAYER_ID` unless another is given. */
  const submit = (items: unknown[], playerId = PLAYER_ID) =>
    post("/api/results", JSON.stringify({ items }), { [PLAYER_ID_HEADER]: playerId });
  const passTime = (ms: number) => {
    now += ms;
  };
  return { worker, get, post, submit, passTime, sqlite, d1 };
}

import type { DailyTripSource } from "../daily/loadDailyTrip";
import { PLAYER_ID_HEADER } from "../api/contract";
import { migratedD1 } from "../testSupport/sqliteD1";
import type { D1Database } from "./d1";
import type { Env, RateLimit } from "./env";
import { type GameData, gameDataFrom } from "./gameData";
import { createWorker } from "./worker";

/** Noon UTC on 2026-12-20: trip #56 in Sweden, already #57 in the earliest time zone. */
export const DEC_20 = Date.UTC(2026, 11, 20, 12, 0);

/** Every scheduled trip in `testSource` runs from A to F, four kommuner apart. */
export const SCHEDULED_TRIPS = 100;

/**
 * A free-play trip on `testSource`'s graph: 0101 to 0105 along 0101–0102–0103–0104–0105
 * (distance 3: 0102, 0103, 0104), with 0191–0199 hanging off 0101, each a wasted guess. Its
 * kommuner have SCB-style codes, as a link payload needs.
 */
export const FREE_PLAY_PATH = ["0101", "0102", "0103", "0104", "0105"];
export const FREE_PLAY_WASTED = Array.from({ length: 9 }, (_, index) => `019${index + 1}`);

/** The first trip number of `testSource`'s second graph version, which isn't out on DEC_20. */
export const NEXT_VERSION_TRIP = 58;

/**
 * A hand-built world for replaying games: daily trips #1–#100 all run along the path
 * A–B–C–D–E–F (distance 4: B, C, D, E), and X1–X9 hang off A, each a wasted guess. Beside it
 * lies `FREE_PLAY_PATH` for free-play trips. A second graph version, the same world, starts at
 * `NEXT_VERSION_TRIP`.
 */
export function testSource(): DailyTripSource {
  const wasted = Array.from({ length: 9 }, (_, index) => `X${index + 1}`);
  const path = ["A", "B", "C", "D", "E", "F"];
  const versions = [
    { id: "test", startsAtTrip: 1 },
    { id: "test-next", startsAtTrip: NEXT_VERSION_TRIP },
  ];
  const kommuner = [...path, ...wasted, ...FREE_PLAY_PATH, ...FREE_PLAY_WASTED];
  const links = (line: string[], hanging: string[]) => [
    ...line.slice(1).map((code, index) => `${line[index]},${code},land`),
    ...hanging.map((code) => `${line[0]},${code},land`),
  ];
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
    graphVersions: async () => versions,
    graphVersionFiles: async (id) => ({
      version: versions.find((version) => version.id === id) ?? versions[0],
      kommuner: "code,name\n" + kommuner.map((code) => `${code},${code}`).join("\n"),
      neighbors:
        "a,b,link\n" +
        [...links(path, wasted), ...links(FREE_PLAY_PATH, FREE_PLAY_WASTED)].join("\n"),
      shapes: { type: "FeatureCollection", features: [] },
    }),
  };
}

export const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
// SHA-256 of PLAYER_ID, worked out with `printf %s <id> | sha256sum`.
export const PLAYER_HASH = "9ef0d8ece16599940c60087dc8443fcfb973a5be652e2d680eef7c77cb7b59cb";

/** A rate limit that lets every request through, for tests that aren't about it. */
export const NO_LIMIT: RateLimit = { limit: async () => ({ success: true }) };

/** The Worker's bindings over `db`, with no rate limit to reach. */
export const testEnv = (db: D1Database): Env => ({ DB: db, PLAYER_LIMIT: NO_LIMIT });

/** The Worker over a fresh migrated database, the test world and a clock tests can move. */
export function api(startAt = DEC_20, gameData: GameData = gameDataFrom(testSource())) {
  const { d1, sqlite } = migratedD1();
  let now = startAt;
  const worker = createWorker({ clock: () => now, gameData });
  const get = (path: string, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`https://akle.example${path}`, { headers }), testEnv(d1));
  const post = (path: string, body: BodyInit, headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(`https://akle.example${path}`, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json", ...headers },
      }),
      testEnv(d1),
    );
  /** Any request, for the methods `get` and `post` don't cover. */
  const send = (
    method: string,
    path: string,
    { body, headers = {} }: { body?: BodyInit; headers?: Record<string, string> } = {},
  ) =>
    worker.fetch(
      new Request(`https://akle.example${path}`, { method, body, headers }),
      testEnv(d1),
    );
  /** Sends results as a player, `PLAYER_ID` unless another is given. */
  const submit = (items: unknown[], playerId = PLAYER_ID) =>
    post("/api/results", JSON.stringify({ items }), { [PLAYER_ID_HEADER]: playerId });
  const passTime = (ms: number) => {
    now += ms;
  };
  return { worker, get, post, send, submit, passTime, sqlite, d1 };
}

import { describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { PLAYER_ID_HEADER } from "../api/contract";
import { migratedD1, rowsWritten } from "../testSupport/sqliteD1";
import { gameDataFrom } from "./gameData";
import { NO_LIMIT, testEnv, testSource } from "./testApi";
import { createWorker } from "./worker";

const DAY = 24 * 60 * 60 * 1000;
const DEC_20 = Date.UTC(2026, 11, 20, 12, 0);

function api(startAt = DEC_20) {
  const { d1, sqlite } = migratedD1();
  let now = startAt;
  const worker = createWorker({ clock: () => now, gameData: gameDataFrom(testSource()) });
  const get = (path: string, headers: Record<string, string> = {}) =>
    worker.fetch(new Request(`https://akle.example${path}`, { headers }), testEnv(d1));
  const passTime = (ms: number) => {
    now += ms;
  };
  return { worker, get, passTime, sqlite, d1 };
}

const EMPTY_ROWS = [
  "Perfekt",
  "+0",
  "+1",
  "+2",
  "+3",
  "+4",
  "+5",
  "+6",
  "+7",
  "+8",
  "1 ifrån",
  "2 ifrån",
  "3+ ifrån",
].map((outcome) => ({ outcome, results: 0, withHints: 0 }));

interface StoredDailyResult {
  trip?: number;
  player: string;
  won: boolean;
  extra?: number;
  away?: number;
  perfect?: boolean;
  hints?: number;
}

/** Stores a result the way a submission will: a duplicate (same trip and player) does nothing. */
function storeDailyResult(sqlite: Database, result: StoredDailyResult) {
  sqlite
    .query(
      `INSERT INTO players (id_hash, first_seen, last_seen) VALUES (?1, '2026-12-20', '2026-12-20')
       ON CONFLICT DO NOTHING`,
    )
    .run(result.player);
  sqlite
    .query(
      `INSERT INTO daily_results (trip_number, scoring_version, player_hash, won, extra, away,
         perfect, hints_used, backfilled, received_at)
       VALUES (?1, 1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8) ON CONFLICT DO NOTHING`,
    )
    .run(
      result.trip ?? 12,
      result.player,
      result.won ? 1 : 0,
      result.won ? (result.extra ?? 0) : null,
      result.won ? null : (result.away ?? 1),
      result.perfect ? 1 : 0,
      result.hints ?? 0,
      DEC_20,
    );
}

const poolRow = (outcome: string, results: number, withHints = 0) => ({
  outcome,
  results,
  withHints,
});

describe("GET /api/daily/<number>", () => {
  test("answers an empty pool for a trip nobody has sent", async () => {
    const response = await api().get("/api/daily/12");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toStartWith("application/json");
    expect(await response.json()).toEqual({ players: 0, wins: 0, rows: EMPTY_ROWS, distance: 4 });
  });

  test("leaves out the distance of a trip the schedule doesn't have", async () => {
    const response = await api().get("/api/daily/500");

    expect(await response.json()).toEqual({ players: 0, wins: 0, rows: EMPTY_ROWS });
  });
});

describe("the daily pool's counts", () => {
  test("count each stored result in its row, with hints counted apart", async () => {
    const { get, sqlite } = api();
    storeDailyResult(sqlite, { player: "a", won: true, perfect: true });
    storeDailyResult(sqlite, { player: "b", won: true, extra: 0, hints: 1 });
    storeDailyResult(sqlite, { player: "c", won: true, extra: 2 });
    storeDailyResult(sqlite, { player: "d", won: true, extra: 2, hints: 3 });
    storeDailyResult(sqlite, { player: "e", won: false, away: 1 });
    storeDailyResult(sqlite, { player: "f", won: false, away: 2, hints: 1 });
    storeDailyResult(sqlite, { player: "g", won: false, away: 3 });
    storeDailyResult(sqlite, { player: "h", won: false, away: 7 });
    storeDailyResult(sqlite, { trip: 13, player: "a", won: true, extra: 8 });

    const pool = await (await get("/api/daily/12")).json();

    expect(pool.players).toBe(8);
    expect(pool.wins).toBe(4);
    expect(pool.rows).toContainEqual(poolRow("Perfekt", 1));
    expect(pool.rows).toContainEqual(poolRow("+0", 1, 1));
    expect(pool.rows).toContainEqual(poolRow("+2", 2, 1));
    expect(pool.rows).toContainEqual(poolRow("+8", 0));
    expect(pool.rows).toContainEqual(poolRow("1 ifrån", 1));
    expect(pool.rows).toContainEqual(poolRow("2 ifrån", 1, 1));
    expect(pool.rows).toContainEqual(poolRow("3+ ifrån", 2));
  });

  test("never count a player's second result for the same trip", async () => {
    const { get, sqlite } = api();
    storeDailyResult(sqlite, { player: "a", won: true, extra: 1 });
    storeDailyResult(sqlite, { player: "a", won: false, away: 2 });

    const pool = await (await get("/api/daily/12")).json();

    expect(pool.players).toBe(1);
    expect(pool.rows).toContainEqual(poolRow("+1", 1));
    expect(pool.rows).toContainEqual(poolRow("2 ifrån", 0));
  });

  test("keep a deleted player's results as anonymous numbers", async () => {
    const { get, sqlite } = api();
    storeDailyResult(sqlite, { player: "a", won: true, extra: 1 });
    sqlite.query("DELETE FROM players WHERE id_hash = 'a'").run();

    const pool = await (await get("/api/daily/12")).json();

    expect(sqlite.query("SELECT * FROM daily_results").all()).toEqual([]);
    expect(pool.players).toBe(1);
    expect(pool.rows).toContainEqual(poolRow("+1", 1));
  });
});

const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";
// SHA-256 of PLAYER_ID, worked out with `printf %s <id> | sha256sum`.
const PLAYER_HASH = "9ef0d8ece16599940c60087dc8443fcfb973a5be652e2d680eef7c77cb7b59cb";

function storePlayer(sqlite: Database, idHash: string, lastSeen: string) {
  sqlite
    .query("INSERT INTO players (id_hash, first_seen, last_seen) VALUES (?1, ?2, ?2)")
    .run(idHash, lastSeen);
}

const lastSeen = (sqlite: Database, idHash: string) =>
  sqlite
    .query<{ last_seen: string }, [string]>("SELECT last_seen FROM players WHERE id_hash = ?1")
    .get(idHash)?.last_seen;

describe("the player ID header", () => {
  test.each(["not-a-uuid", "", "3f2b8c1e7a4d4e9fb1c25d6e7f8a9b0c", `${PLAYER_ID}0`])(
    "is refused for good when it isn't a well-formed UUID: %p",
    async (malformed) => {
      const response = await api().get("/api/daily/12", { [PLAYER_ID_HEADER]: malformed });

      expect(response.status).toBe(400);
    },
  );

  test("from an unknown player gets a normal answer and creates no player", async () => {
    const { get, sqlite } = api();

    const response = await get("/api/daily/12", { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ players: 0, wins: 0, rows: EMPTY_ROWS, distance: 4 });
    expect(sqlite.query("SELECT * FROM players").all()).toEqual([]);
  });

  test("marks a known player as seen today, found by the ID's SHA-256 hash", async () => {
    const { get, sqlite } = api();
    storePlayer(sqlite, PLAYER_HASH, "2026-12-01");

    await get("/api/daily/12", { [PLAYER_ID_HEADER]: PLAYER_ID });

    expect(lastSeen(sqlite, PLAYER_HASH)).toBe("2026-12-20");
  });

  test("matches the ID in any letter case", async () => {
    const { get, sqlite } = api();
    storePlayer(sqlite, PLAYER_HASH, "2026-12-01");

    await get("/api/daily/12", { [PLAYER_ID_HEADER]: PLAYER_ID.toUpperCase() });

    expect(lastSeen(sqlite, PLAYER_HASH)).toBe("2026-12-20");
  });

  test("updates last seen at most once per calendar day", async () => {
    const { get, passTime, sqlite } = api(Date.UTC(2026, 11, 20, 0, 5));
    storePlayer(sqlite, PLAYER_HASH, "2026-12-19");
    const asPlayer = { [PLAYER_ID_HEADER]: PLAYER_ID };

    await get("/api/daily/12", asPlayer);
    const writesAfterFirst = rowsWritten(sqlite);
    passTime(23 * 60 * 60 * 1000);
    await get("/api/daily/12", asPlayer);
    await get("/api/daily/11", asPlayer);

    expect(lastSeen(sqlite, PLAYER_HASH)).toBe("2026-12-20");
    expect(rowsWritten(sqlite)).toBe(writesAfterFirst);

    passTime(DAY);
    await get("/api/daily/12", asPlayer);

    expect(lastSeen(sqlite, PLAYER_HASH)).toBe("2026-12-21");
  });
});

describe("routing", () => {
  test.each([
    "/api/daily/0",
    "/api/daily/012",
    "/api/daily/abc",
    "/api/daily/12/x",
    "/api/nope",
    "/fri",
  ])("answers 404 for a path the API doesn't serve: %p", async (path) => {
    expect((await api().get(path)).status).toBe(404);
  });

  test("answers 405 for a method the route doesn't take", async () => {
    const { worker, d1 } = api();

    const response = await worker.fetch(
      new Request("https://akle.example/api/daily/12", { method: "POST", body: "[]" }),
      testEnv(d1),
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });

  test("answers 500 without details when the database fails", async () => {
    const { worker } = api();
    const failing = {
      prepare: () => {
        throw new Error("D1 is down");
      },
      batch: async () => [],
    };

    const response = await worker.fetch(new Request("https://akle.example/api/daily/12"), {
      DB: failing,
      PLAYER_LIMIT: NO_LIMIT,
    });

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("");
  });

  test("checks the player ID before anything is read", async () => {
    const { worker } = api();
    const unreachable = {
      prepare: () => {
        throw new Error("read the database");
      },
      batch: async () => [],
    };

    const response = await worker.fetch(
      new Request("https://akle.example/api/daily/12", { headers: { [PLAYER_ID_HEADER]: "x" } }),
      { DB: unreachable, PLAYER_LIMIT: NO_LIMIT },
    );

    expect(response.status).toBe(400);
  });
});

describe("the database", () => {
  test("never holds the player ID itself", async () => {
    const { get, sqlite } = api();
    storePlayer(sqlite, PLAYER_HASH, "2026-12-01");
    storeDailyResult(sqlite, { player: PLAYER_HASH, won: true, extra: 1 });

    await get("/api/daily/12", { [PLAYER_ID_HEADER]: PLAYER_ID });

    const tables = sqlite
      .query<{ name: string }, []>("SELECT name FROM sqlite_schema WHERE type = 'table'")
      .all();
    const everything = JSON.stringify(
      tables.map(({ name }) => sqlite.query(`SELECT * FROM "${name}"`).all()),
    );
    expect(everything).toContain(PLAYER_HASH);
    expect(everything.toLowerCase()).not.toContain(PLAYER_ID);
  });
});

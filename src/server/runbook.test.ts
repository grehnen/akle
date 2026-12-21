import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLAYER_ID_HEADER } from "../api/contract";
import { cleanNickname } from "../engine/nickname";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { api, DEC_20, PLAYER_HASH, PLAYER_ID } from "./testApi";

const RUNBOOK = readFileSync(join(import.meta.dir, "../../docs/runbook.md"), "utf8");

/** The text under a `##` heading of the runbook, up to the next one. */
function section(heading: string): string {
  const start = RUNBOOK.indexOf(`\n## ${heading}\n`);
  if (start === -1) throw new Error(`The runbook has no section "${heading}"`);
  const end = RUNBOOK.indexOf("\n## ", start + 1);
  return RUNBOOK.slice(start, end === -1 ? undefined : end);
}

/**
 * The SQL of every `cf d1 query --sql "…"` under the heading, in order, with the shell variables
 * it uses filled in.
 */
function sqlIn(heading: string, variables: Record<string, string> = {}): string[] {
  const commands = [...section(heading).matchAll(/--sql "([^"]*)"/g)].map((match) => match[1]!);
  if (commands.length === 0) throw new Error(`The runbook's "${heading}" runs no SQL`);
  return commands.map((sql) =>
    sql.replace(/\$(\w+)/g, (_, name: string) => {
      const value = variables[name];
      if (value === undefined) throw new Error(`No value for $${name} in "${heading}"`);
      return value;
    }),
  );
}

/** Runs one `--sql` as D1 does: every statement in order, in one transaction. */
function runAsBatch(sqlite: Database, sql: string): Record<string, unknown>[][] {
  const statements = sql
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
  return sqlite.transaction(() =>
    statements.map((statement) => sqlite.query<Record<string, unknown>, []>(statement).all()),
  )();
}

const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";

const THERE: LinkedTrip = { start: "0101", destination: "0105", mode: { kind: "standard" } };
const BACK: LinkedTrip = { start: "0105", destination: "0101", mode: { kind: "standard" } };
const ROUTE = ["0102", "0103", "0104"];
const TRIP_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE] });
const ITINERARY_LINK = encodeLinkPayload({ versionOrdinal: 0, trips: [THERE, BACK] });

/** A live daily win with a hint, a backfilled daily loss, a trip and an itinerary. */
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

/** The API over a database where each of the players has sent one result of each kind. */
async function withResultsFrom(...playerIds: string[]) {
  const server = api();
  for (const playerId of playerIds) {
    const answers = await (await server.submit(ONE_OF_EACH, playerId)).json();
    expect(answers).toEqual({ answers: ["accepted", "accepted", "accepted", "accepted"] });
  }
  return server;
}

describe("the maintainer runbook", () => {
  test("works out a player ID's hash as the API stores it, whatever the ID's case", async () => {
    const [line] = section("Working out the hash").match(/^hash=.*$/m) ?? [];
    expect(line).toBeDefined();

    const shell = Bun.spawn(["bash", "-c", `${line}\nprintf %s "$hash"`], {
      env: { ...process.env, id: PLAYER_ID.toUpperCase() },
    });

    expect(await new Response(shell.stdout).text()).toBe(PLAYER_HASH);
  });

  test("exports the player's row and every result row, and nobody else's", async () => {
    const { sqlite } = await withResultsFrom(PLAYER_ID, OTHER_PLAYER_ID);
    const [exportSql] = sqlIn("Export", { hash: PLAYER_HASH });

    const [players, daily, trips, itineraries] = runAsBatch(sqlite, exportSql!);

    expect(players).toEqual([
      { id_hash: PLAYER_HASH, first_seen: "2026-12-20", last_seen: "2026-12-20", nickname: null },
    ]);
    expect(daily!.map((row) => [row.trip_number, row.player_hash, row.backfilled])).toEqual([
      [49, PLAYER_HASH, 1],
      [50, PLAYER_HASH, 0],
    ]);
    expect(trips!.map((row) => [row.pool_key, row.player_hash])).toEqual([
      [TRIP_LINK, PLAYER_HASH],
    ]);
    expect(itineraries!.map((row) => [row.pool_key, row.player_hash])).toEqual([
      [ITINERARY_LINK, PLAYER_HASH],
    ]);
  });

  test("deletes the player as leaving does, keeping their daily results in the counts", async () => {
    const { get, sqlite } = await withResultsFrom(PLAYER_ID, OTHER_PLAYER_ID);
    const poolsBefore = await dailyPools(get);

    for (const sql of sqlIn("Delete", { hash: PLAYER_HASH })) runAsBatch(sqlite, sql);

    expect(await exported(get, PLAYER_ID)).toEqual(NOTHING_STORED);
    expect(await storedCounts(get, OTHER_PLAYER_ID)).toEqual([1, 2, 1, 1]);
    expect(await dailyPools(get)).toEqual(poolsBefore);
    expect((await dailyPools(get)).map((pool) => pool.players)).toEqual([2, 2]);
  });

  test("finds the hash of every player shown under a Smeknamn, with what they have stored", async () => {
    const { sqlite } = await withResultsFrom(PLAYER_ID, OTHER_PLAYER_ID);
    sqlite.run("UPDATE players SET nickname = 'SnabbÄlg7' WHERE id_hash = ?", [PLAYER_HASH]);
    sqlite.run("UPDATE players SET nickname = 'NyfikenFjällräv42' WHERE id_hash != ?", [
      PLAYER_HASH,
    ]);
    const [findSql] = sqlIn("Finding a player by Smeknamn", { nickname: "SnabbÄlg7" });

    const [found] = runAsBatch(sqlite, findSql!);

    expect(found).toEqual([
      {
        id_hash: PLAYER_HASH,
        nickname: "SnabbÄlg7",
        first_seen: "2026-12-20",
        last_seen: "2026-12-20",
        daily_results: 2,
        trip_results: 1,
        itinerary_results: 1,
      },
    ]);
  });

  test("can quote a Smeknamn in SQL, as no saved name contains '", () => {
    expect(section("Finding a player by Smeknamn")).toContain("A Smeknamn can't contain `'`");
    for (const typed of ["O'Brien", "'; DROP TABLE players; --", "Snabb'", "''"]) {
      expect(cleanNickname(typed).kind).toBe("invalid");
    }
  });

  test.each([
    ["sharing every pool with another player", [OTHER_PLAYER_ID]],
    ["alone in their pools", []],
  ])(
    "removes an abusive player %s as if their daily results had never been counted",
    async (_, others) => {
      const removed = await withResultsFrom(PLAYER_ID, ...others);
      const neverSent = await withResultsFrom(...others);

      for (const sql of sqlIn("Removing an abusive player", { hash: PLAYER_HASH })) {
        runAsBatch(removed.sqlite, sql);
      }

      expect(await storedCounts(removed.get, PLAYER_ID)).toEqual([0, 0, 0, 0]);
      expect(await dailyPools(removed.get)).toEqual(await dailyPools(neverSent.get));
      expect(histogram(removed.sqlite)).toEqual(histogram(neverSent.sqlite));
    },
  );

  test("resets the preview database to empty, ready for the migrations again", async () => {
    const { sqlite } = await withResultsFrom(PLAYER_ID);
    const [listSql, dropSql] = sqlIn("Resetting the preview database");

    const [tablesBefore] = runAsBatch(sqlite, listSql!);
    runAsBatch(sqlite, dropSql!);
    const [tablesAfter] = runAsBatch(sqlite, listSql!);

    expect(tablesBefore!.length).toBeGreaterThan(0);
    expect(tablesAfter).toEqual([]);
    expect(sqlite.query("SELECT name FROM sqlite_master").all()).toEqual([]);
    for (const file of readdirSync(MIGRATIONS_DIR).sort()) {
      sqlite.run(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    }
    expect(sqlite.query("SELECT COUNT(*) AS players FROM players").get()).toEqual({ players: 0 });
  });
});

const MIGRATIONS_DIR = join(import.meta.dir, "../../migrations");

/** Every row of `daily_histogram`: a row left at 0 reads as a missing one in the pools. */
const histogram = (sqlite: Database) =>
  sqlite
    .query("SELECT * FROM daily_histogram ORDER BY trip_number, scoring_version, outcome")
    .all();

type Get = ReturnType<typeof api>["get"];

const NOTHING_STORED = { player: null, dailyResults: [], tripResults: [], itineraryResults: [] };

const exported = async (get: Get, playerId: string) =>
  (await get("/api/player", { [PLAYER_ID_HEADER]: playerId })).json();

/** How many players rows, daily, trip and itinerary results the API holds for the player. */
async function storedCounts(get: Get, playerId: string) {
  const data = await exported(get, playerId);
  return [
    data.player ? 1 : 0,
    data.dailyResults.length,
    data.tripResults.length,
    data.itineraryResults.length,
  ];
}

/** The pools of the daily trips `ONE_OF_EACH` sends, #49 and #50, as the app reads them. */
const dailyPools = (get: Get) =>
  Promise.all([49, 50].map(async (trip) => (await get(`/api/daily/${trip}`)).json()));

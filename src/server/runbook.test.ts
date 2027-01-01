import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLAYER_ID_HEADER } from "../api/contract";
import { cleanNickname } from "../engine/nickname";
import { usernameKey } from "../engine/usernameKey";
import { encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { normalizeEmailAddress } from "./accounts/emailAddress";
import { sha256Hex } from "./crypto";
import { api, DEC_20, PLAYER_HASH, PLAYER_ID, type SignedInDevice, TEST_SITE } from "./testApi";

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

const LOSS = "🟥🟥🟥🟥🟥🟥🟥🟥✅";

/** A live daily win with a hint, a backfilled daily loss, a trip and an itinerary. */
const ONE_OF_EACH = [
  { format: 1, kind: "daily", trip: 50, guesses: ["B", "X1", "C", "D", "E"], hints: 1 },
  { format: 1, kind: "daily-backfill", trip: 49, emojiLine: LOSS, hints: 0 },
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

/** What the runbook's line that sets `$name`, under the heading, sets it to in a shell at the root. */
async function shellValue(heading: string, name: string, env: Record<string, string>) {
  const [line] = section(heading).match(new RegExp(`^${name}=\\$.*$`, "m")) ?? [];
  if (!line) throw new Error(`"${heading}" doesn't work out $${name}`);
  const shell = Bun.spawn(["bash", "-c", `${line}\nprintf %s "$${name}"`], {
    cwd: join(import.meta.dir, "../.."),
    env: { ...process.env, ...env },
    stderr: "ignore",
  });
  return new Response(shell.stdout).text();
}

const signedInSubmit = (server: ReturnType<typeof api>, device: SignedInDevice) =>
  server.post("/api/results", JSON.stringify({ items: ONE_OF_EACH }), device.gameHeaders);

/** Every table that holds something about an account, by how many rows `sqlite` has in it. */
const accountRows = (sqlite: Database) =>
  Object.fromEntries(
    [
      "accounts",
      "sessions",
      "passkeys",
      "claimed_players",
      "history_entries",
      "friendships",
      "friend_requests",
      "friend_invites",
      "profile_visibility",
    ].map((table) => [
      table,
      sqlite.query<{ rows: number }, []>(`SELECT COUNT(*) AS rows FROM ${table}`).get()!.rows,
    ]),
  );

/** Ada's account with something in every table, beside Bo, Cy, Di and Ed, whom she knows. */
async function withFullAccount() {
  const server = await withResultsFrom(PLAYER_ID);
  const { sqlite, post, send, signIn } = server;
  const ada = await signIn("Ada");
  const others = {
    bo: await signIn("Bo"),
    cy: await signIn("Cy"),
    di: await signIn("Di"),
    ed: await signIn("Ed"),
  };
  await post("/api/account/device", JSON.stringify({ playerId: PLAYER_ID }), {
    ...ada.gameHeaders,
    Origin: TEST_SITE,
  });
  await post(
    "/api/account/sync",
    JSON.stringify({ revision: null, entries: [{ trip: 49, emojiLine: LOSS, hints: 0 }] }),
    { ...ada.gameHeaders, Origin: TEST_SITE },
  );
  const ask = (from: SignedInDevice, username: string) =>
    post("/api/friends/requests", JSON.stringify({ username }), from.accountHeaders);
  await ask(ada, "Bo");
  await ask(others.bo, "Ada");
  await ask(others.cy, "Ada");
  const { incoming } = await (await server.get("/api/friends", ada.accountHeaders)).json();
  await send("DELETE", `/api/friends/requests/${incoming[0].id}`, { headers: ada.accountHeaders });
  await ask(others.di, "Ada");
  await ask(ada, "Ed");
  await send("POST", "/api/friends/invite", { headers: ada.accountHeaders });
  sqlite.run(
    "INSERT INTO passkeys VALUES ('credential', ?, 'public key', 3, '[\"internal\"]', 1, 2)",
    [ada.id],
  );
  const emailHash = sqlite
    .query<{ email_hash: string }, [string]>("SELECT email_hash FROM accounts WHERE id = ?")
    .get(ada.id)!.email_hash;
  sqlite.run("INSERT INTO login_codes VALUES ('login', ?, 'code', 1, ?, ?, NULL, NULL)", [
    emailHash,
    DEC_20,
    DEC_20 + 600_000,
  ]);
  return { ...server, ada, others, emailHash };
}

describe("the maintainer runbook", () => {
  test("works out a player ID's hash as the API stores it, whatever the ID's case", async () => {
    expect(await shellValue("Working out the hash", "hash", { id: PLAYER_ID.toUpperCase() })).toBe(
      PLAYER_HASH,
    );
  });

  test.each(["Ada@Example.com ", "o'brien$HOME@example.com", "åsa@räksmörgås.example"])(
    "works out the hash of the address %p as login does",
    async (address) => {
      const normalized = normalizeEmailAddress(address);
      expect(normalized).toBeDefined();
      expect(await shellValue("Working out the hash", "email_hash", { address })).toBe(
        await sha256Hex(normalized!),
      );
    },
  );

  test("tells an ID merged into an account, and finds an account by its address", async () => {
    const { sqlite, ada, emailHash } = await withFullAccount();
    const variables = { hash: PLAYER_HASH, email_hash: emailHash };
    const [mergedSql, accountSql] = sqlIn("Working out the hash", variables);

    expect(runAsBatch(sqlite, mergedSql!)).toEqual([[{ merged: 1 }]]);
    expect(runAsBatch(sqlite, accountSql!)).toEqual([
      [{ player_hash: ada.playerHash, username: "Ada", last_seen: "2026-12-20" }],
    ]);
    const [otherSql] = sqlIn("Working out the hash", { ...variables, hash: ada.playerHash });
    expect(runAsBatch(sqlite, otherSql!)).toEqual([[{ merged: 0 }]]);
  });

  test("exports all an account has, but not that someone declined its request", async () => {
    const { sqlite, ada, others, get, send } = await withFullAccount();
    const { incoming } = await (await get("/api/friends", others.ed.accountHeaders)).json();
    await send("DELETE", `/api/friends/requests/${incoming[0].id}`, {
      headers: others.ed.accountHeaders,
    });

    const lists = runAsBatch(sqlite, sqlIn("Export", { hash: ada.playerHash })[0]!);
    const [players, daily, trips, itineraries, accounts, history, passkeys, sessions] = lists;
    const [codes, claimed, friends, received, sent, invites, choices] = lists.slice(8);

    expect(lists).toHaveLength(15);
    expect([daily, trips, itineraries].map((rows) => rows!.length)).toEqual([2, 1, 1]);
    expect(players).toMatchObject([{ id_hash: ada.playerHash, nickname: "Ada" }]);
    expect(accounts).toMatchObject([
      { id: ada.id, notice_date: "2026-12-20", accepts_friend_requests: 1 },
    ]);
    expect(history).toMatchObject([{ trip_number: 49, emoji_line: LOSS }]);
    expect(passkeys).toMatchObject([{ public_key: "public key", counter: 3 }]);
    expect(sessions).toHaveLength(1);
    expect(codes).toMatchObject([{ created_at: DEC_20, attempts: 1 }]);
    expect(claimed).toEqual([{ player_hash: PLAYER_HASH }]);
    expect(friends).toMatchObject([{ username: "Bo" }]);
    expect(received).toEqual([
      { created_at: DEC_20, declined_at: DEC_20, username: "Cy" },
      { created_at: DEC_20, declined_at: null, username: "Di" },
    ]);
    expect(sent).toEqual([{ created_at: DEC_20, username: "Ed" }]);
    expect(invites).toHaveLength(1);
    expect(choices).toEqual([
      {
        account_id: ada.id,
        statistics: "friends",
        recent_trips: "friends",
        answered_at: DEC_20,
      },
    ]);

    const own = await (await get("/api/account/export", ada.accountHeaders)).json();
    expect(own).toMatchObject({
      passkeys: [{ publicKey: "public key", counter: 3, transports: ["internal"] }],
      friendRequests: {
        sent: [{ username: "Ed" }],
        received: [{ username: "Di" }],
        declined: [{ username: "Cy" }],
      },
      invite: { token: invites![0]!.token },
    });
    const secrets = sqlite
      .query<{ hash: string }, []>(
        "SELECT token_hash AS hash FROM sessions UNION SELECT login_hash FROM login_codes",
      )
      .all();
    for (const { hash } of secrets) expect(JSON.stringify(lists)).not.toContain(`"${hash}"`);
  });

  test.each(["Delete", "Removing an abusive player"])(
    "%s takes an account with all it has, and leaves the others'",
    async (heading) => {
      const { sqlite, ada, get } = await withFullAccount();

      for (const sql of sqlIn(heading, { hash: ada.playerHash })) runAsBatch(sqlite, sql);

      expect(accountRows(sqlite)).toEqual({
        accounts: 4,
        sessions: 4,
        passkeys: 0,
        claimed_players: 0,
        history_entries: 0,
        friendships: 0,
        friend_requests: 0,
        friend_invites: 0,
        profile_visibility: 4,
      });
      expect((await get("/api/account", ada.accountHeaders)).status).toBe(401);
      for (const table of ["daily_results", "trip_results", "itinerary_results"]) {
        expect(sqlite.query(`SELECT * FROM ${table}`).all()).toEqual([]);
      }
      expect(sqlite.query("SELECT email_hash, used_at > 0 AS used FROM login_codes").all()).toEqual(
        [{ email_hash: "", used: 1 }],
      );
      const counted = heading === "Delete" ? [1, 1] : [0, 0];
      expect((await dailyPools(get)).map((pool) => pool.players)).toEqual(counted);
    },
  );

  test("renames an account, but not to another's username", async () => {
    const { sqlite, ada, get } = await withFullAccount();
    const rename = async (username: string) => {
      const username_key = await shellValue("Renaming an account", "username_key", { username });
      expect(username_key).toBe(usernameKey(username));
      const variables = { hash: ada.playerHash, username, username_key };
      runAsBatch(sqlite, sqlIn("Renaming an account", variables)[0]!);
    };
    const username = async () =>
      (await (await get("/api/account", ada.accountHeaders)).json()).username;

    await expect(rename("BO")).rejects.toThrow("UNIQUE");
    expect(await username()).toBe("Ada");
    await rename("Spelare17");
    expect(await username()).toBe("Spelare17");
  });

  test("removes an account's results from the counts as if they had never been sent", async () => {
    const server = await withResultsFrom(OTHER_PLAYER_ID);
    const before = histogram(server.sqlite);
    const ada = await server.signIn("Ada");
    await signedInSubmit(server, ada);
    expect(histogram(server.sqlite)).not.toEqual(before);

    const [sql] = sqlIn("Removing an abusive player", { hash: ada.playerHash });
    runAsBatch(server.sqlite, sql!);

    expect(histogram(server.sqlite)).toEqual(before);
  });

  test("exports the player's row and every result row, and nobody else's", async () => {
    const { sqlite } = await withResultsFrom(PLAYER_ID, OTHER_PLAYER_ID);
    const [exportSql] = sqlIn("Export", { hash: PLAYER_HASH });

    const [players, daily, trips, itineraries, ...ofAccount] = runAsBatch(sqlite, exportSql!);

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
    expect(ofAccount.flat()).toEqual([]);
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
        has_account: 0,
        daily_results: 2,
        trip_results: 1,
        itinerary_results: 1,
      },
    ]);
  });

  test("can quote a Smeknamn in SQL, as no saved name contains '", () => {
    expect(section("Finding a player by Smeknamn")).toContain(
      "Neither kind of name can contain `'`",
    );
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

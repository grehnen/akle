import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../../api/contract";
import { dailyPool, itineraryPool, type RankedPool, tripPool } from "../../testSupport/gamesByRank";
import type { D1Database } from "../d1";
import { api, PLAYER_HASH, PLAYER_ID, TEST_SITE, testEnv, type SignedInDevice } from "../testApi";

const OTHER_PLAYER_ID = "0b9a8f7e-6d5c-4b2a-9e4f-d7a1e8c2b3f4";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const POOLS = [dailyPool(50), tripPool(), itineraryPool()].map((pool): [string, RankedPool] => [
  pool.kind,
  pool,
]);

type Server = ReturnType<typeof api>;

const byId = (playerId: string) => ({ [PLAYER_ID_HEADER]: playerId });

const send = (server: Server, headers: Record<string, string>, ...items: unknown[]) =>
  server.post("/api/results", JSON.stringify({ items }), headers);

/** Merges a player into the account a device is signed in to, giving the answer's status. */
async function merge(server: Server, device: SignedInDevice, body: unknown) {
  const response = await server.send("POST", "/api/account/device", {
    headers: { ...device.gameHeaders, ...device.accountHeaders },
    body: JSON.stringify(body),
  });
  return response.status;
}

/** Everything stored that a merge could change. */
const everything = ({ sqlite }: Server) =>
  Object.fromEntries(
    [
      "players",
      "claimed_players",
      "daily_results",
      "trip_results",
      "itinerary_results",
      "daily_histogram",
    ].map((table) => [table, sqlite.query(`SELECT * FROM ${table}`).all()]),
  );

const pool = async (server: Server) => (await server.get("/api/daily/50")).json();

describe.each(POOLS)("merging a device's player into an account: %s", (_, { table, ladder }) => {
  const rows = ({ sqlite }: Server) => sqlite.query(`SELECT * FROM ${table}`).all() as object[];

  test("moves a result the account lacks, as it was", async () => {
    const server = api();
    await send(server, byId(PLAYER_ID), ladder[1]![0]);
    const [result] = rows(server);
    const counts = everything(server).daily_histogram;
    server.passTime(MINUTE);
    const ada = await server.signIn();

    expect(await merge(server, ada, { playerId: PLAYER_ID })).toBe(204);

    expect(rows(server)).toEqual([{ ...result, player_hash: ada.playerHash }]);
    expect(everything(server).daily_histogram).toEqual(counts);
  });

  test("keeps the better of two results, whoever's it is, and the earlier of two equal", async () => {
    const [worse, better] = [ladder[1]!, ladder[2]!];
    for (const [first, second, kept] of [
      [worse[0], better[0], "second"],
      [better[0], worse[0], "first"],
      [better[0], better.at(-1), "first"],
    ] as const) {
      for (const accountFirst of [true, false]) {
        const server = api();
        const ada = await server.signIn();
        const [one, two] = accountFirst
          ? [ada.gameHeaders, byId(PLAYER_ID)]
          : [byId(PLAYER_ID), ada.gameHeaders];
        await send(server, one, first);
        const [firstRow] = rows(server);
        server.passTime(MINUTE);
        await send(server, two, second);
        const secondRow = rows(server).find(
          (row) =>
            (row as { received_at: number }).received_at >
            (firstRow as { received_at: number }).received_at,
        );

        await merge(server, ada, { playerId: PLAYER_ID });

        const expected = kept === "first" ? firstRow : secondRow;
        expect(rows(server)).toEqual([{ ...expected, player_hash: ada.playerHash }]);
      }
    }
  });
});

describe("a merged player", () => {
  /** A device's player and an account with games of the same three pools, in either's favour. */
  async function bothPlayed() {
    const server = api();
    const [daily, trip, itinerary] = [dailyPool(50), tripPool(), itineraryPool()];
    await send(
      server,
      byId(PLAYER_ID),
      daily.ladder[5]![0],
      dailyPool(49).ladder[2]![0],
      trip.ladder[2]![0],
      itinerary.ladder[0]![0],
    );
    server.passTime(DAY);
    const ada = await server.signIn();
    await send(
      server,
      ada.gameHeaders,
      daily.ladder[2]![0],
      trip.ladder[4]![0],
      itinerary.ladder[0]![0],
    );
    return { server, ada };
  }

  test("counts once in the distribution, with the better result and its hints", async () => {
    const { server, ada } = await bothPlayed();
    expect(await pool(server)).toMatchObject({ players: 2, wins: 1 });

    await merge(server, ada, { playerId: PLAYER_ID });

    const { players, wins, rows } = await pool(server);
    expect({ players, wins }).toEqual({ players: 1, wins: 1 });
    expect(rows.filter((row: { results: number }) => row.results > 0)).toEqual([
      { outcome: "+1", results: 1, withHints: 1 },
    ]);
    expect(rows.filter((row: { withHints: number }) => row.withHints !== 0)).toHaveLength(1);
  });

  test("is gone, and the account was first seen when it was", async () => {
    const { server, ada } = await bothPlayed();

    await merge(server, ada, { playerId: PLAYER_ID });

    expect(everything(server)).toMatchObject({
      players: [
        {
          id_hash: ada.playerHash,
          first_seen: "2026-12-20",
          last_seen: "2026-12-21",
          nickname: "Ada",
        },
      ],
      claimed_players: [{ player_hash: PLAYER_HASH, account_id: ada.id }],
    });
  });

  test("doesn't make the account look newer than it is", async () => {
    const server = api();
    const ada = await server.signIn();
    server.passTime(DAY);
    await send(server, byId(PLAYER_ID), dailyPool(50).ladder[0]![0]);

    await merge(server, ada, { playerId: PLAYER_ID });

    expect(everything(server).players).toEqual([
      expect.objectContaining({ id_hash: ada.playerHash, first_seen: "2026-12-20" }),
    ]);
  });

  test("can be merged again, by any of the account's devices, and nothing changes", async () => {
    const { server, ada } = await bothPlayed();
    await merge(server, ada, { playerId: PLAYER_ID });
    const before = everything(server);

    expect(await merge(server, ada, { playerId: PLAYER_ID })).toBe(204);
    const laptop = await server.signIn();
    expect(await merge(server, laptop, { playerId: PLAYER_ID.toUpperCase() })).toBe(204);

    expect(everything(server)).toEqual(before);
  });

  test("can't be merged into another account, which changes nothing", async () => {
    const { server, ada } = await bothPlayed();
    await merge(server, ada, { playerId: PLAYER_ID });
    const bo = await server.signIn("Bo");
    await send(server, bo.gameHeaders, dailyPool(50).ladder[0]![0]);
    const before = everything(server);

    expect(await merge(server, bo, { playerId: PLAYER_ID })).toBe(409);

    expect(everything(server)).toEqual(before);
  });

  test("can send nothing more, even if it never had before", async () => {
    const server = api();
    const ada = await server.signIn();
    expect(await merge(server, ada, { playerId: PLAYER_ID })).toBe(204);
    const before = everything(server);

    const late = await send(server, byId(PLAYER_ID), dailyPool(50).ladder[9]![0]);

    expect(late.status).toBe(401);
    expect(everything(server)).toEqual(before);
  });

  test("keeps results under different scoring versions apart", async () => {
    const { server, ada } = await bothPlayed();
    server.sqlite.run("UPDATE daily_results SET scoring_version = 2 WHERE player_hash = ?", [
      PLAYER_HASH,
    ]);
    const results = () =>
      server.sqlite
        .query("SELECT trip_number, scoring_version, extra, away FROM daily_results ORDER BY 1, 2")
        .values();
    const before = results();
    expect(before).toHaveLength(3);

    await merge(server, ada, { playerId: PLAYER_ID });

    expect(results()).toEqual(before);
  });

  test("leaves every other player's results and counts alone", async () => {
    const { server, ada } = await bothPlayed();
    await send(server, byId(OTHER_PLAYER_ID), dailyPool(50).ladder[5]![0]);
    const others = () =>
      server.sqlite
        .query("SELECT * FROM daily_results WHERE player_hash NOT IN (?, ?)")
        .all(PLAYER_HASH, ada.playerHash);
    const before = others();

    await merge(server, ada, { playerId: PLAYER_ID });

    expect(others()).toEqual(before);
    expect(await pool(server)).toMatchObject({ players: 2, wins: 2 });
  });
});

/** The database, in which `change` lands right after the request's identity check. */
function changingAfterIdentityCheck({ d1 }: Server, change: () => Promise<unknown>): D1Database {
  let checked = false;
  return {
    prepare: (query) => d1.prepare(query),
    async batch<Row>(statements: Parameters<D1Database["batch"]>[0]) {
      const results = await d1.batch<Row>(statements);
      if (!checked) {
        checked = true;
        await change();
      }
      return results;
    },
  };
}

describe("a merge that raced", () => {
  test("a result of the same player: it isn't stored, and counts when sent as the account", async () => {
    const server = api();
    const ada = await server.signIn();
    const { ladder } = dailyPool(50);
    await send(server, byId(PLAYER_ID), dailyPool(49).ladder[3]![0]);
    const items = JSON.stringify({ items: [ladder[4]![0]] });
    const racing = changingAfterIdentityCheck(server, () =>
      merge(server, ada, { playerId: PLAYER_ID }),
    );

    const late = await server.worker.fetch(
      new Request(`${TEST_SITE}/api/results`, {
        method: "POST",
        headers: byId(PLAYER_ID),
        body: items,
      }),
      testEnv(racing),
    );

    expect(late.status).toBe(500);
    expect(await pool(server)).toMatchObject({ players: 0 });
    expect((await send(server, byId(PLAYER_ID), ladder[4]![0])).status).toBe(401);
    const again = await send(server, ada.gameHeaders, ladder[4]![0]);
    expect(await again.json()).toEqual({ answers: ["accepted"] });
    expect(await pool(server)).toMatchObject({ players: 1 });
    expect(everything(server).players).toHaveLength(1);
  });

  test("the account's deletion: the player keeps everything", async () => {
    const server = api();
    const ada = await server.signIn();
    await send(server, byId(PLAYER_ID), dailyPool(50).ladder[4]![0], tripPool().ladder[2]![0]);
    const { players, ...before } = everything(server);
    const racing = changingAfterIdentityCheck(server, async () =>
      server.sqlite.run("DELETE FROM players WHERE id_hash = ?", [ada.playerHash]),
    );

    const response = await server.worker.fetch(
      new Request(`${TEST_SITE}/api/account/device`, {
        method: "POST",
        headers: { ...ada.gameHeaders, ...ada.accountHeaders },
        body: JSON.stringify({ playerId: PLAYER_ID }),
      }),
      testEnv(racing),
    );

    expect(response.status).toBe(500);
    expect(players).toHaveLength(2);
    expect(everything(server)).toMatchObject({
      ...before,
      players: [expect.objectContaining({ id_hash: PLAYER_HASH })],
    });
  });
});

describe("POST /api/account/device", () => {
  test("has nothing to do for a device without a player", async () => {
    const server = api();
    const ada = await server.signIn();

    expect(await merge(server, ada, {})).toBe(204);

    expect(everything(server).claimed_players).toEqual([]);
  });

  test.each([
    ["an ID that isn't a UUID", { playerId: "ada" }, 400],
    ["an ID no header could carry", { playerId: "å\n" }, 400],
    ["an ID that isn't text", { playerId: null }, 400],
    ["a body that isn't an object", [PLAYER_ID], 400],
    ["a body over 1 KB", { playerId: PLAYER_ID, more: "x".repeat(1024) }, 413],
  ])("refuses %s", async (_, body, status) => {
    const server = api();

    expect(await merge(server, await server.signIn(), body)).toBe(status);

    expect(everything(server).claimed_players).toEqual([]);
  });

  test("refuses a tab that names no account, or one it is no longer signed in to", async () => {
    const server = api();
    const ada = await server.signIn("Ada");
    const bo = await server.signIn("Bo");
    const status = async (headers: Record<string, string>) =>
      (
        await server.send("POST", "/api/account/device", {
          headers,
          body: JSON.stringify({ playerId: PLAYER_ID }),
        })
      ).status;

    expect(await status(bo.accountHeaders)).toBe(400);
    expect(await status({ ...ada.gameHeaders, ...bo.accountHeaders })).toBe(401);

    expect(everything(server).claimed_players).toEqual([]);
  });
});

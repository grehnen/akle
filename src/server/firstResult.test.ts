import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../api/contract";
import { dailyPool, itineraryPool, type RankedPool, tripPool } from "../testSupport/gamesByRank";
import { api, PLAYER_ID } from "./testApi";

const POOLS = [dailyPool(50), tripPool(), itineraryPool()].map((pool): [string, RankedPool] => [
  pool.kind,
  pool,
]);
const MINUTE = 60_000;

type Server = ReturnType<typeof api>;

/** Sends one item as whoever `headers` name, and gives its answer. */
async function answerTo(server: Server, headers: Record<string, string>, item: unknown) {
  const response = await server.post("/api/results", JSON.stringify({ items: [item] }), headers);
  const { answers } = (await response.json()) as { answers: string[] };
  return answers[0];
}

/** What a pool's table and the daily distribution hold. */
const stored = ({ sqlite }: Server, { table }: RankedPool) => ({
  results: sqlite.query(`SELECT * FROM ${table}`).all(),
  counts: sqlite.query("SELECT * FROM daily_histogram WHERE results > 0").all(),
});

/** Whose results are sent: an account's from any of its devices, or a player's without one. */
const SENDERS: [string, (server: Server) => Promise<Record<string, string>>][] = [
  ["an account", async (server) => (await server.signIn()).gameHeaders],
  ["a player without an account", async () => ({ [PLAYER_ID_HEADER]: PLAYER_ID })],
];

describe.each(POOLS)("a later result in the same pool: %s", (_, pool) => {
  const { ladder } = pool;

  test.each(SENDERS)("changes nothing for %s, however good it is", async (_name, headersFor) => {
    const server = api();
    const first = await headersFor(server);
    expect(await answerTo(server, first, ladder[1]![0])).toBe("accepted");
    const before = stored(server, pool);
    server.passTime(MINUTE);

    const later = await headersFor(server);
    for (const item of ladder.flat()) {
      expect(await answerTo(server, later, item)).toBe("duplicate");
    }

    expect(stored(server, pool)).toEqual(before);
  });

  test.each(SENDERS)("is a duplicate for %s when sent at once too", async (_name, headersFor) => {
    const server = api();
    const items = [ladder[1]![0], ladder.at(-1)![0], ladder[0]![0]];

    const response = await server.post(
      "/api/results",
      JSON.stringify({ items }),
      await headersFor(server),
    );

    expect(await response.json()).toEqual({ answers: ["accepted", "duplicate", "duplicate"] });
    expect(stored(server, pool).results).toHaveLength(1);
  });
});

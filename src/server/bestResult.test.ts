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

/** What is stored once `item` is the only result ever sent, `after` ms from the start. */
async function storedByOnly(
  pool: RankedPool,
  item: unknown,
  { after = 0, playerHash }: { after?: number; playerHash: string },
) {
  const server = api();
  server.passTime(after);
  const answer = await answerTo(server, { [PLAYER_ID_HEADER]: PLAYER_ID }, item);
  expect(answer).toBe("accepted");
  const { results, counts } = stored(server, pool);
  return { results: [{ ...(results[0] as object), player_hash: playerHash }], counts };
}

describe.each(POOLS)("an account's later result: %s", (_, pool) => {
  const { ladder } = pool;

  test("replaces a worse one, and ranks as received when the better one came", async () => {
    for (let better = 1; better < ladder.length; better++) {
      const [worse, item] = [ladder[better - 1]!.at(-1), ladder[better]![0]];
      const server = api();
      const { gameHeaders, playerHash } = await server.signIn();
      await answerTo(server, gameHeaders, worse);
      server.passTime(MINUTE);

      expect(await answerTo(server, gameHeaders, item)).toBe("accepted");

      expect(stored(server, pool)).toEqual(
        await storedByOnly(pool, item, { after: MINUTE, playerHash }),
      );
    }
  });

  test("changes nothing when it is worse, as good, or the same one again", async () => {
    for (const [rank, rung] of ladder.entries()) {
      const server = api();
      const { gameHeaders } = await server.signIn();
      await answerTo(server, gameHeaders, rung[0]);
      const before = stored(server, pool);
      server.passTime(MINUTE);

      for (const item of ladder.slice(0, rank + 1).flat()) {
        expect(await answerTo(server, gameHeaders, item)).toBe("duplicate");
      }

      expect(stored(server, pool)).toEqual(before);
    }
  });

  test("changes nothing without an account, where the first result counts", async () => {
    const server = api();
    const headers = { [PLAYER_ID_HEADER]: PLAYER_ID };
    await answerTo(server, headers, ladder[1]![0]);
    const before = stored(server, pool);
    server.passTime(MINUTE);

    for (const item of ladder.flat()) {
      expect(await answerTo(server, headers, item)).toBe("duplicate");
    }

    expect(stored(server, pool)).toEqual(before);
  });

  test("counts the best of several sent at once", async () => {
    const server = api();
    const { gameHeaders, playerHash } = await server.signIn();
    const items = [ladder[1]![0], ladder.at(-1)![0], ladder[2]![0]];

    const response = await server.post("/api/results", JSON.stringify({ items }), gameHeaders);

    expect(await response.json()).toEqual({ answers: ["accepted", "accepted", "duplicate"] });
    expect(stored(server, pool)).toEqual(await storedByOnly(pool, items[1], { playerHash }));
  });

  test("moves the account on the leaderboard past those it now beats", async () => {
    const server = api();
    const { gameHeaders } = await server.signIn("Ada");
    await answerTo(server, { [PLAYER_ID_HEADER]: PLAYER_ID }, ladder[1]![0]);
    await answerTo(server, gameHeaders, ladder[0]![0]);
    const own = async () => (await (await server.get(pool.board, gameHeaders)).json()).own.rank;
    expect(await own()).toBe(2);

    await answerTo(server, gameHeaders, ladder[2]![0]);

    expect(await own()).toBe(1);
    expect(await (await server.get(pool.board, gameHeaders)).json()).toMatchObject({ players: 2 });
  });
});

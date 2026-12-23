import { describe, expect, test } from "bun:test";
import { PLAYER_ID_HEADER } from "../../api/contract";
import { dailyOutcome } from "../../api/dailyOutcome";
import { dailyPool, itineraryPool, type RankedPool, tripPool } from "../../testSupport/gamesByRank";
import { sha256Hex } from "../crypto";
import { deletePlayer } from "../playerData";
import { api, DEC_20, testEnv } from "../testApi";

/**
 * Random histories of several devices and accounts, run against the API and against a model of
 * what should count. The model never compares results in SQL or by their columns: it knows only
 * where each game stands on its pool's ladder.
 */

const POOLS = [dailyPool(48), dailyPool(49), dailyPool(50), tripPool(), itineraryPool()];
const TABLES = ["daily_results", "trip_results", "itinerary_results"] as const;
const DEVICES = ["1", "2", "3", "4"].map(
  (digit) => `${digit.repeat(8)}-1111-4111-8111-111111111111`,
);
const USERNAMES = ["Ada", "Bo"];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const RUNS = 60;
const STEPS = 60;

type Row = Record<string, unknown>;
type Table = (typeof TABLES)[number];

/** One game of a pool: where it stands on the ladder, and the row it is stored as. */
interface Game {
  pool: number;
  rung: number;
  item: unknown;
  table: Table;
  /** Without its player and time received. */
  row: Row;
}

/** Every game of every pool, its row as the API stores it for a player with no other result. */
const GAMES: Game[][] = await Promise.all(
  POOLS.map(({ ladder, table }: RankedPool, pool) =>
    Promise.all(
      ladder.flatMap((rung, index) =>
        rung.map(async (item): Promise<Game> => {
          const { submit, sqlite } = api();
          await submit([item]);
          const {
            player_hash: _,
            received_at: __,
            ...row
          } = sqlite.query(`SELECT * FROM ${table}`).get() as Row;
          return { pool, rung: index, item, table, row };
        }),
      ),
    ),
  ),
);

/** Numbers from 0 up to 1, the same ones for the same seed (mulberry32). */
function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

interface Counted {
  game: Game;
  receivedAt: number;
}

/** What should count: each player's one result per pool, and the counts of those who left. */
class Model {
  readonly players = new Map<string, Map<number, Counted>>();
  /** Which account has each merged player, both by hash. */
  readonly claims = new Map<string, string>();
  /** Daily results whose player is gone: they stay in the distribution as anonymous numbers. */
  readonly left: Game[] = [];

  resultsOf(playerHash: string) {
    const results = this.players.get(playerHash) ?? new Map<number, Counted>();
    this.players.set(playerHash, results);
    return results;
  }

  send(playerHash: string, game: Game, receivedAt: number, isAccount: boolean) {
    const results = this.resultsOf(playerHash);
    const counted = results.get(game.pool);
    if (counted && !(isAccount && game.rung > counted.game.rung)) return "duplicate";
    results.set(game.pool, { game, receivedAt });
    return "accepted";
  }

  merge(playerHash: string, accountHash: string) {
    const owner = this.claims.get(playerHash);
    if (owner !== undefined && owner !== accountHash) return 409;
    const mine = this.resultsOf(accountHash);
    for (const [pool, theirs] of this.players.get(playerHash) ?? []) {
      const own = mine.get(pool);
      const wins =
        !own ||
        theirs.game.rung > own.game.rung ||
        (theirs.game.rung === own.game.rung && theirs.receivedAt < own.receivedAt);
      if (wins) mine.set(pool, theirs);
    }
    this.players.delete(playerHash);
    this.claims.set(playerHash, accountHash);
    return 204;
  }

  remove(playerHash: string) {
    for (const { game } of this.players.get(playerHash)?.values() ?? []) {
      if (game.table === "daily_results") this.left.push(game);
    }
    this.players.delete(playerHash);
    for (const [merged, owner] of this.claims) if (owner === playerHash) this.claims.delete(merged);
  }

  rows(table: Table): Row[] {
    return [...this.players].flatMap(([player_hash, results]) =>
      [...results.values()]
        .filter(({ game }) => game.table === table)
        .map(({ game, receivedAt }) => ({ ...game.row, player_hash, received_at: receivedAt })),
    );
  }
}

/** Daily result rows counted by trip and distribution row, as `daily_histogram` should have them. */
function recount(rows: Row[]) {
  const counts: Record<string, { results: number; withHints: number }> = {};
  for (const row of rows) {
    const outcome = dailyOutcome({
      won: row.won === 1,
      perfect: row.perfect === 1,
      extra: (row.extra as number | null) ?? undefined,
      away: (row.away as number | null) ?? undefined,
    });
    const count = (counts[`#${row.trip_number} ${outcome}`] ??= { results: 0, withHints: 0 });
    count.results++;
    if ((row.hints_used as number) > 0) count.withHints++;
  }
  return counts;
}

const inOrder = (rows: Row[]) =>
  rows
    .map((row) => JSON.stringify(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1))))
    .sort();

/** Runs one random history, checking everything stored after every step. */
async function run(seed: number, { removals }: { removals: boolean }) {
  const random = randomFrom(seed);
  const below = (limit: number) => Math.floor(random() * limit);
  const oneOf = <Item>(items: readonly Item[]) => items[below(items.length)]!;

  const server = api();
  const { sqlite } = server;
  const model = new Model();
  let now = DEC_20;
  const hashes = new Map(
    await Promise.all(DEVICES.map(async (id) => [id, await sha256Hex(id)] as const)),
  );
  const seen = { merges: 0, repeats: 0, conflicts: 0, replaced: 0, late: 0, removed: 0 };

  const passTime = (ms: number) => {
    now += ms;
    server.passTime(ms);
  };
  const wait = () => passTime(oneOf([0, 0, 1, MINUTE, DAY]));

  const send = async (headers: Record<string, string>, hash: string, isAccount: boolean) => {
    const games = Array.from({ length: 1 + below(3) }, () => oneOf(oneOf(GAMES)));
    const body = JSON.stringify({ items: games.map(({ item }) => item) });
    // Now and then the reply is lost, and the same results go out again.
    const attempts = random() < 0.2 ? 2 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const response = await server.post("/api/results", body, headers);
      if (!isAccount && model.claims.has(hash)) {
        seen.late++;
        expect(response.status).toBe(401);
        continue;
      }
      const had = new Set(model.players.get(hash)?.keys());
      const answers = games.map((game) => model.send(hash, game, now, isAccount));
      seen.replaced += games.filter(
        ({ pool }, index) => answers[index] === "accepted" && had.has(pool),
      ).length;
      expect(await response.json()).toEqual({ answers });
      if (random() < 0.5) wait();
    }
  };

  const steps: [weight: number, step: () => Promise<void>][] = [
    [
      6,
      async () => {
        const id = oneOf(DEVICES);
        await send({ [PLAYER_ID_HEADER]: id }, hashes.get(id)!, false);
      },
    ],
    [
      6,
      async () => {
        const { gameHeaders, playerHash } = await server.signIn(oneOf(USERNAMES));
        await send(gameHeaders, playerHash, true);
      },
    ],
    [
      2,
      async () => {
        const id = oneOf(DEVICES);
        const hash = hashes.get(id)!;
        const account = await server.signIn(oneOf(USERNAMES));
        model.resultsOf(account.playerHash);
        if (model.claims.get(hash) === account.playerHash) seen.repeats++;
        const status = model.merge(hash, account.playerHash);
        if (status === 409) seen.conflicts++;
        else seen.merges++;
        const response = await server.post(
          "/api/account/device",
          JSON.stringify({ playerId: id }),
          { ...account.gameHeaders, ...account.accountHeaders },
        );
        expect(response.status).toBe(status);
      },
    ],
  ];
  if (removals) {
    steps.push(
      [
        0.5,
        async () => {
          // A player leaves global stats.
          const id = oneOf(DEVICES);
          const response = await server.send("DELETE", "/api/player", {
            headers: { [PLAYER_ID_HEADER]: id },
          });
          expect(response.status).toBe(model.claims.has(hashes.get(id)!) ? 401 : 204);
          if (response.status === 204) model.remove(hashes.get(id)!);
          seen.removed++;
        },
      ],
      [
        0.5,
        async () => {
          // An account is deleted: its player goes, and the rest with it.
          const { playerHash } = await server.signIn(oneOf(USERNAMES));
          await deletePlayer(server.d1, { idHash: playerHash });
          model.remove(playerHash);
          seen.removed++;
        },
      ],
      [
        0.5,
        async () => {
          // The cron, a year after a day that some players have been seen since and some haven't.
          const day = new Date(now - below(3) * DAY).toISOString().slice(0, 10);
          const expired = sqlite
            .query<{ id_hash: string }, [string]>("SELECT id_hash FROM players WHERE last_seen < ?")
            .all(day);
          const scheduledTime = Date.parse(`${Number(day.slice(0, 4)) + 1}${day.slice(4)}`);
          await server.worker.scheduled({ scheduledTime }, testEnv(server.d1));
          for (const { id_hash } of expired) model.remove(id_hash);
          seen.removed += expired.length;
        },
      ],
    );
  }
  const total = steps.reduce((sum, [weight]) => sum + weight, 0);

  for (let step = 0; step < STEPS; step++) {
    let drawn = random() * total;
    await steps.find(([weight]) => (drawn -= weight) < 0)![1]();
    wait();

    for (const table of TABLES) {
      const stored = sqlite.query<Row, []>(`SELECT * FROM ${table}`).all();
      expect(inOrder(stored)).toEqual(inOrder(model.rows(table)));
    }
    const claims = sqlite
      .query(
        `SELECT claimed_players.player_hash, accounts.player_hash FROM claimed_players
         JOIN accounts ON accounts.id = account_id ORDER BY 1`,
      )
      .values();
    expect(claims).toEqual([...model.claims].sort());
    const counts = Object.fromEntries(
      sqlite
        .query<Row, []>(
          "SELECT * FROM daily_histogram WHERE results <> 0 OR results_with_hints <> 0",
        )
        .all()
        .map((row) => [
          `#${row.trip_number} ${row.outcome}`,
          { results: row.results, withHints: row.results_with_hints },
        ]),
    );
    const daily = sqlite.query<Row, []>("SELECT * FROM daily_results").all();
    expect(counts).toEqual(recount([...daily, ...model.left.map(({ row }) => row)]));
    if (!removals) expect(model.left).toEqual([]);
  }
  return seen;
}

/** Runs many histories and makes sure that between them everything of interest happened. */
async function runAll(removals: boolean) {
  const total: Record<string, number> = {};
  for (let seed = 1; seed <= RUNS; seed++) {
    let seen;
    try {
      seen = await run(seed, { removals });
    } catch (cause) {
      throw new Error(`Failed for seed ${seed}`, { cause });
    }
    for (const [event, times] of Object.entries(seen)) total[event] = (total[event] ?? 0) + times;
  }
  for (const [event, times] of Object.entries(total)) {
    if (event !== "removed" || removals) expect([event, times > RUNS / 2]).toEqual([event, true]);
  }
}

describe("whatever players and accounts send, and whenever they merge", () => {
  test("one result per pool counts, and the distribution equals a recount", async () => {
    await runAll(false);
  });

  test("those who leave or expire stay in the distribution, and only there", async () => {
    await runAll(true);
  });
});

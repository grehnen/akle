import { type Leaderboard, LEADERBOARD_TOP, type LeaderboardRowBase } from "../api/contract";
import type { D1Database, D1PreparedStatement, D1Value } from "./d1";
import type { Player } from "./player";
import { SCORING_VERSION } from "./scoringVersion";

/** What a board row holds of its result, without its rank, name and whether it's the caller's. */
export type RowFields<Row extends LeaderboardRowBase> = Omit<Row, keyof LeaderboardRowBase>;

/** A result's field as its table stores it: its column, a boolean as a 0/1 `flag`. */
export type StoredField<Fields> = { field: keyof Fields & string; column: string; flag?: true };

/**
 * A results table a leaderboard is read from. Every such table has its pool's column (`pool_key`
 * unless `poolColumn` names another), `scoring_version`, `player_hash` and `received_at`, and an
 * index on (pool, scoring_version, ...ranking, received_at) that serves the board in order.
 */
export type BoardTable<Fields> = {
  table: string;
  /** The column holding a result's pool; `pool_key` by default. */
  poolColumn?: string;
  /** The columns that rank a result, best first; results equal in all of them tie. */
  ranking: Ranking;
  /** Every field a result stores besides those every such table has, in column order. */
  fields: StoredField<Fields>[];
  /** Columns a result also fills in that no board shows. */
  hiddenColumns?: string[];
};

type Ranking = { column: string; direction: "ASC" | "DESC" }[];

type Board<Fields> = Leaderboard<Fields & LeaderboardRowBase>;

/** A stored result's fields, read from its table's columns. */
export function storedFields<Fields>(board: BoardTable<Fields>, record: Record<string, unknown>) {
  return Object.fromEntries(
    board.fields.map(({ field, column, flag }) => [
      field,
      flag ? record[column] === 1 : record[column],
    ]),
  ) as Fields;
}

/** The column holding a result's pool. */
export const poolColumnOf = <Fields>({ poolColumn = "pool_key" }: BoardTable<Fields>) => poolColumn;

/** Every column that makes up a result, whoever's it is and whichever pool it is in. */
export const resultColumns = <Fields>({ fields, hiddenColumns = [] }: BoardTable<Fields>) => [
  ...fields.map(({ column }) => column),
  ...hiddenColumns,
  "received_at",
];

/** The columns that say how good a result is: its ranking without the time it was received. */
export const meritsOf = <Fields>({ ranking }: BoardTable<Fields>) =>
  ranking.filter(({ column }) => column !== "received_at");

/**
 * What an insert does when the player already has a result in the pool: nothing for a player
 * without an account, whose first result counts. An account's best counts: a result that ranks
 * ahead replaces the old one, time received included. That time itself never makes one better, so
 * an equal result, or the same one sent again, changes nothing.
 */
export function onExistingResult<Fields>(board: BoardTable<Fields>, player: Player): string {
  if (player.accountId === undefined) return "ON CONFLICT DO NOTHING";
  const replaced = resultColumns(board).map((column) => `${column} = excluded.${column}`);
  return `ON CONFLICT (${poolColumnOf(board)}, scoring_version, player_hash)
    DO UPDATE SET ${replaced.join(", ")} WHERE ${ranksAhead(meritsOf(board), "excluded", board.table)}`;
}

/**
 * The insert for a result under the current scoring version. It hits the unique key when the
 * player already has one for the pool, and then follows `onExistingResult`; it returns a row only
 * when it stored the result.
 */
export function insertResult<Fields>(
  db: D1Database,
  board: BoardTable<Fields>,
  player: Player,
  result: Fields & { poolKey: string },
  receivedAt: number,
): D1PreparedStatement {
  const columns = board.fields.map(({ column }) => column);
  const values = board.fields.map(({ field, flag }) =>
    flag ? (result[field] ? 1 : 0) : (result[field] as D1Value),
  );
  // The pool, scoring version, player and time received besides the result's own columns.
  const placeholders = Array.from({ length: columns.length + 4 }, (_, index) => `?${index + 1}`);
  return db
    .prepare(
      `INSERT INTO ${board.table} (pool_key, scoring_version, player_hash, ${columns.join(", ")},
         received_at)
       VALUES (${placeholders.join(", ")})
       ${onExistingResult(board, player)} RETURNING pool_key`,
    )
    .bind(result.poolKey, SCORING_VERSION, player.idHash, ...values, receivedAt);
}

/** The players of the account whose player is ?3 and of its friends; none without an account. */
const CALLER_AND_FRIENDS = `
  SELECT player_hash FROM accounts WHERE player_hash = ?3
  UNION ALL
  SELECT friends.player_hash FROM accounts
    JOIN friendships ON friendships.account_id = accounts.id
    JOIN accounts AS friends ON friends.id = friendships.friend_id
  WHERE accounts.player_hash = ?3`;

/**
 * A pool's board: its player count, its top rows (every row with `all`) and the caller's own
 * row, each with its rank, and the caller's saved Smeknamn. Results that tie share a rank and
 * keep the order they were received in. A row's name is its player's Smeknamn, null for a player
 * without one. With `friendsOnly` the board is the caller's account and its friends, as if nobody
 * else had played.
 */
export async function readLeaderboard<Fields>(
  db: D1Database,
  board: BoardTable<Fields>,
  poolKey: string | number,
  player: Player | undefined,
  { all = false, friendsOnly = false } = {},
): Promise<Board<Fields>> {
  const { table, ranking } = board;
  // A board that ranks by the time received has it in its ranking already.
  const order = [
    ...ranking.map(({ column, direction }) => `${column} ${direction}`),
    ...(ranking.some(({ column }) => column === "received_at") ? [] : ["received_at ASC"]),
  ].join(", ");
  const selected = [...ranking.map(({ column }) => column), ...board.fields.map((f) => f.column)]
    .filter((column, index, columns) => columns.indexOf(column) === index)
    .map((column) => `results.${column} AS ${column}`)
    .join(", ");
  const ownHash: D1Value = player?.idHash ?? null;
  const inPool = (alias: string) =>
    `${alias}.${poolColumnOf(board)} = ?1 AND ${alias}.scoring_version = ?2${
      friendsOnly ? ` AND ${alias}.player_hash IN (${CALLER_AND_FRIENDS})` : ""
    }`;
  const pool = inPool("results");

  const [counted, listed, owned, caller] = await db.batch([
    db
      .prepare(`SELECT COUNT(*) AS players FROM ${table} AS results WHERE ${pool}`)
      .bind(poolKey, SCORING_VERSION, ...(friendsOnly ? [ownHash] : [])),
    db
      .prepare(
        `SELECT ${selected}, players.nickname AS name, results.player_hash = ?3 AS you
         FROM ${table} AS results JOIN players ON players.id_hash = results.player_hash
         WHERE ${pool} ORDER BY ${order} LIMIT ?4`,
      )
      .bind(poolKey, SCORING_VERSION, ownHash, all ? -1 : LEADERBOARD_TOP),
    db
      .prepare(
        `SELECT ${selected}, players.nickname AS name, 1 AS you,
           (SELECT COUNT(*) FROM ${table} AS better
            WHERE ${inPool("better")}
              AND ${ranksAhead(ranking, "better", "results")}) + 1 AS rank
         FROM ${table} AS results JOIN players ON players.id_hash = results.player_hash
         WHERE ${pool} AND results.player_hash = ?3`,
      )
      .bind(poolKey, SCORING_VERSION, ownHash),
    db.prepare("SELECT nickname FROM players WHERE id_hash = ?1").bind(ownHash),
  ]);

  const toRow = (record: Record<string, unknown>, rank: number) => ({
    rank,
    name: typeof record.name === "string" ? record.name : null,
    you: record.you === 1,
    ...storedFields(board, record),
  });
  let rank = 0;
  let previous: Record<string, unknown> | undefined;
  const rows = listed.results.map((record, index) => {
    if (!previous || ranking.some(({ column }) => record[column] !== previous![column])) {
      rank = index + 1;
    }
    previous = record;
    return toRow(record, rank);
  });
  const own = owned.results[0];
  const savedName = caller.results[0]?.nickname;
  return {
    players: Number(counted.results[0]?.players ?? 0),
    rows,
    own: own ? toRow(own, Number(own.rank)) : null,
    nickname: typeof savedName === "string" ? savedName : null,
  };
}

/**
 * The SQL condition that row `ahead` ranks strictly ahead of row `behind`, both named by their
 * alias: it is ahead in the first ranking column they differ in. A NULL never compares, so NULLs
 * tie with each other.
 */
export function ranksAhead(ranking: Ranking, ahead: string, behind: string): string {
  const conditions = ranking.map(({ column, direction }, index) => {
    const equalBefore = ranking
      .slice(0, index)
      .map((earlier) => `${ahead}.${earlier.column} IS ${behind}.${earlier.column}`);
    const isAhead = `${ahead}.${column} ${direction === "DESC" ? ">" : "<"} ${behind}.${column}`;
    return `(${[...equalBefore, isAhead].join(" AND ")})`;
  });
  return `(${conditions.join(" OR ")})`;
}

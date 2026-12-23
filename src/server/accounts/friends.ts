import {
  type AccountName,
  type FriendRequestResponse,
  type FriendsResponse,
  MAX_FRIENDS,
  MAX_WAITING_REQUESTS,
} from "../../api/accountContract";
import { usernameKey } from "../../engine/usernameKey";
import { sha256Hex } from "../crypto";
import type { D1Database, D1PreparedStatement, D1Value } from "../d1";

/*
 * A request is a row from its sender to its receiver, in one of three states:
 *
 * - waiting: `declined_at` is NULL;
 * - declined: `declined_at` is set. The receiver no longer sees it; the sender sees it waiting;
 * - declined, then taken back: `created_at` is 0 as well. Now the sender doesn't see it either, but
 *   the row stays, so that asking again brings back a declined request and not a new one.
 *
 * So `created_at > 0` is what the sender sees, and `declined_at IS NULL` what the receiver does.
 * Every change checks what it relies on inside its own transaction, as two can come at once.
 */

/** How becoming friends went; `limit` when either already has `MAX_FRIENDS`. */
export type FriendshipResult = "friends" | "limit" | "gone";

const ARE_FRIENDS = "EXISTS (SELECT 1 FROM friendships WHERE account_id = ?1 AND friend_id = ?2)";
/** Whether ?1 asks ?2, as ?1 sees it. */
const ASKING = `EXISTS (SELECT 1 FROM friend_requests
  WHERE from_id = ?1 AND to_id = ?2 AND created_at > 0)`;
/** Whether ?2 asks ?1, as ?2 sees it: ?1 may have declined, which ?2 isn't told. */
const ASKED = `EXISTS (SELECT 1 FROM friend_requests
  WHERE from_id = ?2 AND to_id = ?1 AND created_at > 0)`;
/** Whether a request from ?2 waits for ?1's answer. */
const WAITING_FOR_ANSWER = `EXISTS (SELECT 1 FROM friend_requests
  WHERE from_id = ?2 AND to_id = ?1 AND declined_at IS NULL)`;

const hasRoom = (account: string) =>
  `(SELECT COUNT(*) FROM friendships WHERE account_id = ${account}) < ${MAX_FRIENDS}`;

/**
 * The ID `viewer` knows another player by: the same each time, but different for every viewer, and
 * no way to find the account's own ID.
 */
const idFor = (viewer: string, other: string) => sha256Hex(`${viewer}:${other}`);

/** The account that `viewer` knows by `id`, among those its lists can show. */
async function accountKnownAs(
  db: D1Database,
  viewer: string,
  id: string,
): Promise<string | undefined> {
  const { results } = await db
    .prepare(
      `SELECT friend_id AS other FROM friendships WHERE account_id = ?1
       UNION SELECT from_id FROM friend_requests WHERE to_id = ?1
       UNION SELECT to_id FROM friend_requests WHERE from_id = ?1`,
    )
    .bind(viewer)
    .all<{ other: string }>();
  const ids = await Promise.all(results.map(({ other }) => idFor(viewer, other)));
  return results[ids.indexOf(id)]?.other;
}

/**
 * Makes `me` and `other` friends if `agreed` holds and both have room, and clears every request
 * between friends. `agreed` is SQL on ?1 (`me`), ?2 (`other`) and ?4 on, for `values`.
 */
const becomeFriends = (
  db: D1Database,
  me: string,
  other: string,
  now: number,
  agreed: string,
  values: D1Value[] = [],
): D1PreparedStatement[] => [
  db
    .prepare(
      `INSERT INTO friendships (account_id, friend_id, created_at)
       SELECT side, other_side, ?3
       FROM (SELECT ?1 AS side, ?2 AS other_side UNION ALL SELECT ?2, ?1)
       WHERE ${agreed} AND ${hasRoom("?1")} AND ${hasRoom("?2")}
       ON CONFLICT DO NOTHING`,
    )
    .bind(me, other, now, ...values),
  db
    .prepare(
      `DELETE FROM friend_requests
       WHERE ((from_id = ?1 AND to_id = ?2) OR (from_id = ?2 AND to_id = ?1)) AND ${ARE_FRIENDS}`,
    )
    .bind(me, other),
];

/** An account's friends and requests, each oldest first. */
export async function readFriends(db: D1Database, me: string): Promise<FriendsResponse> {
  const listed = (table: string, other: string, condition: string) =>
    db
      .prepare(
        `SELECT accounts.id, players.nickname AS username, ${table}.created_at AS time
         FROM ${table} JOIN accounts ON accounts.id = ${table}.${other}
           JOIN players ON players.id_hash = accounts.player_hash
         WHERE ${condition} ORDER BY time, accounts.id`,
      )
      .bind(me);
  const [friends, incoming, outgoing] = await db.batch<AccountName & { time: number }>([
    listed("friendships", "friend_id", "account_id = ?1"),
    listed("friend_requests", "from_id", "to_id = ?1 AND declined_at IS NULL"),
    listed("friend_requests", "to_id", "from_id = ?1 AND friend_requests.created_at > 0"),
  ]);
  const requests = (rows: (AccountName & { time: number })[]) =>
    Promise.all(
      rows.map(async ({ id, username, time }) => ({
        id: await idFor(me, id),
        username,
        sentAt: time,
      })),
    );
  return {
    friends: await Promise.all(
      friends!.results.map(async ({ id, username, time }) => ({
        id: await idFor(me, id),
        username,
        since: time,
      })),
    ),
    incoming: await requests(incoming!.results),
    outgoing: await requests(outgoing!.results),
    invite: null,
  };
}

/** Asks the player with that username, or accepts if they are asking already. */
export async function requestFriend(
  db: D1Database,
  me: string,
  username: string,
  now: number,
): Promise<FriendRequestResponse["status"] | "yourself" | "unknown" | "limit"> {
  const found = await db
    .prepare("SELECT id FROM accounts WHERE username_key = ?1")
    .bind(usernameKey(username))
    .first<{ id: string }>();
  if (!found) return "unknown";
  if (found.id === me) return "yourself";
  const results = await db.batch([
    ...becomeFriends(db, me, found.id, now, ASKED),
    // One already waiting stays as it is; one declined and taken back shows again, still declined.
    db
      .prepare(
        `INSERT INTO friend_requests (from_id, to_id, created_at)
         SELECT ?1, ?2, ?3
         WHERE NOT ${ARE_FRIENDS} AND NOT ${ASKED} AND ${hasRoom("?1")}
           AND (SELECT COUNT(*) FROM friend_requests WHERE from_id = ?1 AND created_at > 0)
             < ${MAX_WAITING_REQUESTS}
         ON CONFLICT (from_id, to_id) DO UPDATE SET created_at = excluded.created_at
           WHERE created_at = 0`,
      )
      .bind(me, found.id, now),
    db.prepare(`SELECT ${ARE_FRIENDS} AS friends, ${ASKING} AS asking`).bind(me, found.id),
  ]);
  const standing = results.at(-1)!.results[0]!;
  if (standing.friends === 1) return "friends";
  return standing.asking === 1 ? "requested" : "limit";
}

/** Accepts the request from the player known as `id`; fine if they are friends already. */
export async function acceptRequest(
  db: D1Database,
  me: string,
  id: string,
  now: number,
): Promise<FriendshipResult> {
  const other = await accountKnownAs(db, me, id);
  if (other === undefined) return "gone";
  const results = await db.batch([
    ...becomeFriends(db, me, other, now, WAITING_FOR_ANSWER),
    db
      .prepare(`SELECT ${ARE_FRIENDS} AS friends, ${WAITING_FOR_ANSWER} AS waiting`)
      .bind(me, other),
  ]);
  const standing = results.at(-1)!.results[0]!;
  if (standing.friends === 1) return "friends";
  return standing.waiting === 1 ? "limit" : "gone";
}

/**
 * Declines the request from the player known as `id`, or takes back the one to them. There is never
 * one for each to see: asking someone who asks makes friends.
 */
export async function dropRequest(
  db: D1Database,
  me: string,
  id: string,
  now: number,
): Promise<void> {
  const other = await accountKnownAs(db, me, id);
  if (other === undefined) return;
  await db.batch([
    db
      .prepare(
        `UPDATE friend_requests SET declined_at = ?3
         WHERE from_id = ?2 AND to_id = ?1 AND declined_at IS NULL`,
      )
      .bind(me, other, now),
    db
      .prepare(
        "DELETE FROM friend_requests WHERE from_id = ?1 AND to_id = ?2 AND declined_at IS NULL",
      )
      .bind(me, other),
    db
      .prepare("UPDATE friend_requests SET created_at = 0 WHERE from_id = ?1 AND to_id = ?2")
      .bind(me, other),
  ]);
}

/** Ends the friendship with the player known as `id`, for both. */
export async function endFriendship(db: D1Database, me: string, id: string): Promise<void> {
  const other = await accountKnownAs(db, me, id);
  if (other === undefined) return;
  await db
    .prepare(
      `DELETE FROM friendships
       WHERE (account_id = ?1 AND friend_id = ?2) OR (account_id = ?2 AND friend_id = ?1)`,
    )
    .bind(me, other)
    .run();
}

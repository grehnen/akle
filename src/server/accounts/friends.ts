import {
  type AccountName,
  type FriendInvite,
  type FriendRequestResponse,
  type FriendsResponse,
  INVITE_DAYS,
  MAX_FRIENDS,
  MAX_WAITING_REQUESTS,
} from "../../api/accountContract";
import { usernameKey } from "../../engine/usernameKey";
import { randomToken, sha256Hex } from "../crypto";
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

/** Whether ?2 takes new requests; NULL once the account is gone. */
const ACCEPTS_REQUESTS = "(SELECT accepts_friend_requests FROM accounts WHERE id = ?2)";

const hasRoom = (account: string) =>
  `(SELECT COUNT(*) FROM friendships WHERE account_id = ${account}) < ${MAX_FRIENDS}`;

/**
 * The ID `viewer` knows another player by: the same each time, but different for every viewer, and
 * no way to find the account's own ID.
 */
export const idFor = (viewer: string, other: string) => sha256Hex(`${viewer}:${other}`);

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
 * between friends. `agreed` is SQL on ?1 (`me`), ?2 (`other`), ?3 (`now`) and ?4 on, for `values`.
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

/** An account's friends and requests, each oldest first, and its open invite link. */
export async function readFriends(
  db: D1Database,
  me: string,
  now: number,
): Promise<FriendsResponse> {
  const listed = (table: string, other: string, condition: string) =>
    db
      .prepare(
        `SELECT accounts.id, players.nickname AS username, ${table}.created_at AS time
         FROM ${table} JOIN accounts ON accounts.id = ${table}.${other}
           JOIN players ON players.id_hash = accounts.player_hash
         WHERE ${condition} ORDER BY time, accounts.id`,
      )
      .bind(me);
  type Row = AccountName & { time: number };
  const [[friends, incoming, outgoing], invite] = await Promise.all([
    db.batch<Row>([
      listed("friendships", "friend_id", "account_id = ?1"),
      listed("friend_requests", "from_id", "to_id = ?1 AND declined_at IS NULL"),
      listed("friend_requests", "to_id", "from_id = ?1 AND friend_requests.created_at > 0"),
    ]),
    db
      .prepare(
        `SELECT token, expires_at AS expiresAt FROM friend_invites
         WHERE account_id = ?1 AND expires_at > ?2`,
      )
      .bind(me, now)
      .first<FriendInvite>(),
  ]);
  const requests = (rows: Row[]) =>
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
    invite,
  };
}

/** Turns requests from other players on or off, and gives what is stored; undefined: no account. */
export async function setAcceptsRequests(
  db: D1Database,
  me: string,
  accepts: boolean,
): Promise<boolean | undefined> {
  const row = await db
    .prepare(
      `UPDATE accounts SET accepts_friend_requests = ?2 WHERE id = ?1
       RETURNING accepts_friend_requests AS accepts`,
    )
    .bind(me, accepts ? 1 : 0)
    .first<{ accepts: number }>();
  return row ? row.accepts === 1 : undefined;
}

/**
 * Asks the player with that username, or accepts if they are asking already. `off` when they take
 * no requests, which stops only a new one: one already sent reads as waiting, declined or not.
 */
export async function requestFriend(
  db: D1Database,
  me: string,
  username: string,
  now: number,
): Promise<FriendRequestResponse["status"] | "yourself" | "unknown" | "off" | "limit"> {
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
         WHERE NOT ${ARE_FRIENDS} AND NOT ${ASKED} AND ${ACCEPTS_REQUESTS} = 1 AND ${hasRoom("?1")}
           AND (SELECT COUNT(*) FROM friend_requests WHERE from_id = ?1 AND created_at > 0)
             < ${MAX_WAITING_REQUESTS}
         ON CONFLICT (from_id, to_id) DO UPDATE SET created_at = excluded.created_at
           WHERE created_at = 0`,
      )
      .bind(me, found.id, now),
    db
      .prepare(
        `SELECT ${ARE_FRIENDS} AS friends, ${ASKING} AS asking, ${ASKED} AS asked,
           ${ACCEPTS_REQUESTS} AS accepts`,
      )
      .bind(me, found.id),
  ]);
  const standing = results.at(-1)!.results[0]!;
  if (standing.friends === 1) return "friends";
  if (standing.asking === 1) return "requested";
  if (standing.accepts === null) return "unknown";
  return standing.accepts === 0 && standing.asked === 0 ? "off" : "limit";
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
 * one for each to see: asking someone who asks makes friends. Declining closes one's own invite
 * link too, or the other could use it to become a friend all the same.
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
      .prepare(`DELETE FROM friend_invites WHERE account_id = ?1 AND ${WAITING_FOR_ANSWER}`)
      .bind(me, other),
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

/**
 * Ends the friendship with the player known as `id`, for both, and closes one's own invite link, or
 * the other could use it to become a friend again; also when the other has just ended it.
 */
export async function endFriendship(db: D1Database, me: string, id: string): Promise<void> {
  const other = await accountKnownAs(db, me, id);
  await db.batch([
    db
      .prepare(
        `DELETE FROM friendships
         WHERE (account_id = ?1 AND friend_id = ?2) OR (account_id = ?2 AND friend_id = ?1)`,
      )
      .bind(me, other ?? null),
    closeInvite(db, me),
  ]);
}

/** Makes the account a new invite link, in place of any it had. */
export async function createInvite(db: D1Database, me: string, now: number): Promise<FriendInvite> {
  const invite = { token: randomToken(16), expiresAt: now + INVITE_DAYS * 24 * 60 * 60 * 1000 };
  await db
    .prepare(
      `INSERT INTO friend_invites (account_id, token, expires_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (account_id) DO UPDATE SET
         token = excluded.token, expires_at = excluded.expires_at`,
    )
    .bind(me, invite.token, invite.expiresAt)
    .run();
  return invite;
}

export const closeInvite = (db: D1Database, me: string): D1PreparedStatement =>
  db.prepare("DELETE FROM friend_invites WHERE account_id = ?1").bind(me);

/** Who made an invite link, while it is open. */
export const inviterOf = (
  db: D1Database,
  token: string,
  now: number,
): Promise<AccountName | null> =>
  db
    .prepare(
      `SELECT accounts.id, players.nickname AS username
       FROM friend_invites JOIN accounts ON accounts.id = friend_invites.account_id
         JOIN players ON players.id_hash = accounts.player_hash
       WHERE token = ?1 AND expires_at > ?2`,
    )
    .bind(token, now)
    .first<AccountName>();

/** Makes the account friends with the `inviter` whose link it is; fine if they already are. */
export async function acceptInvite(
  db: D1Database,
  me: string,
  inviter: string,
  token: string,
  now: number,
): Promise<FriendshipResult> {
  const linkIsOpen = `EXISTS (SELECT 1 FROM friend_invites
    WHERE account_id = ?2 AND expires_at > ?3 AND token = ?4)`;
  const results = await db.batch([
    ...becomeFriends(db, me, inviter, now, linkIsOpen, [token]),
    db
      .prepare(`SELECT ${ARE_FRIENDS} AS friends, ${linkIsOpen} AS open`)
      .bind(me, inviter, now, token),
  ]);
  const standing = results.at(-1)!.results[0]!;
  if (standing.friends === 1) return "friends";
  return standing.open === 1 ? "limit" : "gone";
}

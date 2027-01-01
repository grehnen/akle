import {
  type AccountExport,
  type AccountName,
  type AccountResponse,
  SIGN_UP_MINUTES,
} from "../../api/accountContract";
import { cleanNickname } from "../../engine/nickname";
import { usernameKey } from "../../engine/usernameKey";
import { randomToken, sha256Hex } from "../crypto";
import type { D1Database } from "../d1";
import { isBlockedNickname } from "../nicknameBlocklist";
import { calendarDay, type Player } from "../player";
import { exportPlayer, playerDeletion } from "../playerData";
import { storedGuesses } from "./historyEntries";
import { profileChoices, showToFriendsFromStart, visibilityFrom } from "./profileVisibility";
import { type Session, startSession } from "./sessions";

/** A name that may be a username, if nobody has it. */
export interface Username {
  username: string;
  /** Its `usernameKey`, which is what must be unique. */
  key: string;
}

/** Cleans a typed username, or tells why it can't be one, taken or not. */
export function readUsername(typed: string): Username | "invalid" | "blocked" {
  const cleaned = cleanNickname(typed);
  if (cleaned.kind === "invalid") return "invalid";
  const key = usernameKey(cleaned.nickname);
  if (key === "") return "invalid";
  if (isBlockedNickname(cleaned.nickname)) return "blocked";
  return { username: cleaned.nickname, key };
}

const isUsernameTaken = async (db: D1Database, key: string) =>
  (await db.prepare("SELECT 1 FROM accounts WHERE username_key = ?1").bind(key).first()) !== null;

/** The account an email address signs in to. */
export function accountByEmailHash(db: D1Database, emailHash: string): Promise<AccountName | null> {
  return db
    .prepare(
      `SELECT accounts.id, players.nickname AS username
       FROM accounts JOIN players ON players.id_hash = accounts.player_hash
       WHERE email_hash = ?1`,
    )
    .bind(emailHash)
    .first<AccountName>();
}

/** The player's Smeknamn, if it can be their username. */
export async function suggestedUsername(
  db: D1Database,
  player: Player | undefined,
): Promise<string | null> {
  if (!player) return null;
  const row = await db
    .prepare("SELECT nickname FROM players WHERE id_hash = ?1")
    .bind(player.idHash)
    .first<{ nickname: string | null }>();
  if (!row?.nickname) return null;
  const name = readUsername(row.nickname);
  if (typeof name === "string" || (await isUsernameTaken(db, name.key))) return null;
  return name.username;
}

export type SignUpResult =
  | { kind: "created"; account: AccountName; cookie: string }
  | { kind: "username-taken" }
  /** The login ID has no right code behind it, or not any more. */
  | { kind: "code-gone" };

/**
 * Creates the account that a right login code allows, with a player of its own, and signs the
 * browser in. One transaction: without a usable code there is no account, so the session fails its
 * foreign key and nothing at all is stored; the same goes for a name or address just taken. A
 * player who wasn't told about profiles is asked later.
 */
export async function signUp(
  request: Request,
  db: D1Database,
  loginId: string,
  { username, key }: Username,
  { noticeDate, toldAboutProfile }: { noticeDate: string; toldAboutProfile: boolean },
  now: number,
): Promise<SignUpResult> {
  const id = crypto.randomUUID();
  const playerHash = randomToken(32);
  const loginHash = await sha256Hex(loginId);
  const verifiedAfter = now - SIGN_UP_MINUTES * 60 * 1000;
  const usable = "login_hash = ?1 AND verified_at > ?2 AND used_at IS NULL";
  const session = await startSession(request, db, id, now);
  try {
    await db.batch([
      db
        .prepare(
          "INSERT INTO players (id_hash, first_seen, last_seen, nickname) VALUES (?1, ?2, ?2, ?3)",
        )
        .bind(playerHash, calendarDay(now), username),
      db
        .prepare(
          `INSERT INTO accounts (id, player_hash, email_hash, username_key, notice_date, created_at)
           SELECT ?3, ?4, email_hash, ?5, ?6, ?7 FROM login_codes WHERE ${usable}`,
        )
        .bind(loginHash, verifiedAfter, id, playerHash, key, noticeDate, now),
      ...(toldAboutProfile ? [showToFriendsFromStart(db, id, now)] : []),
      db
        .prepare(`UPDATE login_codes SET used_at = ?3 WHERE ${usable}`)
        .bind(loginHash, verifiedAfter, now),
      ...session.statements,
    ]);
  } catch (error) {
    const codeStands = await db
      .prepare(
        `SELECT 1 FROM login_codes WHERE ${usable}
           AND NOT EXISTS (SELECT 1 FROM accounts WHERE email_hash = login_codes.email_hash)`,
      )
      .bind(loginHash, verifiedAfter)
      .first();
    if (!codeStands) return { kind: "code-gone" };
    if (await isUsernameTaken(db, key)) return { kind: "username-taken" };
    throw error;
  }
  return { kind: "created", account: { id, username }, cookie: session.cookie };
}

/** The signed-in account as its own page shows it. */
export async function readAccount(
  db: D1Database,
  session: Session,
  now: number,
): Promise<AccountResponse> {
  const [accounts, passkeys, sessions, choices] = await db.batch<Record<string, unknown>>([
    db
      .prepare("SELECT created_at, accepts_friend_requests FROM accounts WHERE id = ?1")
      .bind(session.accountId),
    db
      .prepare(
        `SELECT credential_id, created_at, last_used_at FROM passkeys
         WHERE account_id = ?1 ORDER BY created_at, credential_id`,
      )
      .bind(session.accountId),
    db
      .prepare(
        `SELECT COUNT(*) AS others FROM sessions
         WHERE account_id = ?1 AND token_hash <> ?2 AND expires_at > ?3`,
      )
      .bind(session.accountId, session.tokenHash, now),
    profileChoices(db, session.accountId),
  ]);
  const account = accounts!.results[0]!;
  const chosen = choices!.results[0];
  return {
    id: session.accountId,
    username: session.username,
    createdAt: Number(account.created_at),
    passkeys: passkeys!.results.map((row) => ({
      id: String(row.credential_id),
      createdAt: Number(row.created_at),
      lastUsedAt: row.last_used_at as number | null,
    })),
    otherSessions: Number(sessions!.results[0]!.others),
    profile: chosen ? visibilityFrom(chosen) : null,
    acceptsFriendRequests: account.accepts_friend_requests === 1,
  };
}

/** Gives the account another username; false when someone else has it. */
export async function changeUsername(
  db: D1Database,
  accountId: string,
  { username, key }: Username,
): Promise<boolean> {
  const [changed] = await db.batch([
    db
      .prepare(
        `UPDATE accounts SET username_key = ?2 WHERE id = ?1
           AND NOT EXISTS (SELECT 1 FROM accounts WHERE username_key = ?2 AND id <> ?1)
         RETURNING id`,
      )
      .bind(accountId, key),
    db
      .prepare(
        `UPDATE players SET nickname = ?3
         WHERE id_hash = (SELECT player_hash FROM accounts WHERE id = ?1 AND username_key = ?2)`,
      )
      .bind(accountId, key, username),
  ]);
  return changed!.results.length > 0;
}

/**
 * Moves the account's login to another address, proven to be the player's; `gone` when the account
 * was deleted this very moment.
 */
export async function changeEmail(
  db: D1Database,
  accountId: string,
  emailHash: string,
): Promise<"changed" | "unchanged" | "taken" | "gone"> {
  const [before, changed] = await db.batch<{ email_hash: string }>([
    db.prepare("SELECT email_hash FROM accounts WHERE id = ?1").bind(accountId),
    db
      .prepare(
        `UPDATE accounts SET email_hash = ?2 WHERE id = ?1
           AND NOT EXISTS (SELECT 1 FROM accounts WHERE email_hash = ?2)
         RETURNING email_hash`,
      )
      .bind(accountId, emailHash),
  ]);
  const account = before!.results[0];
  if (!account) return "gone";
  if (account.email_hash === emailHash) return "unchanged";
  return changed!.results.length > 0 ? "changed" : "taken";
}

const isoTime = (value: unknown) => new Date(Number(value)).toISOString();

/** The account's data, its player's results included; `AccountExport` says what is left out. */
export async function exportAccount(
  db: D1Database,
  session: Session,
  player: Player,
): Promise<AccountExport> {
  const usernameOf = (column: string) =>
    `(SELECT nickname FROM accounts JOIN players ON players.id_hash = accounts.player_hash
      WHERE accounts.id = ${column}) AS username`;
  const [stored, results] = await Promise.all([
    db.batch<Record<string, unknown>>(
      [
        "SELECT * FROM accounts WHERE id = ?1",
        "SELECT * FROM passkeys WHERE account_id = ?1 ORDER BY created_at, credential_id",
        "SELECT * FROM sessions WHERE account_id = ?1 ORDER BY created_at, token_hash",
        "SELECT player_hash FROM claimed_players WHERE account_id = ?1 ORDER BY player_hash",
        "SELECT * FROM history_entries WHERE account_id = ?1 ORDER BY trip_number",
        `SELECT created_at, ${usernameOf("friend_id")} FROM friendships
         WHERE account_id = ?1 ORDER BY created_at, friend_id`,
        // created_at is 0 for a request that was declined and then taken back.
        `SELECT created_at, ${usernameOf("to_id")} FROM friend_requests
         WHERE from_id = ?1 AND created_at > 0 ORDER BY created_at, to_id`,
        `SELECT created_at, ${usernameOf("from_id")} FROM friend_requests
         WHERE to_id = ?1 AND declined_at IS NULL ORDER BY created_at, from_id`,
        `SELECT created_at, declined_at, ${usernameOf("from_id")} FROM friend_requests
         WHERE to_id = ?1 AND declined_at IS NOT NULL ORDER BY declined_at, from_id`,
        "SELECT token, expires_at FROM friend_invites WHERE account_id = ?1",
        "SELECT * FROM profile_visibility WHERE account_id = ?1",
      ].map((query) => db.prepare(query).bind(session.accountId)),
    ),
    exportPlayer(db, player),
  ]);
  const [
    accounts,
    passkeys,
    sessions,
    claimed,
    history,
    friends,
    sent,
    received,
    declined,
    invites,
    choices,
  ] = stored.map((each) => each.results);
  const account = accounts![0]!;
  const invite = invites![0];
  const chosen = choices![0];
  const requests = (rows: Record<string, unknown>[]) =>
    rows.map((row) => ({ username: String(row.username), sentAt: isoTime(row.created_at) }));
  return {
    account: {
      id: session.accountId,
      username: session.username,
      usernameKey: String(account.username_key),
      createdAt: isoTime(account.created_at),
      noticeDate: String(account.notice_date),
      emailHash: String(account.email_hash),
      historyRevision: Number(account.history_revision),
      acceptsFriendRequests: account.accepts_friend_requests === 1,
    },
    passkeys: passkeys!.map((row) => ({
      id: String(row.credential_id),
      publicKey: String(row.public_key),
      counter: Number(row.counter),
      transports: JSON.parse(String(row.transports)) as string[],
      createdAt: isoTime(row.created_at),
      lastUsedAt: row.last_used_at === null ? null : isoTime(row.last_used_at),
    })),
    sessions: sessions!.map((row) => ({
      createdAt: isoTime(row.created_at),
      authenticatedAt: isoTime(row.authenticated_at),
      renewedOn: String(row.renewed_on),
      expiresAt: isoTime(row.expires_at),
    })),
    claimedPlayers: claimed!.map((row) => String(row.player_hash)),
    history: history!.map((row) => ({
      trip: Number(row.trip_number),
      emojiLine: String(row.emoji_line),
      hints: Number(row.hints_used),
      won: row.won === 1,
      extra: row.extra as number | null,
      away: row.away as number | null,
      perfect: row.perfect === 1,
      ...storedGuesses(row.guesses),
    })),
    friends: friends!.map((row) => ({
      username: String(row.username),
      since: isoTime(row.created_at),
    })),
    friendRequests: {
      sent: requests(sent!),
      received: requests(received!),
      declined: declined!.map((row) => ({
        username: String(row.username),
        sentAt: row.created_at === 0 ? null : isoTime(row.created_at),
        declinedAt: isoTime(row.declined_at),
      })),
    },
    invite: invite ? { token: String(invite.token), expiresAt: isoTime(invite.expires_at) } : null,
    profile: chosen ? { ...visibilityFrom(chosen), answeredAt: isoTime(chosen.answered_at) } : null,
    ...results,
  };
}

/**
 * Erases the account in one transaction: its player and results as `deletePlayer` does, which takes
 * everything else through foreign keys. Its address's login codes are emptied and used up instead
 * of deleted, so that they still count towards the caps for everyone: signing up and deleting over
 * and over would otherwise send mail without end.
 */
export async function deleteAccount(
  db: D1Database,
  accountId: string,
  player: Player,
  now: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE login_codes SET email_hash = '', used_at = coalesce(used_at, ?2)
         WHERE email_hash = (SELECT email_hash FROM accounts WHERE id = ?1)`,
      )
      .bind(accountId, now),
    ...playerDeletion(db, player),
  ]);
}

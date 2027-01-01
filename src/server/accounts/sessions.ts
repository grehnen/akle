import { RECENT_LOGIN_MINUTES } from "../../api/accountContract";
import { randomToken, sha256Hex } from "../crypto";
import type { D1Database, D1PreparedStatement } from "../d1";
import { calendarDay, type Player } from "../player";

const SESSION_COOKIE = "__Host-akle-session";
const SESSION_DAYS = 365;
const DAY = 24 * 60 * 60 * 1000;
const COOKIE_ATTRIBUTES = "Path=/; Secure; HttpOnly; SameSite=Lax";

/** A live session, read from the request's cookie, with the account it is signed in to. */
export interface Session {
  tokenHash: string;
  accountId: string;
  username: string;
  /** When the player last proved who they are in this session. */
  authenticatedAt: number;
}

export interface SessionInUse {
  session: Session;
  /** The account's own player. */
  player: Player;
  /** On the session's first use each day: the cookie to send again, as it now lasts longer. */
  renewedCookie: string | undefined;
}

const sessionToken = (request: Request) =>
  /(?:^|;\s*)__Host-akle-session=([\w-]{43})(?:;|$)/.exec(request.headers.get("Cookie") ?? "")?.[1];

const sessionCookie = (token: string) =>
  `${SESSION_COOKIE}=${token}; ${COOKIE_ATTRIBUTES}; Max-Age=${SESSION_DAYS * (DAY / 1000)}`;

/** The `Set-Cookie` that signs the browser out. */
export const CLEARED_SESSION_COOKIE = `${SESSION_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0`;

/**
 * The session the request's cookie holds, or undefined without a live one, or when `accountId` is
 * given and it is another account's. Its first use each UTC day renews it for another year and
 * marks the account's player seen, which is what keeps the account from expiring.
 */
export async function useSession(
  request: Request,
  db: D1Database,
  now: number,
  accountId?: string,
): Promise<SessionInUse | undefined> {
  const token = sessionToken(request);
  if (token === undefined) return undefined;
  const tokenHash = await sha256Hex(token);
  const today = calendarDay(now);
  const live = `token_hash = ?1 AND expires_at > ?2 AND (?3 IS NULL OR account_id = ?3)`;
  const which = [tokenHash, now, accountId ?? null];
  const [renewed, , found] = await db.batch([
    db
      .prepare(
        `UPDATE sessions SET renewed_on = ?4, expires_at = ?5 WHERE ${live} AND renewed_on < ?4
         RETURNING token_hash`,
      )
      .bind(...which, today, now + SESSION_DAYS * DAY),
    db
      .prepare(
        `UPDATE players SET last_seen = ?4
         WHERE last_seen < ?4 AND id_hash = (
           SELECT player_hash FROM accounts JOIN sessions ON sessions.account_id = accounts.id
           WHERE ${live}
         )`,
      )
      .bind(...which, today),
    db
      .prepare(
        `SELECT account_id, authenticated_at, player_hash, nickname
         FROM sessions JOIN accounts ON accounts.id = sessions.account_id
           JOIN players ON players.id_hash = accounts.player_hash
         WHERE ${live}`,
      )
      .bind(...which),
  ]);
  const row = found!.results[0];
  if (!row) return undefined;
  const account = String(row.account_id);
  return {
    session: {
      tokenHash,
      accountId: account,
      username: String(row.nickname),
      authenticatedAt: Number(row.authenticated_at),
    },
    player: { idHash: String(row.player_hash), accountId: account },
    renewedCookie: renewed!.results.length > 0 ? sessionCookie(token) : undefined,
  };
}

/**
 * Signs the browser in to an account by a new session, replacing any it had. Run the statements in
 * the batch that settles the login, after whatever creates the account: without an account the
 * insert fails its foreign key and the batch rolls back. Then answer with the cookie.
 */
export async function startSession(
  request: Request,
  db: D1Database,
  accountId: string,
  now: number,
): Promise<{ statements: D1PreparedStatement[]; cookie: string }> {
  const token = randomToken(32);
  const insert = db
    .prepare(
      `INSERT INTO sessions (token_hash, account_id, created_at, authenticated_at, renewed_on,
         expires_at) VALUES (?1, ?2, ?3, ?3, ?4, ?5)`,
    )
    .bind(await sha256Hex(token), accountId, now, calendarDay(now), now + SESSION_DAYS * DAY);
  const replaced = await endSession(request, db);
  return {
    statements: replaced ? [replaced, insert] : [insert],
    cookie: sessionCookie(token),
  };
}

/** Ends the request's own session, live or not; undefined when its cookie holds none. */
export async function endSession(
  request: Request,
  db: D1Database,
): Promise<D1PreparedStatement | undefined> {
  const token = sessionToken(request);
  if (token === undefined) return undefined;
  return db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(await sha256Hex(token));
}

/** Signs out every other device of the session's account. */
export const endOtherSessions = (db: D1Database, session: Session): D1PreparedStatement =>
  db
    .prepare("DELETE FROM sessions WHERE account_id = ?1 AND token_hash <> ?2")
    .bind(session.accountId, session.tokenHash);

/**
 * Whether the player proved who they are recently enough to delete the account, change its address
 * or add a passkey.
 */
export const isRecentLogin = (session: Session, now: number): boolean =>
  now - session.authenticatedAt < RECENT_LOGIN_MINUTES * 60 * 1000;

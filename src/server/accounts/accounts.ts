import { type AccountName, type AccountResponse, SIGN_UP_MINUTES } from "../../api/accountContract";
import { cleanNickname } from "../../engine/nickname";
import { usernameKey } from "../../engine/usernameKey";
import { randomToken, sha256Hex } from "../crypto";
import type { D1Database } from "../d1";
import { isBlockedNickname } from "../nicknameBlocklist";
import { calendarDay, type Player } from "../player";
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
 * foreign key and nothing at all is stored; the same goes for a name or address just taken.
 */
export async function signUp(
  request: Request,
  db: D1Database,
  loginId: string,
  { username, key }: Username,
  noticeDate: string,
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
  const [accounts, passkeys, sessions] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT created_at FROM accounts WHERE id = ?1").bind(session.accountId),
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
  ]);
  return {
    id: session.accountId,
    username: session.username,
    createdAt: Number(accounts!.results[0]!.created_at),
    passkeys: passkeys!.results.map((row) => ({
      id: String(row.credential_id),
      createdAt: Number(row.created_at),
      lastUsedAt: row.last_used_at as number | null,
    })),
    otherSessions: Number(sessions!.results[0]!.others),
  };
}

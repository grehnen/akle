import { LOGIN_CODE_DIGITS, LOGIN_CODE_MINUTES } from "../../api/accountContract";
import { randomToken, sha256Hex } from "../crypto";
import type { D1Database } from "../d1";
import { deleteOldLoginCodes } from "./cleanup";
import type { LoginCodeDelivery } from "./loginEmail";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const MOST_ATTEMPTS = 5;
/** How many codes may be sent, to one address and to everyone together. */
const ADDRESS_CAPS = { hour: 5, day: 10 };
const TOTAL_CAPS = { hour: 250, day: 1000 };

export type SentLoginCode =
  | { kind: "sent"; loginId: string }
  /** Too many codes for this address. */
  | { kind: "address-cap"; retryAfterSeconds: number }
  /** This address can't get mail. */
  | { kind: "undeliverable" }
  /** Nothing can be sent now: too many codes for everyone, or the email service said no. */
  | { kind: "unavailable" };

/** A login ID as `sendLoginCode` makes them. */
const LOGIN_ID = /^[\w-]{22}$/;
const CODE = new RegExp(`^[0-9]{${LOGIN_CODE_DIGITS}}$`);

export const isLoginId = (value: unknown): value is string =>
  typeof value === "string" && LOGIN_ID.test(value);

/** Whether `value` is a login code's digits, right or wrong. */
export const isLoginCode = (value: unknown): value is string =>
  typeof value === "string" && CODE.test(value);

/** Without its login ID, which only the browser that asked has, a code matches nothing. */
const hashCode = (loginId: string, code: string) => sha256Hex(`${loginId}:${code}`);

/**
 * Sends a login code to `address`, as `normalizeEmailAddress` gives it. Never looks for an account,
 * so nothing here can tell whether there is one. The caps are checked in the statement that stores
 * the code, before it is sent, so requests at the same time can't slip past them.
 */
export async function sendLoginCode(
  db: D1Database,
  delivery: LoginCodeDelivery,
  address: string,
  now: number,
): Promise<SentLoginCode> {
  const loginId = randomToken(16);
  const code = randomCode();
  const loginHash = await sha256Hex(loginId);
  const emailHash = await sha256Hex(address);
  const [, stored, sends] = await db.batch<Record<string, unknown>>([
    deleteOldLoginCodes(db, now),
    db
      .prepare(
        `INSERT INTO login_codes (login_hash, email_hash, code_hash, created_at, expires_at)
         SELECT ?1, ?2, ?3, ?4, ?5
         WHERE (SELECT COUNT(*) FROM login_codes WHERE email_hash = ?2 AND created_at > ?6) < ?8
           AND (SELECT COUNT(*) FROM login_codes WHERE email_hash = ?2 AND created_at > ?7) < ?9
           AND (SELECT COUNT(*) FROM login_codes WHERE code_hash <> '' AND created_at > ?6) < ?10
           AND (SELECT COUNT(*) FROM login_codes WHERE code_hash <> '' AND created_at > ?7) < ?11
         RETURNING login_hash`,
      )
      .bind(
        loginHash,
        emailHash,
        await hashCode(loginId, code),
        now,
        now + LOGIN_CODE_MINUTES * MINUTE,
        now - HOUR,
        now - DAY,
        ADDRESS_CAPS.hour,
        ADDRESS_CAPS.day,
        TOTAL_CAPS.hour,
        TOTAL_CAPS.day,
      ),
    db
      .prepare(
        `SELECT created_at FROM login_codes WHERE email_hash = ?1 AND created_at > ?2
         ORDER BY created_at DESC`,
      )
      .bind(emailHash, now - DAY),
  ]);
  if (stored!.results.length === 0) {
    const wait = addressCapWait(
      sends!.results.map((row) => Number(row.created_at)),
      now,
    );
    return wait > 0
      ? { kind: "address-cap", retryAfterSeconds: Math.ceil(wait / 1000) }
      : { kind: "unavailable" };
  }

  const outcome = await delivery.deliver(address, code);
  if (outcome === "sent" || outcome === "unclear") return { kind: "sent", loginId };
  await voidLoginCode(db, loginHash, now);
  return { kind: outcome === "undeliverable" ? "undeliverable" : "unavailable" };
}

/** How long until an address may get another code; `sends` are its last day's, newest first. */
function addressCapWait(sends: number[], now: number): number {
  const hourCap = sends[ADDRESS_CAPS.hour - 1];
  const dayCap = sends[ADDRESS_CAPS.day - 1];
  return Math.max(
    hourCap === undefined ? 0 : hourCap + HOUR - now,
    dayCap === undefined ? 0 : dayCap + DAY - now,
  );
}

/**
 * Marks a code that was never sent. Its row stays and counts for its address, so that repeated
 * failures stop, but no longer towards the caps for everyone.
 */
async function voidLoginCode(db: D1Database, loginHash: string, now: number): Promise<void> {
  await db
    .prepare("UPDATE login_codes SET code_hash = '', used_at = ?2 WHERE login_hash = ?1")
    .bind(loginHash, now)
    .run();
}

/** Every code equally likely: numbers past the last whole multiple would favour the low ones. */
function randomCode(): string {
  const codes = 10 ** LOGIN_CODE_DIGITS;
  const fair = Math.floor(2 ** 32 / codes) * codes;
  for (;;) {
    const [random] = crypto.getRandomValues(new Uint32Array(1));
    if (random! < fair) return String(random! % codes).padStart(LOGIN_CODE_DIGITS, "0");
  }
}

export type CheckedLoginCode =
  /** The right code, for an address with an account; it can't be used again. */
  | { kind: "account"; emailHash: string }
  /** The right code, for an address without one: signing up with the same login ID may follow. */
  | { kind: "no-account" }
  | { kind: "wrong" }
  /** Expired, used, out of attempts, or never sent. */
  | { kind: "gone" };

/** Tries a code, to log in with or sign up by. */
export async function checkLoginCode(
  db: D1Database,
  loginId: string,
  code: string,
  now: number,
): Promise<CheckedLoginCode> {
  const hasAccount = "EXISTS (SELECT 1 FROM accounts WHERE email_hash = login_codes.email_hash)";
  const tried = await tryCode(db, loginId, code, now, hasAccount);
  if (!tried) return { kind: "gone" };
  if (tried.used_at !== null) return { kind: "account", emailHash: tried.email_hash };
  return { kind: tried.verified_at === null ? "wrong" : "no-account" };
}

export type ProvenAddress =
  /** The right code: whoever gave it reads the address's mail. It can't be used again. */
  { kind: "proven"; emailHash: string } | { kind: "wrong" } | { kind: "gone" };

/** Tries a code given only to prove an address, whether or not that has an account. */
export async function proveAddress(
  db: D1Database,
  loginId: string,
  code: string,
  now: number,
): Promise<ProvenAddress> {
  const tried = await tryCode(db, loginId, code, now, "TRUE");
  if (!tried) return { kind: "gone" };
  return tried.used_at === null
    ? { kind: "wrong" }
    : { kind: "proven", emailHash: tried.email_hash };
}

/**
 * One statement counts the attempt, compares and uses the code up, so requests at the same time get
 * no extra attempts and can't use one code twice. A right code is used up when `usedUp`, an SQL
 * condition, holds, and otherwise only verified. Null for a code that can't be tried any more.
 */
const tryCode = async (
  db: D1Database,
  loginId: string,
  code: string,
  now: number,
  usedUp: string,
) =>
  db
    .prepare(
      `UPDATE login_codes SET
         attempts = attempts + 1,
         used_at = CASE WHEN code_hash = ?2 AND ${usedUp} THEN ?3 END,
         verified_at = CASE WHEN code_hash = ?2 AND NOT ${usedUp} THEN ?3 END
       WHERE login_hash = ?1 AND attempts < ?4 AND expires_at > ?3
         AND used_at IS NULL AND verified_at IS NULL
       RETURNING email_hash, used_at, verified_at`,
    )
    .bind(await sha256Hex(loginId), await hashCode(loginId, code), now, MOST_ATTEMPTS)
    .first<{ email_hash: string; used_at: number | null; verified_at: number | null }>();

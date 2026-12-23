import {
  type AccountName,
  MAX_PASSKEYS,
  type PasskeyOptions,
  type PasskeyResponse,
} from "../../api/accountContract";
import { sha256Hex } from "../crypto";
import type { D1Database, D1PreparedStatement } from "../d1";
import type { Site } from "./deployment";
import { type Session, startSession } from "./sessions";

/** Loaded only when a passkey is made or used: see the module. */
const loadLibrary = () => import("./webauthnLibrary");

const CHALLENGE_LIFETIME = 5 * 60 * 1000;
/** How many login challenges can be open at once, from everyone together. */
const MOST_OPEN_LOGINS = 10_000;

/**
 * Options for adding a passkey to the session's account, or undefined when it has `MAX_PASSKEYS`.
 * They replace the account's earlier ones, so an account never has more than one challenge open.
 */
export async function startAddingPasskey(
  db: D1Database,
  site: Site,
  { accountId, username }: Session,
  now: number,
): Promise<PasskeyOptions | undefined> {
  const { results: existing } = await db
    .prepare("SELECT credential_id, transports FROM passkeys WHERE account_id = ?1")
    .bind(accountId)
    .all<{ credential_id: string; transports: string }>();
  if (existing.length >= MAX_PASSKEYS) return undefined;
  const { registrationCeremony } = await loadLibrary();
  const { challenge, options } = await registrationCeremony(
    site,
    { id: accountId, username },
    existing.map(({ credential_id, transports }) => ({
      id: credential_id,
      transports: JSON.parse(transports) as string[],
    })),
    CHALLENGE_LIFETIME,
  );
  await db.batch([
    db
      .prepare("DELETE FROM passkey_challenges WHERE expires_at <= ?1 OR account_id = ?2")
      .bind(now, accountId),
    db
      .prepare(
        "INSERT INTO passkey_challenges (challenge_hash, account_id, expires_at) VALUES (?1, ?2, ?3)",
      )
      .bind(await sha256Hex(challenge), accountId, now + CHALLENGE_LIFETIME),
  ]);
  return options;
}

/**
 * Adds the passkey made with the options above. `gone`: the challenge has run out, was used, or
 * wasn't this account's.
 */
export async function addPasskey(
  db: D1Database,
  site: Site,
  { accountId }: Session,
  response: PasskeyResponse,
  now: number,
): Promise<"added" | "gone" | "unverified"> {
  const challenge = challengeIn(response);
  if (challenge === undefined) return "unverified";
  const used = await useChallenge(db, await sha256Hex(challenge), accountId, now).first();
  if (!used) return "gone";
  const { verifyRegistration } = await loadLibrary();
  const passkey = await verifyRegistration(site, challenge, response);
  if (!passkey) return "unverified";
  // A passkey already saved, for this account or another, is left as it is.
  const added = await db
    .prepare(
      `INSERT INTO passkeys (credential_id, account_id, public_key, counter, transports, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
       WHERE (SELECT COUNT(*) FROM passkeys WHERE account_id = ?2) < ?7
       ON CONFLICT (credential_id) DO NOTHING RETURNING credential_id`,
    )
    .bind(
      passkey.id,
      accountId,
      passkey.publicKey,
      passkey.counter,
      JSON.stringify(transportsIn(response)),
      now,
      MAX_PASSKEYS,
    )
    .first();
  return added ? "added" : "unverified";
}

/** Removes the account's passkey with that ID, if it has one. */
export async function removePasskey(
  db: D1Database,
  { accountId }: Session,
  id: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM passkeys WHERE credential_id = ?1 AND account_id = ?2")
    .bind(id, accountId)
    .run();
}

/**
 * Options for logging in, the same whoever asks, or undefined when too many logins are under way
 * or nobody at all has a passkey, as before accounts first open: then nothing is stored. Closing
 * accounts again must not lock out those who have one, so whether they are open doesn't matter.
 */
export async function startPasskeyLogin(
  db: D1Database,
  site: Site,
  now: number,
): Promise<PasskeyOptions | undefined> {
  if (!(await db.prepare("SELECT 1 FROM passkeys LIMIT 1").first())) return undefined;
  const { loginCeremony } = await loadLibrary();
  const { challenge, options } = await loginCeremony(site, CHALLENGE_LIFETIME);
  const [, opened] = await db.batch([
    db.prepare("DELETE FROM passkey_challenges WHERE expires_at <= ?1").bind(now),
    db
      .prepare(
        `INSERT INTO passkey_challenges (challenge_hash, account_id, expires_at)
         SELECT ?1, NULL, ?2
         WHERE (SELECT COUNT(*) FROM passkey_challenges WHERE account_id IS NULL) < ?3
         RETURNING challenge_hash`,
      )
      .bind(await sha256Hex(challenge), now + CHALLENGE_LIFETIME, MOST_OPEN_LOGINS),
  ]);
  return opened!.results.length > 0 ? options : undefined;
}

export type PasskeyLogin =
  | { kind: "signed-in"; account: AccountName; cookie: string }
  /** The challenge has run out, was used, or was for adding a passkey. */
  | { kind: "gone" }
  | { kind: "unverified" }
  /** Genuine, but not the account that was to be confirmed. */
  | { kind: "other-account" };

/** Signs the browser in to the account whose passkey answered the options above. */
export async function logInWithPasskey(
  db: D1Database,
  site: Site,
  request: Request,
  response: PasskeyResponse,
  confirmAccount: string | undefined,
  now: number,
): Promise<PasskeyLogin> {
  const challenge = challengeIn(response);
  const { id } = response as { id?: unknown };
  if (challenge === undefined || typeof id !== "string") return { kind: "unverified" };
  const [used, found] = await db.batch([
    useChallenge(db, await sha256Hex(challenge), null, now),
    db
      .prepare(
        `SELECT account_id, public_key, counter, nickname
         FROM passkeys JOIN accounts ON accounts.id = passkeys.account_id
           JOIN players ON players.id_hash = accounts.player_hash
         WHERE credential_id = ?1`,
      )
      .bind(id),
  ]);
  if (used!.results.length === 0) return { kind: "gone" };
  const passkey = found!.results[0];
  if (!passkey) return { kind: "unverified" };
  const account = { id: String(passkey.account_id), username: String(passkey.nickname) };
  const { verifyLogin } = await loadLibrary();
  const counter = await verifyLogin(site, challenge, response, account.id, {
    id,
    publicKey: String(passkey.public_key),
    counter: Number(passkey.counter),
  });
  if (counter === undefined) return { kind: "unverified" };
  if (confirmAccount !== undefined && confirmAccount !== account.id) {
    return { kind: "other-account" };
  }
  const { statements, cookie } = await startSession(request, db, account.id, now);
  await db.batch([
    db
      .prepare(
        `UPDATE passkeys SET counter = MAX(counter, ?2), last_used_at = ?3 WHERE credential_id = ?1`,
      )
      .bind(id, counter, now),
    ...statements,
  ]);
  return { kind: "signed-in", account, cookie };
}

/**
 * Takes the open challenge out, so that it works once whatever comes of it. One for adding a
 * passkey belongs to that account; one for a login to nobody (null).
 */
const useChallenge = (
  db: D1Database,
  challengeHash: string,
  accountId: string | null,
  now: number,
): D1PreparedStatement =>
  db
    .prepare(
      `DELETE FROM passkey_challenges
       WHERE challenge_hash = ?1 AND account_id IS ?2 AND expires_at > ?3 RETURNING challenge_hash`,
    )
    .bind(challengeHash, accountId, now);

/** The challenge the browser says it answered; the library then checks that it was signed. */
function challengeIn(response: PasskeyResponse): string | undefined {
  const { clientDataJSON } = innerResponse(response);
  if (typeof clientDataJSON !== "string") return undefined;
  try {
    const base64 = clientDataJSON.replaceAll("-", "+").replaceAll("_", "/");
    // Only the challenge is read, which is ASCII, so the rest may come out garbled.
    const { challenge } = JSON.parse(atob(base64)) as { challenge?: unknown };
    return typeof challenge === "string" ? challenge : undefined;
  } catch {
    return undefined;
  }
}

const TRANSPORT = /^[a-z-]{1,20}$/;

/** How the browser says the passkey can be reached: only a hint for later, so odd ones are dropped. */
function transportsIn(response: PasskeyResponse): string[] {
  const { transports } = innerResponse(response);
  if (!Array.isArray(transports)) return [];
  return transports
    .filter((each): each is string => typeof each === "string" && TRANSPORT.test(each))
    .slice(0, 10);
}

function innerResponse(response: PasskeyResponse): Record<string, unknown> {
  const { response: inner } = response as { response?: unknown };
  return typeof inner === "object" && inner !== null ? (inner as Record<string, unknown>) : {};
}

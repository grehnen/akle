import { MAX_PASSKEYS, type PasskeyOptions, type PasskeyResponse } from "../../api/accountContract";
import { sha256Hex } from "../crypto";
import type { D1Database } from "../d1";
import type { Site } from "./deployment";
import type { Session } from "./sessions";

/** Loaded only when a passkey is made or used: see the module. */
const loadLibrary = () => import("./webauthnLibrary");

const CHALLENGE_LIFETIME = 5 * 60 * 1000;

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
  const used = await db
    .prepare(
      `DELETE FROM passkey_challenges
       WHERE challenge_hash = ?1 AND account_id = ?2 AND expires_at > ?3 RETURNING challenge_hash`,
    )
    .bind(await sha256Hex(challenge), accountId, now)
    .first();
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

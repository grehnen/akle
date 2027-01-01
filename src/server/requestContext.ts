import { ACCOUNT_HEADER } from "../api/accountContract";
import { PLAYER_ID_HEADER } from "../api/contract";
import type { Site } from "./accounts/deployment";
import type { LoginCodeDelivery } from "./accounts/loginEmail";
import { type Session, useSession } from "./accounts/sessions";
import type { D1Database } from "./d1";
import type { GameData } from "./gameData";
import { calendarDay, markSeen, type Player, playerFromHeader } from "./player";

/** What every route handler gets: the request, the database and the time it arrived. */
interface BaseContext {
  request: Request;
  db: D1Database;
  receivedAt: number;
  /** The schedule and graph versions bundled into this deploy, for replaying games. */
  gameData: GameData;
}

export interface GameContext extends BaseContext {
  /**
   * Set when the request carries a well-formed player ID, whose player may not have a row yet, or
   * a signed-in account's ID: then it is the account's player, with its `accountId`.
   */
  player: Player | undefined;
}

export interface OpenContext extends BaseContext {
  /** The device's own player, when the request carries its ID and no account has it. */
  player: Player | undefined;
  site: Site;
  /** Undefined while accounts are closed. */
  loginDelivery: LoginCodeDelivery | undefined;
}

export interface SessionContext extends BaseContext {
  session: Session;
  /** The account's player, which its results and name hang on. */
  player: Player;
  site: Site;
  /** Undefined while accounts are closed. */
  loginDelivery: LoginCodeDelivery | undefined;
}

/** Who sent a request to the game's routes, or the status that refuses it. */
export type Identity =
  | { kind: "known"; player: Player | undefined; renewedCookie?: string | undefined }
  | { kind: "refused"; status: 400 | 401 };

const SIGNED_OUT = { kind: "refused", status: 401 } as const;
const MALFORMED = { kind: "refused", status: 400 } as const;

/**
 * Finds the caller by the one identity header it may send, and marks them seen today. A cookie
 * alone changes nothing. A player ID merged into an account, or an account the cookie isn't signed
 * in to, is a 401: this device is no longer signed in.
 */
export async function identify(
  request: Request,
  db: D1Database,
  receivedAt: number,
): Promise<Identity> {
  const accountId = request.headers.get(ACCOUNT_HEADER);
  if (accountId === null) {
    const caller = await identifyPlayer(request, db, receivedAt);
    return caller.kind === "claimed" ? SIGNED_OUT : caller;
  }
  if (request.headers.has(PLAYER_ID_HEADER)) return MALFORMED;
  const inUse = await useSession(request, db, receivedAt, accountId);
  if (!inUse) return SIGNED_OUT;
  return { kind: "known", player: inUse.player, renewedCookie: inUse.renewedCookie };
}

/** As `identify`, by the player ID alone, telling a claimed one apart. */
export async function identifyPlayer(
  request: Request,
  db: D1Database,
  receivedAt: number,
): Promise<Identity | { kind: "claimed" }> {
  const header = await playerFromHeader(request);
  if (header.kind === "malformed") return MALFORMED;
  if (header.kind === "anonymous") return { kind: "known", player: undefined };
  const { claimed } = await markSeen(db, header.player, calendarDay(receivedAt));
  return claimed ? { kind: "claimed" } : { kind: "known", player: header.player };
}

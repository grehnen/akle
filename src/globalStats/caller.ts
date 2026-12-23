import { ACCOUNT_HEADER } from "../api/accountContract";
import { PLAYER_ID_HEADER } from "../api/contract";
import { readSignedInAccount } from "../accounts/signedInAccount";
import type { KeyValueStorage } from "../progress/storage";
import { readPlayerId } from "./playerId";

/**
 * Who the device calls the results API as: its account while signed in, else its player. Opaque,
 * and a string so that effects and caches can compare it; send it with `callerHeader`.
 */
export type Caller = string;

const PLAYER = "player:";
const ACCOUNT = "account:";

export const playerCaller = (playerId: string): Caller => PLAYER + playerId;
export const accountCaller = (accountId: string): Caller => ACCOUNT + accountId;

/**
 * Who to call as, read fresh each time; undefined for a device that hasn't joined. An account wins
 * over a player ID left beside it by an old tab, which the next sync merges.
 */
export function readCaller(storage: KeyValueStorage): Caller | undefined {
  const account = readSignedInAccount(storage);
  if (account) return accountCaller(account.id);
  const playerId = readPlayerId(storage);
  return playerId === undefined ? undefined : playerCaller(playerId);
}

export const isAccountCaller = (caller: Caller | undefined): boolean =>
  accountIdOf(caller) !== undefined;

/** The account the caller is, if it is one. */
export const accountIdOf = (caller: Caller | undefined): string | undefined =>
  caller?.startsWith(ACCOUNT) ? caller.slice(ACCOUNT.length) : undefined;

/** The one header, name and value, that tells the server who is calling. */
export const callerHeader = (caller: Caller): [name: string, value: string] =>
  isAccountCaller(caller)
    ? [ACCOUNT_HEADER, caller.slice(ACCOUNT.length)]
    : [PLAYER_ID_HEADER, caller.slice(PLAYER.length)];

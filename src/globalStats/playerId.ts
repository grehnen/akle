import { readSignedInAccount } from "../accounts/signedInAccount";
import { type KeyValueStorage, readJson, writeJson } from "../progress/storage";

/** Where the player ID is kept once the player has joined (_Gå med_); absent until then. */
export const PLAYER_KEY = "akle:player";

/** The player ID, read fresh each time so a tab notices at once that the player withdrew. */
export function readPlayerId(storage: KeyValueStorage): string | undefined {
  const stored = readJson(storage, PLAYER_KEY);
  return typeof stored === "string" && stored !== "" ? stored : undefined;
}

/**
 * Joins global stats: creates the player ID on the device, offline or not, and keeps it. Joining
 * calls no server; an ID already kept is kept. Undefined on a signed-in device, which gets no
 * player ID: its account has joined already.
 */
export function joinGlobalStats(
  storage: KeyValueStorage,
  newId: () => string = () => crypto.randomUUID(),
): string | undefined {
  if (readSignedInAccount(storage)) return undefined;
  const existing = readPlayerId(storage);
  if (existing) return existing;
  const id = newId();
  writeJson(storage, PLAYER_KEY, id);
  return id;
}

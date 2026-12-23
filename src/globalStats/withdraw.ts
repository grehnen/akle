import { forgetCountedItinerarySends } from "../freePlay/itinerarySaves";
import { forgetCountedTripSends } from "../freePlay/tripSaves";
import { type KeyValueStorage, removeKey } from "../progress/storage";
import { readSignedInAccount } from "../accounts/signedInAccount";
import { type ApiFetch, deletePlayer } from "./apiClient";
import { playerCaller } from "./caller";
import { PLAYER_KEY, readPlayerId } from "./playerId";
import type { ResultSender } from "./resultSender";

/**
 * Withdraws from global statistik (_Lämna global statistik_): stops this tab sending, waits for the request in flight, then erases
 * the player's server data. Once erased, the player ID goes from the device, so every tab stops
 * sending, and the free-play and itinerary results the server counted are made unsent again,
 * for a later _Gå med_ to send under a new ID. Daily results keep their marks, so they're never
 * counted twice. False when the erasure failed: the player stays joined with the same ID.
 */
export async function withdrawFromGlobalStats({
  storage,
  fetch,
  sender,
}: {
  storage: KeyValueStorage;
  fetch: ApiFetch;
  sender: ResultSender;
}): Promise<boolean> {
  return sender.whileStopped(async () => {
    // A player ID beside an account is about to be merged into it, results and all.
    if (readSignedInAccount(storage)) return false;
    const playerId = readPlayerId(storage);
    if (!playerId) return true;
    const reply = await deletePlayer(fetch, playerCaller(playerId));
    if (reply.kind !== "ok") return false;
    removeKey(storage, PLAYER_KEY);
    forgetCountedTripSends(storage);
    forgetCountedItinerarySends(storage);
    return true;
  });
}

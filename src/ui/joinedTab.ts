import { useEffect, useState } from "react";
import type { ApiReply } from "../globalStats/apiClient";

/**
 * What a Topplista tab shows: the _Gå med_ card until the player joins, then what it loads, or
 * that it can't be shown. Global statistik keeps a pool on screen between trips: see `PoolState`.
 */
export type JoinedTabState<Loaded> =
  | { kind: "not-joined" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "loaded"; loaded: Loaded };

/**
 * Loads a tab's contents each time `load` or the other inputs change (never kept for offline
 * viewing): only for a joined player, once their own result's send has settled. `reload`
 * changes to load again, as when the player's own result is answered or on _Försök igen_;
 * `refresh` changes to load again while what's shown stays, so it isn't swapped for _loading_.
 * `load` must keep its identity between renders, as with `useCallback`.
 */
export function useJoinedLoad<Loaded>(
  load: () => Promise<ApiReply<Loaded>>,
  {
    playerId,
    sending,
    reload,
    refresh,
  }: {
    playerId: string | undefined;
    sending: Promise<unknown> | undefined;
    reload: string;
    refresh?: unknown;
  },
): JoinedTabState<Loaded> {
  const [shown, setShown] = useState<{ key: unknown[]; state: JoinedTabState<Loaded> }>();
  const key = [load, playerId, sending, reload];
  useEffect(() => {
    if (!playerId) return;
    let current = true;
    const run = async () => {
      await sending;
      const reply = await load();
      if (!current) return;
      const state: JoinedTabState<Loaded> =
        reply.kind === "ok" ? { kind: "loaded", loaded: reply.value } : { kind: "unavailable" };
      setShown({ key: [load, playerId, sending, reload], state });
    };
    void run();
    return () => {
      current = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- refresh only loads again.
  }, [load, playerId, sending, reload, refresh]);
  if (!playerId) return { kind: "not-joined" };
  const fresh = shown && shown.key.every((part, index) => part === key[index]);
  return fresh ? shown.state : { kind: "loading" };
}

/**
 * Why the player's own row isn't marked: their result is still unsent, can't count, or (an
 * itinerary) holds too many guesses for the server to rank.
 */
export type OwnResultNote = "unsent" | "not-counted" | "too-many-guesses";

/** The note a tab shows under its pool or board when the player's own row isn't marked. */
export const OWN_RESULT_NOTES: Record<OwnResultNote, string> = {
  unsent: "Ditt resultat skickas när du är uppkopplad igen",
  "not-counted": "Ditt resultat kunde inte räknas",
  "too-many-guesses": "För många gissningar för topplistan",
};

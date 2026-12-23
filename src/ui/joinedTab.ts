import { useEffect, useEffectEvent, useState } from "react";
import type { ApiReply } from "../globalStats/apiClient";
import { type Caller, isAccountCaller } from "../globalStats/caller";
import { useSignInsSinceOver } from "./useSignInsSinceOver";

/**
 * What a Topplista or a link's Fördelning shows: the _Gå med_ card until the player joins, then what it loads, or
 * that it can't be shown. A daily trip's Fördelning keeps its pool between trips: see `PoolState`.
 */
export type JoinedTabState<Loaded> =
  | { kind: "not-joined" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  /** The server says the device is no longer signed in, so only signing in again helps. */
  | { kind: "signed-out" }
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
    caller,
    signIn,
    sending,
    reload: reloadAsked,
    refresh,
  }: {
    caller: Caller | undefined;
    signIn: string | null;
    sending: Promise<unknown> | undefined;
    reload: string;
    refresh?: unknown;
  },
): JoinedTabState<Loaded> {
  const [shown, setShown] = useState<{ key: unknown[]; state: JoinedTabState<Loaded> }>();
  const [signIns, noteOver] = useSignInsSinceOver(signIn);
  const reload = `${reloadAsked}:${signIns}`;
  const onSignedOut = useEffectEvent(noteOver);
  const signInNow = useEffectEvent(() => signIn);
  const key = [load, caller, sending, reload];
  useEffect(() => {
    if (!caller) return;
    let current = true;
    const run = async () => {
      await sending;
      const signInAsked = signInNow();
      const reply = await load();
      if (!current) return;
      const state: JoinedTabState<Loaded> =
        reply.kind === "ok"
          ? { kind: "loaded", loaded: reply.value }
          : { kind: reply.kind === "signed-out" ? "signed-out" : "unavailable" };
      if (state.kind === "signed-out") onSignedOut(signInAsked);
      setShown({ key: [load, caller, sending, reload], state });
    };
    void run();
    return () => {
      current = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- refresh only loads again.
  }, [load, caller, sending, reload, refresh]);
  if (!caller) return { kind: "not-joined" };
  const fresh = shown && shown.key.every((part, index) => part === key[index]);
  return fresh ? shown.state : { kind: "loading" };
}

/** Which of a player's results counts: an account's best, else the first the server got. */
export const countedResultWord = (caller: Caller | undefined) =>
  isAccountCaller(caller) ? "bästa" : "första";

/** Why the player's own row isn't marked: their result is still unsent, or can't count. */
export type OwnResultNote = "unsent" | "not-counted";

/** The note a tab shows under its pool or board when the player's own row isn't marked. */
export const OWN_RESULT_NOTES: Record<OwnResultNote, string> = {
  unsent: "Ditt resultat skickas när du är uppkopplad igen",
  "not-counted": "Ditt resultat kunde inte räknas",
};

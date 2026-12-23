import { useEffect, useEffectEvent, useState } from "react";
import type { ApiFetch } from "../globalStats/apiClient";
import { type Caller, isAccountCaller, playerCaller, readCaller } from "../globalStats/caller";
import type { GlobalStats } from "../globalStats/globalStats";
import { joinGlobalStats } from "../globalStats/playerId";
import { storedSignIn } from "../accounts/signedInAccount";
import type { KeyValueStorage } from "../progress/storage";

/** What a Global statistik tab needs from the view it's in. */
export type GlobalStatsSession = {
  /** Who the player is on the server: their account, or their player once joined. */
  caller: Caller | undefined;
  /** The account's sign-in, as `storedSignIn`: a tab that found it over loads again at a new one. */
  signIn: string | null;
  fetch: ApiFetch;
  /** Where the device keeps the player's choices, such as Alla / Vänner. */
  storage: KeyValueStorage;
  /** The player's own result on its way to the server; the tab loads once it's answered. */
  sending: Promise<unknown> | undefined;
  /** _Gå med_: joins, sends the result on screen first, and the sweep follows once it's answered. */
  onJoin: () => void;
  /** _Försök igen_: sends a result (the one on screen unless keyed) at once if it's still unsent. */
  onRetry: (key?: string) => void;
};

/**
 * Joining and sending for a view whose result on screen is `ownKey`. `sendOwnOnJoin` replaces
 * how joining sends that result, as when it must go out only once. The view renders again, and
 * `onAnswer` runs, whenever a send is answered or fails, here or in a sweep, an account's history
 * is synced, or another tab changes storage, so stored results are read afresh.
 */
export function useGlobalStatsSession({
  storage,
  globalStats,
  ownKey,
  sendOwnOnJoin,
  onAnswer,
}: {
  storage: KeyValueStorage;
  globalStats: GlobalStats | undefined;
  ownKey: string | undefined;
  sendOwnOnJoin?: () => boolean;
  onAnswer?: () => void;
}): {
  session: GlobalStatsSession | undefined;
  /** Sends a result (the one on screen unless keyed) at once if unsent; true if it went out. */
  sendAtOnce: (key?: string) => boolean;
} {
  const sender = globalStats?.sender;
  const [caller, setCaller] = useState(() => readCaller(storage));
  const [sending, setSending] = useState<Promise<unknown>>();
  const [, setAnswers] = useState(0);
  const answered = useEffectEvent(() => {
    // Signing in and out reaches an open view, also from another tab.
    const callerNow = readCaller(storage);
    if (isAccountCaller(callerNow) || isAccountCaller(caller)) setCaller(callerNow);
    setAnswers((count) => count + 1);
    onAnswer?.();
  });
  useEffect(() => sender?.subscribe(() => answered()), [sender]);
  const accountSync = globalStats?.accountSync;
  useEffect(() => accountSync?.subscribe(() => answered()), [accountSync]);

  const sendAtOnce = (key = ownKey) => {
    const unsent = sender?.unsent().filter((result) => result.key === key) ?? [];
    if (!sender || !readCaller(storage) || unsent.length === 0) return false;
    setSending(sender.sendNow(unsent));
    return true;
  };
  const session: GlobalStatsSession | undefined = globalStats && {
    caller,
    signIn: storedSignIn(storage),
    fetch: globalStats.fetch,
    storage,
    sending,
    onJoin: () => {
      const playerId = joinGlobalStats(storage);
      // Without one, another tab has signed in since the card was shown.
      setCaller(playerId === undefined ? readCaller(storage) : playerCaller(playerId));
      const sentOwn = sendOwnOnJoin ? sendOwnOnJoin() : sendAtOnce();
      if (!sentOwn) void globalStats.sender.sweep("join");
    },
    onRetry: (key) => void sendAtOnce(key),
  };
  return { session, sendAtOnce };
}

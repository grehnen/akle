import { useEffect, useEffectEvent, useState } from "react";
import type { ApiFetch } from "../globalStats/apiClient";
import type { GlobalStats } from "../globalStats/globalStats";
import { joinGlobalStats, readPlayerId } from "../globalStats/playerId";
import type { KeyValueStorage } from "../progress/storage";

/** What a global stats tab (Global statistik, a Topplista) needs from the view it's in. */
export type GlobalStatsSession = {
  /** The player ID, once joined. */
  playerId: string | undefined;
  fetch: ApiFetch;
  /** The player's own result on its way to the server; the tab loads once it's answered. */
  sending: Promise<unknown> | undefined;
  /** Unsent finished results besides the one on screen, which joining sends too. */
  earlierResults: number;
  /** _Gå med_: joins, sends the result on screen first, and the sweep follows once it's answered. */
  onJoin: () => void;
  /** _Försök igen_: sends a result (the one on screen unless keyed) at once if it's still unsent. */
  onRetry: (key?: string) => void;
};

/**
 * Joining and sending for a view whose result on screen is `ownKey`. `sendOwnOnJoin` replaces
 * how joining sends that result, as when it must go out only once. The view renders again, and
 * `onAnswer` runs, whenever a send is answered or fails, here or in a sweep, or another tab
 * changes storage, so stored results are read afresh for their sent markers.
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
  const [playerId, setPlayerId] = useState(() => readPlayerId(storage));
  const [sending, setSending] = useState<Promise<unknown>>();
  const [, setAnswers] = useState(0);
  const answered = useEffectEvent(() => {
    setAnswers((count) => count + 1);
    onAnswer?.();
  });
  useEffect(() => sender?.subscribe(() => answered()), [sender]);

  const sendAtOnce = (key = ownKey) => {
    const unsent = sender?.unsent().filter((result) => result.key === key) ?? [];
    if (!sender || !readPlayerId(storage) || unsent.length === 0) return false;
    setSending(sender.sendNow(unsent));
    return true;
  };
  const session: GlobalStatsSession | undefined = globalStats && {
    playerId,
    fetch: globalStats.fetch,
    sending,
    // Read only when a tab shows it, as finding unsent results reads the device's storage.
    get earlierResults() {
      return globalStats.sender.unsent().filter((result) => result.key !== ownKey).length;
    },
    onJoin: () => {
      setPlayerId(joinGlobalStats(storage));
      const sentOwn = sendOwnOnJoin ? sendOwnOnJoin() : sendAtOnce();
      if (!sentOwn) void globalStats.sender.sweep("join");
    },
    onRetry: (key) => void sendAtOnce(key),
  };
  return { session, sendAtOnce };
}

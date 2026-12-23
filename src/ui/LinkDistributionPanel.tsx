import { type ReactNode, useCallback, useState } from "react";
import type { ApiFetch, ApiReply } from "../globalStats/apiClient";
import type { Caller } from "../globalStats/caller";
import type { SendStatus } from "../globalStats/sentMarker";
import { JoinCard } from "./JoinCard";
import { countedResultWord, OWN_RESULT_NOTES, useJoinedLoad } from "./joinedTab";
import { PoolUnavailable } from "./PoolUnavailable";
import { SignedOutNote } from "./SignedOutNote";
import { type Figure, FigureList } from "./StatsPanel";
import type { GlobalStatsSession } from "./useGlobalStatsSession";
import "./GlobalStatsPanel.css";

/**
 * A free-play or itinerary link's Fördelning, as both share it: the pool loads each time the view
 * opens, and again once the result on screen is answered, here or by a sweep, or on _Försök igen_.
 */
export function LinkDistributionPanel<Own, Pool extends { own: Own | null }>({
  loadPool,
  linkPayload,
  session,
  status,
  deviceResult,
  figures,
  renderChart,
}: {
  loadPool: (
    fetch: ApiFetch,
    caller: Caller | undefined,
    linkPayload: string,
  ) => Promise<ApiReply<Pool & { own: Own | null }>>;
  /** The link's payload, which its pool is kept by. */
  linkPayload: string;
  session: GlobalStatsSession;
  /** Where the result on screen stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  /** Where the device's result lands in the pool; a note says so when another one counts. */
  deviceResult: Own;
  figures: (pool: Pool) => Figure[];
  /** The pool's chart, marking the player's own column only when `own` is given. */
  renderChart: (pool: Pool, own: Own | undefined) => ReactNode;
}) {
  const { fetch, caller, signIn, sending, onJoin, onRetry } = session;
  const [attempt, setAttempt] = useState(0);
  const load = useCallback(
    () => loadPool(fetch, caller, linkPayload),
    [loadPool, fetch, caller, linkPayload],
  );
  const state = useJoinedLoad(load, { caller, signIn, sending, reload: `${status}:${attempt}` });
  switch (state.kind) {
    case "not-joined":
      return <JoinCard teaser="distribution" onJoin={onJoin} />;
    case "loading":
      return <p className="global-stats-note">Laddar global statistik…</p>;
    case "signed-out":
      return <SignedOutNote className="global-stats-note" />;
    case "unavailable":
      return (
        <PoolUnavailable
          onRetry={() => {
            onRetry();
            setAttempt((count) => count + 1);
          }}
        />
      );
    case "loaded": {
      const pool = state.loaded;
      const ownResult = status === "counted" ? undefined : status;
      const own = ownResult ? undefined : (pool.own ?? undefined);
      return (
        <>
          <div className="stats global-pool">
            <FigureList className="stats-figures pool-figures" figures={figures(pool)} />
            {renderChart(pool, own)}
          </div>
          {ownResult && <p className="global-stats-note">{OWN_RESULT_NOTES[ownResult]}</p>}
          {own !== undefined && own !== deviceResult && (
            <p className="global-stats-note">
              Fördelningen räknar ditt {countedResultWord(caller)} resultat
            </p>
          )}
        </>
      );
    }
  }
}

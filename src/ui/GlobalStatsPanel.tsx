import { useCallback, useState } from "react";
import type { DailyOutcome, DailyPool } from "../api/contract";
import { isLoss } from "../api/dailyOutcome";
import { loadDailyPool } from "../globalStats/apiClient";
import { dailyResultKey } from "../globalStats/dailyResults";
import { MIN_PLAYERS_FOR_PERCENTILE, poolPercentile } from "../globalStats/percentile";
import { sendStatus } from "../globalStats/sentMarker";
import type { History } from "../progress/history";
import { percent, rowLabel, type TripDistances } from "../progress/stats";
import { DistributionChart } from "./DistributionChart";
import { type Figure, FigureList } from "./StatsPanel";
import { JoinCard } from "./JoinCard";
import {
  type JoinedTabState,
  OWN_RESULT_NOTES,
  type OwnResultNote,
  useJoinedLoad,
} from "./joinedTab";
import { TripStepper } from "./TripStepper";
import type { GlobalStatsSession } from "./useGlobalStatsSession";
import "./GlobalStatsPanel.css";

type GlobalStatsPanelProps = {
  /** Today's trip, where the ‹ Resa #n › stepper starts and stops. */
  tripNumber: number;
  /** The device's own history, which places _Du_; the pool never says which row is the player's. */
  history: History;
  distances: TripDistances;
  session: GlobalStatsSession;
};

/**
 * The Global statistik tab: a ‹ Resa #n › stepper over the _Gå med_ card until the player joins,
 * then the shown trip's pool, loaded each time the tab opens or steps (pools are never kept for
 * offline viewing).
 */
export function GlobalStatsPanel({
  tripNumber: today,
  history,
  distances,
  session,
}: GlobalStatsPanelProps) {
  const { playerId, fetch, sending, earlierResults, onJoin, onRetry } = session;
  const [tripNumber, setTripNumber] = useState(today);
  const entry = history[tripNumber];
  const status = entry && sendStatus(entry);
  const [attempt, setAttempt] = useState(0);
  // The pool loads again once the trip's own result is answered, here or by a sweep.
  const load = useCallback(
    () => loadDailyPool(fetch, playerId, tripNumber),
    [fetch, playerId, tripNumber],
  );
  const state = useJoinedLoad(load, { playerId, sending, reload: `${status}:${attempt}` });
  const you = entry && rowLabel(entry, distances[tripNumber]);
  return (
    <section className="global-stats" aria-label="Global statistik">
      <TripStepper tripNumber={tripNumber} today={today} onStep={setTripNumber} />
      <PoolTab
        state={state}
        you={you}
        ownResult={status === "counted" ? undefined : status}
        earlierResults={earlierResults}
        onJoin={onJoin}
        onRetry={() => {
          onRetry(dailyResultKey(tripNumber));
          setAttempt((count) => count + 1);
        }}
      />
      {state.kind === "loaded" && entry === undefined && (
        <p className="global-stats-note">Du spelade inte den här resan</p>
      )}
    </section>
  );
}

/** A tab state as shown; Global statistik and the stepper's past trips share it. */
export function PoolTab({
  state,
  you,
  ownResult,
  earlierResults,
  onJoin,
  onRetry,
}: {
  /** What the tab shows for the trip it's on. */
  state: JoinedTabState<DailyPool>;
  /** The player's own row, from the device's history; none if they didn't play the trip. */
  you: DailyOutcome | undefined;
  /** Set when the player's own result isn't counted (yet): the pool shows without _Du_. */
  ownResult?: OwnResultNote;
  earlierResults?: number;
  onJoin: () => void;
  onRetry: () => void;
}) {
  switch (state.kind) {
    case "not-joined":
      return <JoinCard shows="Global statistik" earlierResults={earlierResults} onJoin={onJoin} />;
    case "loading":
      return <p className="global-stats-note">Laddar global statistik…</p>;
    case "unavailable":
      return (
        <div role="alert" className="global-stats-unavailable">
          <p className="global-stats-note">Global statistik kan inte visas just nu</p>
          <button type="button" className="global-stats-retry" onClick={onRetry}>
            Försök igen
          </button>
        </div>
      );
    case "loaded":
      return (
        <>
          <DailyPoolView pool={state.loaded} you={ownResult ? undefined : you} />
          {ownResult && <p className="global-stats-note">{OWN_RESULT_NOTES[ownResult]}</p>}
        </>
      );
  }
}

/**
 * Spelare, Vinst % and topp X %, over the pool's distribution with _Du_ on the player's row. In a
 * pool too small to rank, a note says when topp X % will show; a loss never gets one.
 */
export function DailyPoolView({ pool, you }: { pool: DailyPool; you: DailyOutcome | undefined }) {
  const percentile = you && poolPercentile(pool, you);
  const figures: Figure[] = [
    ["Spelare", pool.players.toLocaleString("sv-SE")],
    ["Vinst %", percent(pool.wins, pool.players)],
  ];
  if (percentile !== undefined) figures.push(["Du", `topp ${percentile} %`]);
  return (
    <div className="stats">
      <FigureList className="stats-figures pool-figures" figures={figures} />
      <DistributionChart
        label="Alla spelares fördelning"
        marker="Du"
        rows={pool.rows.map((row) => ({
          label: row.outcome,
          count: row.results,
          withHints: row.withHints,
          value: `${percent(row.results, pool.players)} %`,
          current: row.outcome === you,
        }))}
      />
      {pool.players < MIN_PLAYERS_FOR_PERCENTILE && you !== undefined && !isLoss(you) && (
        <p className="global-stats-note">
          topp X % visas när minst {MIN_PLAYERS_FOR_PERCENTILE} har spelat
        </p>
      )}
    </div>
  );
}

import { useState } from "react";
import type { DailyOutcome, DailyPool } from "../api/contract";
import { possibleRows } from "../api/dailyOutcome";
import { dailyResultKey } from "../globalStats/dailyResults";
import { poolPercentile } from "../globalStats/percentile";
import { poolCacheFor } from "../globalStats/poolCache";
import { sendStatus } from "../globalStats/sentMarker";
import type { History } from "../progress/history";
import { percent, rowLabel, type TripDistances } from "../progress/stats";
import { type Figure, FigureList } from "./StatsPanel";
import { DailyLeaderboardPanel } from "./DailyLeaderboardPanel";
import { JoinCard } from "./JoinCard";
import { OWN_RESULT_NOTES, type OwnResultNote } from "./joinedTab";
import { PoolChart } from "./PoolChart";
import { outcomeColumns } from "./poolColumns";
import { PoolUnavailable } from "./PoolUnavailable";
import { SignedOutNote } from "./SignedOutNote";
import { StatsViews } from "./StatsViews";
import { TripStepper } from "./TripStepper";
import { type PoolState, useDailyPool } from "./useDailyPool";
import type { GlobalStatsSession } from "./useGlobalStatsSession";
import "./GlobalStatsPanel.css";

type GlobalStatsPanelProps = {
  /** Today's trip, where the ‹ Resa #n › stepper starts and stops. */
  tripNumber: number;
  /** The device's own history, which places _Du_; the pool never says which row is the player's. */
  history: History;
  distances: TripDistances;
  /** Whether today's game on screen isn't the one that counts: another device or tab came first. */
  earlierGameCounts?: boolean;
  session: GlobalStatsSession;
};

/**
 * The Global statistik tab: a ‹ Resa #n › stepper over the _Gå med_ card until the player joins,
 * then the shown trip's Fördelning, which it opens on, or its Topplista. Stepping keeps the view.
 */
export function GlobalStatsPanel({
  tripNumber: today,
  history,
  distances,
  earlierGameCounts = false,
  session,
}: GlobalStatsPanelProps) {
  const [tripNumber, setTripNumber] = useState(today);
  const entry = history[tripNumber];
  return (
    <section className="global-stats" aria-label="Global statistik">
      <TripStepper tripNumber={tripNumber} today={today} onStep={setTripNumber} />
      <StatsViews joined={session.caller !== undefined} defaultView="distribution">
        {(view) =>
          view === "distribution" ? (
            <DailyDistribution
              tripNumber={tripNumber}
              today={today}
              history={history}
              distances={distances}
              earlierGameCounts={earlierGameCounts}
              session={session}
            />
          ) : (
            <>
              <DailyLeaderboardPanel
                key={tripNumber}
                tripNumber={tripNumber}
                status={entry && sendStatus(entry)}
                earlierGameCounts={earlierGameCounts && tripNumber === today}
                session={session}
              />
              {entry === undefined && <NotPlayedNote />}
            </>
          )
        }
      </StatsViews>
    </section>
  );
}

function NotPlayedNote() {
  return <p className="global-stats-note">Du spelade inte den här resan</p>;
}

/**
 * The shown trip's pool. Pools are kept in memory for the page session only, never for offline
 * viewing: a pool loaded in the last minute shows without asking again, and stepping keeps the last
 * pool on screen until the next one is in.
 */
function DailyDistribution({
  tripNumber,
  today,
  history,
  distances,
  earlierGameCounts = false,
  session,
}: GlobalStatsPanelProps & { today: number }) {
  const { caller, signIn, fetch, sending, onJoin, onRetry } = session;
  const status = history[tripNumber] && sendStatus(history[tripNumber]);
  const [attempt, setAttempt] = useState(0);
  // The pool loads again once the trip's own result is answered, here or by a sweep.
  const state = useDailyPool({
    cache: poolCacheFor(fetch),
    tripNumber,
    today,
    caller,
    signIn,
    sending,
    reload: `${status}:${attempt}`,
  });
  // While the next trip loads the last trip's pool stays, with the last trip's _Du_.
  const poolTrip = state.kind === "loaded" ? state.tripNumber : tripNumber;
  const entry = history[poolTrip];
  const poolStatus = entry && sendStatus(entry);
  const you = entry && rowLabel(entry, distances[poolTrip]);
  return (
    <>
      <PoolTab
        state={state}
        you={you}
        ownResult={poolStatus === "counted" ? undefined : poolStatus}
        firstResultCounted={earlierGameCounts && poolTrip === today}
        onJoin={onJoin}
        onRetry={() => {
          onRetry(dailyResultKey(tripNumber));
          setAttempt((count) => count + 1);
        }}
      />
      {state.kind === "loaded" && entry === undefined && <NotPlayedNote />}
    </>
  );
}

/** A pool's state as shown; today's trip and the stepper's past trips share it. */
export function PoolTab({
  state,
  you,
  ownResult,
  firstResultCounted = false,
  onJoin,
  onRetry,
}: {
  /** What the tab shows for the trip it's on. */
  state: PoolState;
  /** The player's own row, from the device's history; none if they didn't play the trip. */
  you: DailyOutcome | undefined;
  /** Set when the player's own result isn't counted (yet): the pool shows without _Du_. */
  ownResult?: OwnResultNote;
  /** Set when the counted result isn't the one on screen: a note says the first counts. */
  firstResultCounted?: boolean;
  onJoin: () => void;
  onRetry: () => void;
}) {
  switch (state.kind) {
    case "not-joined":
      return <JoinCard teaser="distribution" onJoin={onJoin} />;
    case "loading":
      return <p className="global-stats-note">Laddar global statistik…</p>;
    case "unavailable":
      return <PoolUnavailable onRetry={onRetry} />;
    case "signed-out":
      return <SignedOutNote className="global-stats-note" />;
    case "loaded":
      return (
        <>
          <DailyPoolView
            tripNumber={state.tripNumber}
            pool={state.pool}
            you={ownResult ? undefined : you}
            updating={state.updating}
          />
          {ownResult && <p className="global-stats-note">{OWN_RESULT_NOTES[ownResult]}</p>}
          {!ownResult && firstResultCounted && (
            <p className="global-stats-note">Fördelningen räknar ditt första resultat</p>
          )}
        </>
      );
  }
}

/**
 * Spelare and Vinst % over the pool's columns, _Du_ pointing at the player's own column with
 * their topp X % once the pool is big enough to rank; a loss never gets one.
 */
export function DailyPoolView({
  tripNumber,
  pool,
  you,
  updating = false,
}: {
  /** The trip the pool is of, which the chart is named for; the stepper may be on the next. */
  tripNumber: number;
  pool: DailyPool;
  you: DailyOutcome | undefined;
  /** The next pool is loading: this one stays, figures and chart dimmed, so the columns can move. */
  updating?: boolean;
}) {
  const percentile = you && poolPercentile(pool, you);
  const figures: Figure[] = [
    ["Spelare", pool.players.toLocaleString("sv-SE")],
    ["Vinst %", percent(pool.wins, pool.players)],
  ];
  return (
    <div className="stats global-pool" aria-busy={updating || undefined}>
      <FigureList className="stats-figures pool-figures" figures={figures} />
      <PoolChart
        {...outcomeColumns(possibleRows(pool))}
        players={pool.players}
        current={you}
        label={`Alla spelares fördelning, resa #${tripNumber}`}
        marker="Du"
        markerNote={percentile === undefined ? undefined : `topp ${percentile} %`}
      />
    </div>
  );
}

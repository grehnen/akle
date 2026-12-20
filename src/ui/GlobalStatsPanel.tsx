import { useEffect, useState } from "react";
import { DAILY_OUTCOMES, type DailyOutcome, type DailyPool } from "../api/contract";
import { type ApiFetch, loadDailyPool } from "../globalStats/apiClient";
import { MIN_PLAYERS_FOR_PERCENTILE, poolPercentile } from "../globalStats/percentile";
import { sendStatus } from "../globalStats/sentMarker";
import type { History } from "../progress/history";
import { rowLabel, type TripDistances } from "../progress/stats";
import { DistributionChart } from "./DistributionChart";
import { type Figure, FigureList } from "./StatsPanel";
import { JoinCard } from "./JoinCard";
import { TripStepper } from "./TripStepper";
import "./GlobalStatsPanel.css";

/** What the Global statistik tab shows for the trip it's on. */
export type PoolTabState =
  | { kind: "not-joined" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "pool"; pool: DailyPool };

type GlobalStatsPanelProps = {
  /** Today's trip, where the ‹ Resa #n › stepper starts and stops. */
  tripNumber: number;
  /** The device's own history, which places _Du_; the pool never says which row is the player's. */
  history: History;
  distances: TripDistances;
  /** The player ID, once joined. */
  playerId: string | undefined;
  onJoin: () => void;
  fetch: ApiFetch;
  /** The player's own result on its way to the server; the pool loads once it's answered. */
  sending: Promise<unknown> | undefined;
  /** Unsent finished results besides this one, which joining sends too. */
  earlierResults?: number;
  /** _Försök igen_: sends the trip's own result at once if it's still unsent. */
  onRetry?: (tripNumber: number) => void;
};

/** Why the player's own row isn't marked: their result is still unsent, or can't count. */
export type OwnResultNote = "unsent" | "not-counted";

/**
 * The Global statistik tab: a ‹ Resa #n › stepper over the _Gå med_ card until the player joins,
 * then the shown trip's pool, loaded each time the tab opens or steps (pools are never kept for
 * offline viewing).
 */
export function GlobalStatsPanel({
  tripNumber: today,
  history,
  distances,
  playerId,
  onJoin,
  fetch,
  sending,
  earlierResults,
  onRetry,
}: GlobalStatsPanelProps) {
  const [tripNumber, setTripNumber] = useState(today);
  const entry = history[tripNumber];
  const status = entry && sendStatus(entry);
  const [attempt, setAttempt] = useState(0);
  // The pool loads again once the trip's own result is answered, here or by a sweep.
  const state = useDailyPool(fetch, playerId, tripNumber, sending, `${status}:${attempt}`);
  const label = entry && rowLabel(entry, distances[tripNumber]);
  const you = DAILY_OUTCOMES.find((outcome) => outcome === label);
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
          onRetry?.(tripNumber);
          setAttempt((count) => count + 1);
        }}
      />
      {state.kind === "pool" && entry === undefined && (
        <p className="global-stats-note">Du spelade inte den här resan</p>
      )}
    </section>
  );
}

function useDailyPool(
  fetch: ApiFetch,
  playerId: string | undefined,
  tripNumber: number,
  sending: Promise<unknown> | undefined,
  reload: string,
): PoolTabState {
  const [loaded, setLoaded] = useState<{ key: unknown[]; state: PoolTabState }>();
  const key = [fetch, playerId, tripNumber, sending, reload];
  useEffect(() => {
    if (!playerId) return;
    let current = true;
    const load = async () => {
      await sending;
      const reply = await loadDailyPool(fetch, playerId, tripNumber);
      if (!current) return;
      const state: PoolTabState =
        reply.kind === "ok" ? { kind: "pool", pool: reply.value } : { kind: "unavailable" };
      setLoaded({ key: [fetch, playerId, tripNumber, sending, reload], state });
    };
    void load();
    return () => {
      current = false;
    };
  }, [fetch, playerId, tripNumber, sending, reload]);
  if (!playerId) return { kind: "not-joined" };
  const fresh = loaded && loaded.key.every((part, index) => part === key[index]);
  return fresh ? loaded.state : { kind: "loading" };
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
  state: PoolTabState;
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
      return (
        <JoinCard shows="Global statistik" earlierResults={earlierResults} onJoin={onJoin} />
      );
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
    case "pool":
      return (
        <>
          <DailyPoolView pool={state.pool} you={ownResult ? undefined : you} />
          {ownResult && <p className="global-stats-note">{OWN_RESULT_NOTES[ownResult]}</p>}
        </>
      );
  }
}

const OWN_RESULT_NOTES: Record<OwnResultNote, string> = {
  unsent: "Ditt resultat skickas när du är uppkopplad igen",
  "not-counted": "Ditt resultat kunde inte räknas",
};

/**
 * Spelare, Vinst % and topp X %, over the pool's distribution with _Du_ on the player's row. In a
 * pool too small to rank, a note says when topp X % will show; a loss never gets one.
 */
export function DailyPoolView({ pool, you }: { pool: DailyPool; you: DailyOutcome | undefined }) {
  const percentile = you && poolPercentile(pool, you);
  const figures: Figure[] = [
    ["Spelare", pool.players.toLocaleString("sv-SE")],
    ["Vinst %", sharePercent(pool.wins, pool.players)],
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
          value: `${sharePercent(row.results, pool.players)} %`,
          current: row.outcome === you,
        }))}
      />
      {pool.players < MIN_PLAYERS_FOR_PERCENTILE && you !== undefined && !you.endsWith("ifrån") && (
        <p className="global-stats-note">
          topp X % visas när minst {MIN_PLAYERS_FOR_PERCENTILE} har spelat
        </p>
      )}
    </div>
  );
}

const sharePercent = (count: number, total: number) =>
  total === 0 ? 0 : Math.round((count / total) * 100);

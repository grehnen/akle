import type { DailyTripLoad } from "../daily/loadDailyTrip";
import { useState } from "react";
import type { GlobalStats } from "../globalStats/globalStats";
import type { TripDistances } from "../progress/stats";
import { browserSessionStorage, browserStorage, type KeyValueStorage } from "../progress/storage";
import { DailyPlayScreen } from "./DailyPlayScreen";

type DailyTripViewProps = {
  daily: DailyTripLoad | undefined;
  /** The distances of the trips in the history, today's included, to place losses in the stats. */
  distances?: TripDistances;
  storage?: KeyValueStorage;
  /** Where view choices that last one browser session are kept; sessionStorage by default. */
  sessionStorage?: KeyValueStorage;
  now?: Date;
  /** Shows the Global statistik tab; absent while the launch switch is off. */
  globalStats?: GlobalStats;
};

export function DailyTripView({
  daily,
  distances,
  storage,
  sessionStorage,
  now,
  globalStats,
}: DailyTripViewProps) {
  const [fallbackStorage] = useState(browserStorage);
  const [fallbackSessionStorage] = useState(browserSessionStorage);
  // Counts the times another player's game took the place of the one on the board.
  const [gamesReplaced, setGamesReplaced] = useState(0);
  const [openedAt] = useState(() => now ?? new Date());
  if (daily === undefined) {
    return <p>Laddar dagens resa…</p>;
  }
  if (daily.kind === "no-trip") {
    return <p role="status">Ingen resa i dag. Titta in igen i morgon!</p>;
  }
  return (
    <DailyPlayScreen
      key={`${daily.trip.number}:${gamesReplaced}`}
      graph={daily.graph}
      trip={daily.trip}
      distances={distances ?? { [daily.trip.number]: daily.trip.n }}
      storage={storage ?? fallbackStorage}
      sessionStorage={sessionStorage ?? fallbackSessionStorage}
      now={openedAt}
      globalStats={globalStats}
      onGameReplaced={() => setGamesReplaced((count) => count + 1)}
    />
  );
}

import type { DailyTripLoad } from "../daily/loadDailyTrip";
import { useState } from "react";
import { type ApiFetch, browserFetch } from "../globalStats/apiClient";
import { unsentDailyResults } from "../globalStats/dailyResults";
import { globalStatsShown } from "../globalStats/launch";
import { createResultSender, type ResultSender } from "../globalStats/resultSender";
import type { TripDistances } from "../progress/stats";
import { browserSessionStorage, browserStorage, type KeyValueStorage } from "../progress/storage";
import { DailyPlayScreen } from "./DailyPlayScreen";

type DailyTripViewProps = {
  daily: DailyTripLoad | undefined;
  /** The distances of the trips lost before today, to place those losses in the stats. */
  pastDistances?: TripDistances;
  storage?: KeyValueStorage;
  /** Where view choices that last one browser session are kept; sessionStorage by default. */
  sessionStorage?: KeyValueStorage;
  now?: Date;
  /** How the results API is reached; the browser's `fetch` by default. */
  fetch?: ApiFetch;
  /** The launch switch: whether global stats show; on in development and PR previews only. */
  globalStatsOpen?: boolean;
  /** Sends results, shared with the app's sweeps; one of its own over `fetch` by default. */
  sender?: ResultSender;
};

export function DailyTripView({
  daily,
  pastDistances = NO_DISTANCES,
  storage,
  sessionStorage,
  now,
  fetch = browserFetch,
  globalStatsOpen = globalStatsShown(),
  sender,
}: DailyTripViewProps) {
  const [fallbackStorage] = useState(browserStorage);
  const [fallbackSender] = useState(() =>
    createResultSender({
      storage: storage ?? fallbackStorage,
      fetch,
      sources: [unsentDailyResults],
    }),
  );
  const [fallbackSessionStorage] = useState(browserSessionStorage);
  const [openedAt] = useState(() => now ?? new Date());
  if (daily === undefined) {
    return <p>Laddar dagens resa…</p>;
  }
  if (daily.kind === "no-trip") {
    return <p role="status">Ingen resa i dag. Titta in igen i morgon!</p>;
  }
  return (
    <DailyPlayScreen
      key={daily.trip.number}
      graph={daily.graph}
      trip={daily.trip}
      distances={{ ...pastDistances, [daily.trip.number]: daily.trip.n }}
      storage={storage ?? fallbackStorage}
      sessionStorage={sessionStorage ?? fallbackSessionStorage}
      now={openedAt}
      globalStats={globalStatsOpen ? { fetch, sender: sender ?? fallbackSender } : undefined}
    />
  );
}

const NO_DISTANCES: TripDistances = {};

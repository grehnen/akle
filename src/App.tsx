import { useCallback, useEffect, useMemo, useState } from "react";
import { type DailyTripSource, loadDailyTrip } from "./daily/loadDailyTrip";
import { loadTripDistances } from "./daily/tripDistances";
import { type History, readHistory } from "./progress/history";
import { deriveStats, type TripDistances } from "./progress/stats";
import { browserStorage, type KeyValueStorage } from "./progress/storage";
import { ITINERARY_PATH } from "./freePlay/itineraryLink";
import { loadPinnedVersion } from "./freePlay/currentVersion";
import { FREE_PLAY_PATH } from "./freePlay/tripLink";
import { flagFinishedTripSaves } from "./freePlay/tripSaves";
import { type LoadMapLibre, loadMapLibre, MapLibreLoaderContext } from "./map/mapLibreLoader";
import { AppLink } from "./ui/AppLink";
import { NavigationContext } from "./ui/navigation";
import { type ApiFetch, browserFetch } from "./globalStats/apiClient";
import { RESULT_SOURCES } from "./globalStats/resultSources";
import { globalStatsShown } from "./globalStats/launch";
import { createResultSender, type SweepLocks } from "./globalStats/resultSender";
import { DailyTripView } from "./ui/DailyTripView";
import { FreePlayView } from "./ui/FreePlayView";
import { ItineraryView } from "./ui/ItineraryView";
import { PRIVACY_PATH, PrivacyNotice } from "./ui/PrivacyNotice";
import { DEFAULT_PACING, type Pacing, PacingContext } from "./ui/pacing";
import { RulesDialog, RulesIcon } from "./ui/RulesDialog";
import { browserSaveFile, type SaveFile } from "./ui/saveFile";
import { StatsDialog, StatsIcon } from "./ui/StatsDialog";
import { useLoaded } from "./ui/useLoaded";

type AppProps = {
  source: DailyTripSource;
  now?: () => Date;
  /** Where progress and history are kept; localStorage by default. */
  storage?: KeyValueStorage;
  /** Where view choices that last one browser session are kept; sessionStorage by default. */
  sessionStorage?: KeyValueStorage;
  /** The page's path at load; the address bar's by default. */
  path?: string;
  /** The page's query at load, such as a trip link's `?r=…`; the address bar's by default. */
  search?: string;
  /** How long the board lingers and how often running displays tick; tests make these short. */
  pacing?: Pacing;
  /** Loads MapLibre for each map; tests stand in for it, to decide when a map is drawn. */
  loadMap?: LoadMapLibre;
  /** How the results API is reached; the browser's `fetch` by default. */
  apiFetch?: ApiFetch;
  /** The launch switch for global stats; on in development and PR previews only by default. */
  globalStatsOpen?: boolean;
  /** Lets one tab at a time sweep unsent results; `navigator.locks` by default. */
  sweepLocks?: SweepLocks;
  /** Hands the player a file, such as Dina data's export; a browser download by default. */
  saveFile?: SaveFile;
};

function lostTripNumbers(history: History): number[] {
  return Object.entries(history)
    .filter(([, entry]) => !entry.won)
    .map(([tripNumber]) => Number(tripNumber));
}

/** Whether a path is the given page, however the server or the dev server spells it. */
function isPagePath(path: string, page: string): boolean {
  return [page, `${page}/`, `${page}.html`].includes(path);
}

export function App({
  source,
  now = () => new Date(),
  storage,
  sessionStorage,
  path: initialPath = globalThis.location?.pathname ?? "/",
  search: initialSearch = globalThis.location?.search ?? "",
  pacing = DEFAULT_PACING,
  loadMap = loadMapLibre,
  apiFetch = browserFetch,
  globalStatsOpen = globalStatsShown(),
  sweepLocks,
  saveFile = browserSaveFile,
}: AppProps) {
  const [openedAt] = useState(now);
  const [progressStorage] = useState(() => storage ?? browserStorage());
  const { loaded, failed } = useLoaded(
    useCallback(async () => {
      // The losses already recorded need their trips' distances to be placed in the stats.
      const [daily, pastDistances] = await Promise.all([
        loadDailyTrip(source, openedAt),
        loadTripDistances(source, lostTripNumbers(readHistory(progressStorage))),
      ]);
      return { daily, pastDistances };
    }, [source, openedAt, progressStorage]),
  );
  const daily = loaded?.daily;
  // A free-play trip's time is read from `now` as it runs, not frozen at opening like the day.
  const [clock] = useState(() => () => now().getTime());
  const [sender] = useState(() =>
    createResultSender({
      storage: progressStorage,
      fetch: apiFetch,
      sources: RESULT_SOURCES,
      clock,
      locks: sweepLocks,
      // Trip saves kept before they were flagged finished are flagged first, so they're sent too.
      beforeSweep: () =>
        flagFinishedTripSaves(
          progressStorage,
          async (ordinal) => (await loadPinnedVersion(source, now(), ordinal))?.graph,
        ),
    }),
  );
  // A joined player's unsent results go out on load and on coming back online; no timer.
  useEffect(() => {
    if (!globalStatsOpen) return;
    void sender.sweep("load");
    const onOnline = () => void sender.sweep("online");
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [sender, globalStatsOpen]);
  const [statsOpen, setStatsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [path, setPath] = useState(initialPath);
  const [search, setSearch] = useState(initialSearch);
  // What the page opens on, kept with its history entry, such as the trip setup goes back from.
  const [pageState, setPageState] = useState<unknown>(() => globalThis.history?.state);
  // Each visit to free play, even from free play itself, starts it afresh on the setup screen.
  const [visit, setVisit] = useState(0);
  // Whether this visit came by a link within the app, rather than loading the page or Back.
  const [arrivedInApp, setArrivedInApp] = useState(false);
  const freePlay = isPagePath(path, FREE_PLAY_PATH);
  const itinerary = isPagePath(path, ITINERARY_PATH);
  const privacy = isPagePath(path, PRIVACY_PATH);
  // Without today's trip (still loading, or no trip today) there is no streak to keep alive.
  const today = daily?.kind === "trip" ? daily.trip.number : Number.POSITIVE_INFINITY;
  const distances: TripDistances = useMemo(
    () =>
      daily?.kind === "trip"
        ? { ...loaded?.pastDistances, [daily.trip.number]: daily.trip.n }
        : (loaded?.pastDistances ?? {}),
    [daily, loaded?.pastDistances],
  );

  useEffect(() => {
    const onPopState = () => {
      setPath(window.location.pathname);
      setSearch(window.location.search);
      setPageState(window.history.state);
      setVisit((count) => count + 1);
      setArrivedInApp(false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    document.title = freePlay
      ? "Åkle – Fri resa"
      : itinerary
        ? "Åkle – Resplan"
        : privacy
          ? "Åkle – Integritet"
          : "Åkle";
  }, [freePlay, itinerary, privacy]);

  const navigate = useCallback((to: string, state?: unknown) => {
    window.history.pushState(state ?? null, "", to);
    const { pathname, search: query } = window.location;
    setPath(pathname);
    setSearch(query);
    setPageState(window.history.state);
    setVisit((count) => count + 1);
    setArrivedInApp(true);
    // A link in a dialog, such as Så spelar du's, leaves the dialog behind with its page.
    setRulesOpen(false);
    setStatsOpen(false);
    // Like a page load, the new page opens at its top.
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }, []);
  const navigation = useMemo(() => ({ navigate, arrivedInApp }), [navigate, arrivedInApp]);

  // A trip picked on the setup screen gets its own entry, so Back returns to `/fri`; a trip
  // opened from its link keeps its entry, tidied to just the link.
  const showTripLink = useCallback((link: string, replace = false) => {
    const { pathname, search: current } = window.location;
    if (pathname + current === link) return;
    if (replace || new URLSearchParams(current).has("r")) {
      window.history.replaceState(null, "", link);
    } else {
      window.history.pushState(null, "", link);
    }
  }, []);

  return (
    <PacingContext value={pacing}>
      <MapLibreLoaderContext value={loadMap}>
        <NavigationContext value={navigation}>
          <main>
            <header className="site-header">
              {/* In the order they appear, left to right, so Tab follows what the eye sees. */}
              <button
                type="button"
                className="header-button rules-open"
                aria-label="Så spelar du"
                title="Så spelar du"
                onClick={() => setRulesOpen(true)}
              >
                <RulesIcon />
              </button>
              <button
                type="button"
                className="header-button stats-open"
                aria-label="Visa statistik"
                title="Visa statistik"
                onClick={() => setStatsOpen(true)}
              >
                <StatsIcon />
              </button>
              {freePlay || itinerary || privacy ? (
                <h1>
                  <AppLink href="/">Åkle</AppLink>
                </h1>
              ) : (
                <h1>Åkle</h1>
              )}
              <AppLink
                href={ITINERARY_PATH}
                className="header-button itinerary-open"
                aria-label="Resplan"
                title="Resplan"
                aria-current={itinerary ? "page" : undefined}
              >
                {/* A placeholder icon until itineraries get their own. */}
                <span aria-hidden="true">🗺</span>
              </AppLink>
              <AppLink
                href={FREE_PLAY_PATH}
                className="header-button free-play-open"
                aria-label="Fri resa"
                title="Fri resa"
                aria-current={freePlay ? "page" : undefined}
              >
                {/* A placeholder icon until free play gets its own. */}
                <span aria-hidden="true">🎲</span>
              </AppLink>
            </header>
            {rulesOpen && <RulesDialog onClose={() => setRulesOpen(false)} />}
            {statsOpen && (
              <StatsDialog
                stats={deriveStats(readHistory(progressStorage), today, distances)}
                onClose={() => setStatsOpen(false)}
              />
            )}
            {privacy ? (
              <PrivacyNotice
                device={{ storage: progressStorage, fetch: apiFetch, sender, saveFile }}
              />
            ) : freePlay ? (
              <FreePlayView
                key={visit}
                source={source}
                now={openedAt}
                linkPayload={new URLSearchParams(search).get("r") ?? undefined}
                pageState={pageState}
                onShowTripLink={showTripLink}
                storage={progressStorage}
                sessionStorage={sessionStorage}
                clock={clock}
                fetch={apiFetch}
                globalStatsOpen={globalStatsOpen}
                sender={sender}
              />
            ) : itinerary ? (
              <ItineraryView
                key={visit}
                source={source}
                now={openedAt}
                linkPayload={new URLSearchParams(search).get("r") ?? undefined}
                title={new URLSearchParams(search).get("namn") ?? undefined}
                onPlay={navigate}
                storage={progressStorage}
                sessionStorage={sessionStorage}
                clock={clock}
                fetch={apiFetch}
                globalStatsOpen={globalStatsOpen}
                sender={sender}
              />
            ) : failed ? (
              <p role="alert">Kunde inte ladda dagens resa. Försök igen senare.</p>
            ) : (
              <DailyTripView
                daily={daily}
                pastDistances={loaded?.pastDistances}
                storage={progressStorage}
                sessionStorage={sessionStorage}
                now={openedAt}
                fetch={apiFetch}
                globalStatsOpen={globalStatsOpen}
                sender={sender}
              />
            )}
            {!privacy && (
              <footer className="site-footer">
                <AppLink href={PRIVACY_PATH}>Integritet</AppLink>
              </footer>
            )}
          </main>
        </NavigationContext>
      </MapLibreLoaderContext>
    </PacingContext>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { accountsShown } from "./accounts/accountsShown";
import { createAccountSync, type SyncTrigger } from "./accounts/accountSync";
import { readSignedInAccount } from "./accounts/signedInAccount";
import { type DailyTripSource, loadDailyTrip } from "./daily/loadDailyTrip";
import { tripNumberOn } from "./daily/tripNumber";
import { loadTripDistances } from "./daily/tripDistances";
import { type History, readHistory } from "./progress/history";
import { deriveStats, type TripDistances } from "./progress/stats";
import { browserSessionStorage, browserStorage, type KeyValueStorage } from "./progress/storage";
import { ITINERARY_PATH } from "./freePlay/itineraryLink";
import { loadPinnedVersion } from "./freePlay/currentVersion";
import { FREE_PLAY_PATH } from "./freePlay/tripLink";
import { flagFinishedTripSaves } from "./freePlay/tripSaves";
import { type LoadMapLibre, loadMapLibre, MapLibreLoaderContext } from "./map/mapLibreLoader";
import { INVITE_PARAMETER } from "./accounts/pendingInvite";
import { AccountIcon } from "./ui/AccountIcon";
import { AppLink } from "./ui/AppLink";
import { NavigationContext } from "./ui/navigation";
import { type ApiFetch, browserFetch } from "./globalStats/apiClient";
import { RESULT_SOURCES } from "./globalStats/resultSources";
import { globalStatsShown } from "./globalStats/launch";
import { createResultSender, type SweepLocks, type SweepTrigger } from "./globalStats/resultSender";
import { DailyTripView } from "./ui/DailyTripView";
import { FreePlayView } from "./ui/FreePlayView";
import { ItineraryView } from "./ui/ItineraryView";
import { LazyAccountPage } from "./ui/konto/LazyAccountPage";
import { LazyPrivacyNotice } from "./ui/LazyPrivacyNotice";
import { DEFAULT_PACING, type Pacing, PacingContext } from "./ui/pacing";
import { RulesDialog, RulesIcon } from "./ui/RulesDialog";
import { ACCOUNT_PATH, FRIENDS_PATH, PRIVACY_PATH, PROFILE_PATH, SETTINGS_PATH } from "./ui/paths";
import { LazyProfilePage } from "./ui/profil/LazyProfilePage";
import { PrivacyLink, SiteFooterContext } from "./ui/siteFooter";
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
  /** Whether the game leads to accounts; as `accountsShown` says by default. */
  accountsOpen?: boolean;
  /** Lets one tab at a time sweep unsent results and sync the account; `navigator.locks` by default. */
  sweepLocks?: SweepLocks;
  /** Hands the player a file, such as Din data's export; a browser download by default. */
  saveFile?: SaveFile;
};

function lostTripNumbers(history: History): number[] {
  return Object.entries(history)
    .filter(([, entry]) => !entry.won)
    .map(([tripNumber]) => Number(tripNumber));
}

/** The app's pages: today's trip at `/`, and those at their own paths. */
type Page = "daily" | "free-play" | "itinerary" | "privacy" | "account" | "profile";

const PAGE_PATHS: [Page, string][] = [
  ["free-play", FREE_PLAY_PATH],
  ["itinerary", ITINERARY_PATH],
  ["privacy", PRIVACY_PATH],
  ["account", ACCOUNT_PATH],
  ["account", FRIENDS_PATH],
  ["account", SETTINGS_PATH],
  ["profile", PROFILE_PATH],
];

const PAGE_TITLES: Record<Page, string> = {
  daily: "Åkle",
  "free-play": "Åkle – Fri resa",
  itinerary: "Åkle – Resplan",
  privacy: "Åkle – Integritetspolicy",
  account: "Åkle – Konto",
  profile: "Åkle – Profil",
};

/** The account button's name, with what waits for an answer on the account page. */
function accountLinkLabel(friendRequests: number, asksAboutProfile: boolean): string {
  if (friendRequests === 0) return asksAboutProfile ? "Konto, en fråga om din profil" : "Konto";
  const requests = `${friendRequests} ${friendRequests === 1 ? "vänförfrågan" : "vänförfrågningar"}`;
  return `Konto, ${requests}${asksAboutProfile ? " och en fråga om din profil" : ""}`;
}

/** Whether a path is that page's, however the server or the dev server spells it. */
const isAt = (path: string, page: string) => [page, `${page}/`, `${page}.html`].includes(path);

/** The page at a path; today's trip otherwise. */
const pageAt = (path: string): Page =>
  PAGE_PATHS.find(([, page]) => isAt(path, page))?.[0] ?? "daily";

/** Whether going between two paths only changes the account page's tab, so the page stays. */
const staysOnAccount = (from: string, to: string) =>
  pageAt(from) === "account" && pageAt(to) === "account";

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
  accountsOpen,
  sweepLocks,
  saveFile = browserSaveFile,
}: AppProps) {
  const [openedAt] = useState(now);
  const [progressStorage] = useState(() => storage ?? browserStorage());
  const [accountSession] = useState(() => sessionStorage ?? browserSessionStorage());
  // Read on every render, as signing in and out here or in another tab renders the app again.
  const showAccounts = accountsOpen ?? accountsShown(progressStorage);
  const { loaded: daily, failed } = useLoaded(
    useCallback(() => loadDailyTrip(source, openedAt), [source, openedAt]),
  );
  const loadOpenedTrip = useCallback(
    () =>
      source.scheduleConfig().then(
        ({ epoch }) => tripNumberOn(openedAt, epoch),
        () => undefined,
      ),
    [source, openedAt],
  );
  // Counts what may have changed the history outside the page: syncs, and signing in or out.
  const [historyChanges, setHistoryChanges] = useState(0);
  // The losses already recorded need their trips' distances to be placed in the stats. Loaded on
  // its own so a failure never blocks play: those losses just stay unplaced.
  const { loaded: pastDistances } = useLoaded(
    useCallback(
      () => loadTripDistances(source, lostTripNumbers(readHistory(progressStorage))),
      // oxlint-disable-next-line react/memo-dependencies, react-hooks/exhaustive-deps -- historyChanges only loads again.
      [source, progressStorage, historyChanges],
    ),
  );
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
  const [accountSync] = useState(() =>
    createAccountSync({ storage: progressStorage, fetch: apiFetch, sender, locks: sweepLocks }),
  );
  useEffect(
    () => accountSync.subscribe(() => setHistoryChanges((count) => count + 1)),
    [accountSync],
  );
  const globalStats = useMemo(
    () => (globalStatsOpen ? { fetch: apiFetch, sender, accountSync } : undefined),
    [globalStatsOpen, apiFetch, sender, accountSync],
  );
  // A joined player's unsent results go out on load and on coming back online; no timer. On a
  // signed-in device the account's history is synced first: that is where a player ID left behind
  // is merged, and where an ended session shows before any result is sent.
  useEffect(() => {
    if (!globalStatsOpen) return;
    const goOut = async (trigger: SyncTrigger & SweepTrigger) => {
      if (readSignedInAccount(progressStorage)) {
        if ((await accountSync.sync(trigger)) === "signed-out") return;
      }
      await sender.sweep(trigger);
    };
    void goOut("load");
    const onOnline = () => void goOut("online");
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [sender, accountSync, globalStatsOpen, progressStorage]);
  const [statsOpen, setStatsOpen] = useState(false);
  // How many screens' own footers carry the privacy link, such as a trip board's next to
  // Rapportera fel; while any do, the page's footer line is left out.
  const [footerTakenOver, setFooterTakenOver] = useState(0);
  const takeOverFooter = useCallback(() => {
    setFooterTakenOver((count) => count + 1);
    return () => setFooterTakenOver((count) => count - 1);
  }, []);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [path, setPath] = useState(initialPath);
  /** The path shown, for what happens between renders. */
  const shownPath = useRef(initialPath);
  const [search, setSearch] = useState(initialSearch);
  // What the page opens on, kept with its history entry, such as the trip setup goes back from.
  const [pageState, setPageState] = useState<unknown>(() => globalThis.history?.state);
  // Each visit to free play, even from free play itself, starts it afresh on the setup screen.
  const [visit, setVisit] = useState(0);
  // Whether this visit came by a link within the app, rather than loading the page or Back.
  const [arrivedInApp, setArrivedInApp] = useState(false);
  const page = pageAt(path);
  const friendRequests = accountSync.signedOut() ? 0 : accountSync.friendRequests();
  const asksAboutProfile = !accountSync.signedOut() && accountSync.asksAboutProfile();
  const accountLabel = accountLinkLabel(friendRequests, asksAboutProfile);
  // Without today's trip (still loading, or no trip today) there is no streak to keep alive.
  const today = daily?.kind === "trip" ? daily.trip.number : Number.POSITIVE_INFINITY;
  const distances: TripDistances = useMemo(
    () =>
      daily?.kind === "trip"
        ? { ...pastDistances, [daily.trip.number]: daily.trip.n }
        : (pastDistances ?? {}),
    [daily, pastDistances],
  );

  useEffect(() => {
    const onPopState = () => {
      const { pathname, search: query } = window.location;
      const stays = staysOnAccount(shownPath.current, pathname) && query === "";
      shownPath.current = pathname;
      setPath(pathname);
      setSearch(query);
      setPageState(window.history.state);
      if (!stays) setVisit((count) => count + 1);
      setArrivedInApp(false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    document.title = PAGE_TITLES[page];
  }, [page]);

  const navigate = useCallback((to: string, state?: unknown) => {
    window.history.pushState(state ?? null, "", to);
    const { pathname, search: query } = window.location;
    const stays = staysOnAccount(shownPath.current, pathname);
    shownPath.current = pathname;
    setPath(pathname);
    setSearch(query);
    setPageState(window.history.state);
    if (!stays) setVisit((count) => count + 1);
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

  // The page has the token by now, and the link must work once only: not on a reload or Back.
  const forgetInviteLink = useCallback(() => {
    window.history.replaceState(window.history.state, "", ACCOUNT_PATH);
    setSearch("");
  }, []);

  function pageContent() {
    switch (page) {
      case "privacy":
        return (
          <LazyPrivacyNotice
            device={{
              storage: progressStorage,
              fetch: apiFetch,
              sender,
              saveFile,
            }}
          />
        );
      case "account":
        return (
          <LazyAccountPage
            key={visit}
            open={showAccounts}
            tab={isAt(path, SETTINGS_PATH) ? "settings" : "friends"}
            device={{ storage: progressStorage, fetch: apiFetch, sender, accountSync }}
            session={accountSession}
            clock={clock}
            loadOpenedTrip={loadOpenedTrip}
            saveFile={saveFile}
            inviteToken={new URLSearchParams(search).get(INVITE_PARAMETER) ?? undefined}
            onInviteTaken={forgetInviteLink}
          />
        );
      case "profile":
        return (
          <LazyProfilePage
            key={visit}
            open={showAccounts}
            username={new URLSearchParams(search).get("namn") ?? ""}
            device={{ storage: progressStorage, fetch: apiFetch, sender, accountSync }}
          />
        );
      case "free-play":
        return (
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
            globalStats={globalStats}
          />
        );
      case "itinerary":
        return (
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
            globalStats={globalStats}
          />
        );
      case "daily":
        return failed ? (
          <p role="alert">Kunde inte ladda dagens resa. Försök igen senare.</p>
        ) : (
          <DailyTripView
            daily={daily}
            distances={distances}
            storage={progressStorage}
            sessionStorage={sessionStorage}
            now={openedAt}
            globalStats={globalStats}
          />
        );
    }
  }

  return (
    <PacingContext value={pacing}>
      <MapLibreLoaderContext value={loadMap}>
        <NavigationContext value={navigation}>
          <SiteFooterContext value={takeOverFooter}>
            <main>
              <header
                className={showAccounts ? "site-header site-header--accounts" : "site-header"}
              >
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
                {page === "daily" ? (
                  <h1>Åkle</h1>
                ) : (
                  <h1>
                    <AppLink href="/">Åkle</AppLink>
                  </h1>
                )}
                <AppLink
                  href={ITINERARY_PATH}
                  className="header-button itinerary-open"
                  aria-label="Resplan"
                  title="Resplan"
                  aria-current={page === "itinerary" ? "page" : undefined}
                >
                  {/* A placeholder icon until itineraries get their own. */}
                  <span aria-hidden="true">🗺</span>
                </AppLink>
                <AppLink
                  href={FREE_PLAY_PATH}
                  className="header-button free-play-open"
                  aria-label="Fri resa"
                  title="Fri resa"
                  aria-current={page === "free-play" ? "page" : undefined}
                >
                  {/* A placeholder icon until free play gets its own. */}
                  <span aria-hidden="true">🎲</span>
                </AppLink>
                {showAccounts && (
                  <AppLink
                    href={ACCOUNT_PATH}
                    className="header-button account-open"
                    aria-label={accountLabel}
                    title={accountLabel}
                    aria-current={page === "account" ? "page" : undefined}
                  >
                    <AccountIcon dot={friendRequests > 0 || asksAboutProfile} />
                  </AppLink>
                )}
              </header>
              {rulesOpen && <RulesDialog onClose={() => setRulesOpen(false)} />}
              {statsOpen && (
                <StatsDialog
                  stats={deriveStats(readHistory(progressStorage), today, distances)}
                  onClose={() => setStatsOpen(false)}
                />
              )}
              {pageContent()}
              {page !== "privacy" && footerTakenOver === 0 && (
                <footer className="site-footer">
                  <PrivacyLink />
                </footer>
              )}
            </main>
          </SiteFooterContext>
        </NavigationContext>
      </MapLibreLoaderContext>
    </PacingContext>
  );
}

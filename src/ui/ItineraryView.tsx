import { useCallback, useEffect, useState } from "react";
import { MAX_GUESSES_PER_ITEM } from "../api/contract";
import type { DailyTripSource } from "../daily/loadDailyTrip";
import type { Clock } from "../engine/clock";
import { type BuilderDraft, restoreBuilderDraft, saveBuilderDraft } from "../freePlay/builderDraft";
import {
  loadCurrentVersion,
  loadPinnedVersion,
  type PinnedVersion,
} from "../freePlay/currentVersion";
import {
  itineraryLinkPath,
  type OpenedItineraryLink,
  openItineraryLink,
} from "../freePlay/itineraryLink";
import type { ItineraryPlay } from "../freePlay/itineraryPlay";
import {
  itinerarySendState,
  latestItineraryVersion,
  resumeItinerary,
  saveItinerary,
  type UnfinishedItinerary,
  unfinishedItinerary,
} from "../freePlay/itinerarySaves";
import type { ItinerarySummary } from "../freePlay/itinerarySummary";
import { type ApiFetch, browserFetch } from "../globalStats/apiClient";
import {
  itineraryGuesses,
  itineraryLinkPayload,
  itineraryResultKey,
} from "../globalStats/itineraryResults";
import { globalStatsShown } from "../globalStats/launch";
import { joinGlobalStats, readPlayerId } from "../globalStats/playerId";
import { createResultSender, type ResultSender } from "../globalStats/resultSender";
import { RESULT_SOURCES } from "../globalStats/resultSources";
import { sendStatus } from "../globalStats/sentMarker";
import { browserSessionStorage, browserStorage, type KeyValueStorage } from "../progress/storage";
import { FreePlayLinkError } from "./FreePlayLinkError";
import { ItineraryBuilder } from "./ItineraryBuilder";
import { ItineraryLeaderboardPanel } from "./ItineraryLeaderboardPanel";
import { ItineraryScreen } from "./ItineraryScreen";
import { ResumeLink } from "./ResumeLink";
import { useLoaded } from "./useLoaded";

type ItineraryViewProps = {
  source: DailyTripSource;
  now: Date;
  /** An itinerary link's payload, the page's `r`; without one the page is the builder. */
  linkPayload?: string;
  /** An itinerary link's title, the page's `namn`. */
  title?: string;
  /** Opens a built itinerary's link in place, `/resplan?namn=…&r=…`. */
  onPlay: (link: string) => void;
  /** Where itineraries' saves and the builder's draft are kept; localStorage by default. */
  storage?: KeyValueStorage;
  /** Where view choices that last one browser session are kept; sessionStorage by default. */
  sessionStorage?: KeyValueStorage;
  /** What a trip's time is read from; the system clock by default. */
  clock?: Clock;
  /** How the results API is reached; the browser's `fetch` by default. */
  fetch?: ApiFetch;
  /** The launch switch: whether the Topplista shows; on in development and PR previews only. */
  globalStatsOpen?: boolean;
  /** Sends results, shared with the app's sweeps; one of its own over `fetch` by default. */
  sender?: ResultSender;
};

type Loaded =
  | {
      kind: "builder";
      version: PinnedVersion;
      draft?: BuilderDraft;
      unfinished?: UnfinishedItinerary;
    }
  | (OpenedItineraryLink & { resumed?: ItineraryPlay });

/**
 * The itinerary page: with `r` the itinerary its link opens, on the version it pins, or the
 * free-play error screen when the link is invalid; without `r` the builder, on the current
 * version that every trip of the built itinerary is pinned to. Only the versions needed load.
 * Every itinerary begun keeps a save: its exact link resumes it, finished or not, and the
 * builder links back to the most recently played while it's unfinished. The builder's draft is
 * kept on every change and reopens with it, unless made on another version or unreadable.
 * A finished itinerary's summary gets a Topplista beside it while the launch switch is on; an
 * itinerary finished here is sent at once to a joined player's board.
 */
export function ItineraryView({
  source,
  now,
  linkPayload,
  title,
  onPlay,
  storage,
  sessionStorage,
  clock,
  fetch = browserFetch,
  globalStatsOpen = globalStatsShown(),
  sender: givenSender,
}: ItineraryViewProps) {
  const [savesStorage] = useState(() => storage ?? browserStorage());
  const [fallbackSender] = useState(() =>
    createResultSender({ storage: savesStorage, fetch, sources: RESULT_SOURCES }),
  );
  const sender = globalStatsOpen ? (givenSender ?? fallbackSender) : undefined;
  const [playerId, setPlayerId] = useState(() => readPlayerId(savesStorage));
  const [sending, setSending] = useState<Promise<unknown>>();
  // Read afresh whenever a send is answered or fails, here or in a sweep, for its sent marker.
  const [, setAnswers] = useState(0);
  useEffect(() => sender?.subscribe(() => setAnswers((count) => count + 1)), [sender]);
  const [fallbackSessionStorage] = useState(browserSessionStorage);
  const { loaded, failed } = useLoaded(
    useCallback(
      (): Promise<Loaded> =>
        linkPayload === undefined
          ? loadBuilder(source, now, savesStorage)
          : openItineraryLink(source, now, title, linkPayload).then((opened) =>
              opened.kind === "itinerary"
                ? { ...opened, resumed: resumeItinerary(savesStorage, opened) }
                : opened,
            ),
      [source, now, linkPayload, title, savesStorage],
    ),
  );

  const identity =
    loaded?.kind === "itinerary"
      ? {
          versionOrdinal: loaded.version.ordinal,
          ...(loaded.title !== undefined && { title: loaded.title }),
          trips: loaded.trips,
        }
      : undefined;
  const ownKey = identity && itineraryResultKey(identity);
  /** Sends the itinerary's result at once if it's finished and still unsent; true if it went out. */
  const sendAtOnce = () => {
    const unsent = sender?.unsent().filter((result) => result.key === ownKey) ?? [];
    if (!sender || !readPlayerId(savesStorage) || unsent.length === 0) return false;
    setSending(sender.sendNow(unsent));
    return true;
  };
  const savePlay = useCallback(
    (play: ItineraryPlay) => {
      if (loaded?.kind !== "itinerary") return;
      const { version, title: savedTitle, trips } = loaded;
      saveItinerary(savesStorage, {
        versionOrdinal: version.ordinal,
        title: savedTitle,
        trips,
        play,
      });
    },
    [loaded, savesStorage],
  );

  const leaderboard =
    sender &&
    identity &&
    ((summary: ItinerarySummary, play: ItineraryPlay) => {
      // Read again on each render, as sends are answered.
      const sendState = itinerarySendState(savesStorage, identity);
      return (
        <ItineraryLeaderboardPanel
          linkPayload={itineraryLinkPayload(identity.versionOrdinal, identity.trips)}
          device={deviceResult(summary)}
          status={sendState && sendStatus(sendState)}
          overCap={itineraryGuesses(play.games) > MAX_GUESSES_PER_ITEM}
          playerId={playerId}
          onJoin={() => {
            setPlayerId(joinGlobalStats(savesStorage));
            // The result on screen goes first; once it's answered, the sweep follows it.
            if (!sendAtOnce()) void sender.sweep("join");
          }}
          fetch={fetch}
          sending={sending}
          earlierResults={sender.unsent().filter((result) => result.key !== ownKey).length}
          onRetry={sendAtOnce}
        />
      );
    });

  const saveDraft = useCallback(
    (draft: BuilderDraft) => {
      if (loaded?.kind === "builder") saveBuilderDraft(savesStorage, loaded.version.ordinal, draft);
    },
    [loaded, savesStorage],
  );

  if (failed) return <p role="alert">Kunde inte ladda resplanen. Försök igen senare.</p>;
  if (loaded === undefined) return <p>Laddar resplan…</p>;
  if (loaded.kind === "invalid") return <FreePlayLinkError trip={loaded.trip} itinerary />;
  if (loaded.kind === "builder") {
    const { graph, ordinal } = loaded.version;
    const { draft, unfinished } = loaded;
    return (
      <ItineraryBuilder
        graph={graph}
        ordinal={ordinal}
        onPlay={onPlay}
        initialDraft={draft}
        onDraftChange={saveDraft}
        banner={unfinished && <ResumeBanner unfinished={unfinished} />}
      />
    );
  }
  return (
    <ItineraryScreen
      graph={loaded.version.graph}
      title={loaded.title}
      trips={loaded.trips}
      link={itineraryLinkPath(loaded.version.ordinal, loaded.title ?? "", loaded.trips)}
      sessionStorage={sessionStorage ?? fallbackSessionStorage}
      clock={clock}
      initialPlay={loaded.resumed}
      onPlayChange={savePlay}
      // A finish played just now goes out at once; one already finished when it opened goes
      // with the sweeps.
      onFinish={(play) => {
        savePlay(play);
        sendAtOnce();
      }}
      leaderboard={leaderboard || undefined}
    />
  );
}

/**
 * The builder on the current version, its draft, and the most recently played itinerary while
 * it's unfinished, resumed on the version it's pinned to, which is reused when current.
 */
async function loadBuilder(
  source: DailyTripSource,
  now: Date,
  storage: KeyValueStorage,
): Promise<Loaded> {
  const ordinal = latestItineraryVersion(storage);
  const pinned = ordinal === undefined ? undefined : await loadPinnedVersion(source, now, ordinal);
  const version = await loadCurrentVersion(source, now, pinned);
  return {
    kind: "builder",
    version,
    draft: restoreBuilderDraft(storage, version),
    unfinished: pinned && unfinishedItinerary(storage, pinned),
  };
}

/** The itinerary's Standing as its board ranks it, with no time when it has no tie-breaker trip. */
function deviceResult({ rows, standing }: ItinerarySummary) {
  const hasTieBreakerTrip = rows.some((row) => row.mode.kind === "tie-breaker");
  return {
    tripsWon: standing.tripsWon,
    score: standing.score,
    tieBreakerTime: hasTieBreakerTrip ? standing.tieBreakerTime : null,
  };
}

/** The builder's way back to the unfinished itinerary, opened in place like `Starta resplanen`. */
function ResumeBanner({
  unfinished: { title, tripNumber, tripCount, link },
}: {
  unfinished: UnfinishedItinerary;
}) {
  const named = title === undefined ? "" : `${title} · `;
  return (
    <ResumeLink
      className="itinerary-resume"
      href={link}
      what="Oavslutad resplan"
      progress={`${named}resa ${tripNumber} av ${tripCount}`}
    />
  );
}

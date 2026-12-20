import { useEffect, useMemo, useRef, useState } from "react";
import type { DailyTrip } from "../daily/dailyTrip";
import { type Game, reviewGame } from "../engine/game";
import type { ApiFetch } from "../globalStats/apiClient";
import { dailyResultKey } from "../globalStats/dailyResults";
import { joinGlobalStats, readPlayerId } from "../globalStats/playerId";
import type { ResultSender } from "../globalStats/resultSender";
import type { GraphVersion } from "../graph/graphVersion";
import { readHistory, recordFinishedGame, withFinishedGame } from "../progress/history";
import { gameOutcome } from "../progress/outcome";
import { loadSavedGame, saveGame } from "../progress/savedGame";
import { shareText } from "../progress/shareText";
import { deriveStats, type TripDistances } from "../progress/stats";
import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";
import { reportIssueUrl } from "./reportIssue";
import { GlobalStatsPanel } from "./GlobalStatsPanel";
import { Countdown } from "./ResultView";
import { ShareButton } from "./ShareButton";
import { TripBoard } from "./TripBoard";

type DailyPlayScreenProps = {
  graph: GraphVersion;
  trip: DailyTrip;
  /** The distances of the trips in the history, today's included, to place losses in the stats. */
  distances: TripDistances;
  storage: KeyValueStorage;
  sessionStorage: KeyValueStorage;
  now: Date;
  /**
   * Shows global stats, reached through this `fetch`, with results sent by `sender`; absent while
   * the launch switch is off.
   */
  globalStats?: { fetch: ApiFetch; sender: ResultSender };
};

/**
 * Today's trip on the board, with what only a daily trip has: the saved game, the history and
 * stats, the `Dagens resa #n` label, the daily share text and Rapportera fel, and, given
 * `globalStats`, the Global statistik tab and sending a joined player's live finish at once.
 */
export function DailyPlayScreen({
  graph,
  trip,
  distances,
  storage,
  sessionStorage,
  now,
  globalStats,
}: DailyPlayScreenProps) {
  const [game, setGame] = useState<Game<DailyTrip>>(() => loadSavedGame(storage, graph, trip));
  const [finishedOnOpen] = useState(() => reviewGame(graph, game).status !== "playing");
  const [resultClosed] = useState(
    () => readJson(sessionStorage, CLOSED_RESULT_KEY) === trip.number,
  );
  const review = useMemo(() => reviewGame(graph, game), [graph, game]);
  const sender = globalStats?.sender;
  // Read afresh whenever a send is answered or fails, here or in a sweep, for its sent marker.
  const [storedHistory, setStoredHistory] = useState(() => readHistory(storage));
  useEffect(
    () => sender?.subscribe(() => setStoredHistory(readHistory(storage))),
    [sender, storage],
  );
  const history = useMemo(
    () => withFinishedGame(storedHistory, graph, game),
    [storedHistory, graph, game],
  );
  const todayEntry = history[trip.number];
  const outcome = gameOutcome(review);
  const share =
    todayEntry !== undefined && outcome !== undefined
      ? shareText({ tripNumber: trip.number, outcome, emojiLine: todayEntry.emojiLine })
      : undefined;

  useEffect(() => {
    saveGame(storage, game);
    recordFinishedGame(storage, graph, game);
  }, [storage, graph, game]);

  const [playerId, setPlayerId] = useState(() => readPlayerId(storage));
  const [sending, setSending] = useState<Promise<unknown>>();
  const ownResultSent = useRef(false);
  const finished = review.status !== "playing";
  const fetch = globalStats?.fetch;
  /** Sends a trip's result at once if it's still unsent; true if there was one to send. */
  const sendAtOnce = (tripNumber: number) => {
    const key = dailyResultKey(tripNumber);
    const unsent = sender?.unsent().filter((result) => result.key === key) ?? [];
    if (!sender || !readPlayerId(storage) || unsent.length === 0) return false;
    setSending(sender.sendNow(unsent));
    return true;
  };
  /** Sends the result on screen once; true if it went out. */
  const sendOwnResult = () => {
    if (!finished || ownResultSent.current) return false;
    ownResultSent.current = sendAtOnce(trip.number);
    return ownResultSent.current;
  };
  // A finish played just now goes out at once; one already finished when the page opened goes
  // with the sweeps.
  useEffect(() => {
    if (finished && !finishedOnOpen) sendOwnResult();
  });

  return (
    <TripBoard
      graph={graph}
      game={game}
      onGameChange={setGame}
      sessionStorage={sessionStorage}
      label={<p className="trip-number">Dagens resa #{trip.number}</p>}
      resultActions={
        share !== undefined && (
          <>
            <p className="result-countdown">
              Nästa resa om <Countdown from={now} />
            </p>
            <ShareButton text={share} />
          </>
        )
      }
      stripActions={share !== undefined && <ShareButton text={share} />}
      stats={deriveStats(history, trip.number, distances)}
      extraResultTab={
        fetch && {
          id: "global",
          name: "Global statistik",
          content: (
            <GlobalStatsPanel
              tripNumber={trip.number}
              history={history}
              distances={distances}
              playerId={playerId}
              onJoin={() => {
                setPlayerId(joinGlobalStats(storage));
                // The result on screen goes first; once it's answered, the sweep follows it.
                if (!sendOwnResult()) void sender?.sweep("join");
              }}
              fetch={fetch}
              sending={sending}
              earlierResults={
                sender?.unsent().filter((result) => result.key !== dailyResultKey(trip.number))
                  .length
              }
              onRetry={sendAtOnce}
            />
          ),
        }
      }
      resultClosed={resultClosed}
      onResultClosedChange={(closed) => {
        if (closed) writeJson(sessionStorage, CLOSED_RESULT_KEY, trip.number);
        else removeKey(sessionStorage, CLOSED_RESULT_KEY);
      }}
      footerLinks={
        <a href={reportIssueUrl({ tripNumber: trip.number, graphVersion: graph.id })}>
          Rapportera fel
        </a>
      }
    />
  );
}

/** The trip number whose result the player collapsed this session. */
const CLOSED_RESULT_KEY = "akle:result-closed";

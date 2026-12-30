import { useEffect, useMemo, useRef, useState } from "react";
import { readSignedInAccount } from "../accounts/signedInAccount";
import type { DailyTrip } from "../daily/dailyTrip";
import { type Game, reviewGame } from "../engine/game";
import { dailyResultKey } from "../globalStats/dailyResults";
import type { GlobalStats } from "../globalStats/globalStats";
import type { GraphVersion } from "../graph/graphVersion";
import {
  emojiLine,
  loadDailyGame,
  readHistory,
  recordFinishedGame,
  withFinishedGame,
} from "../progress/history";
import { gameOutcome } from "../progress/outcome";
import { readGameSlot, saveGame } from "../progress/savedGame";
import { shareText } from "../progress/shareText";
import { deriveStats, type TripDistances } from "../progress/stats";
import { type KeyValueStorage, readJson, removeKey, writeJson } from "../progress/storage";
import { reportIssueUrl } from "./reportIssue";
import { GlobalStatsPanel } from "./GlobalStatsPanel";
import { Countdown } from "./ResultView";
import { ShareButton } from "./ShareButton";
import { TripBoard } from "./TripBoard";
import { useGlobalStatsSession } from "./useGlobalStatsSession";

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
  globalStats?: GlobalStats;
  /**
   * The board shows another game than it should: signing in or out, here or in another tab, has
   * put another in the device's daily slot, or the unfinished one here was finished on another
   * of the account's devices. Mount the screen anew, before a guess saves this one in the other's place.
   */
  onGameReplaced?: () => void;
};

/**
 * Today's trip on the board, with what only a daily trip has: the saved game, the history and
 * stats, the `Dagens resa #n` label, the daily share text and Rapportera fel, and, given
 * `globalStats`, the Global statistik tab, first in the result and opened on a finish, and sending a joined player's live finish at once.
 */
export function DailyPlayScreen({
  graph,
  trip,
  distances,
  storage,
  sessionStorage,
  now,
  globalStats,
  onGameReplaced,
}: DailyPlayScreenProps) {
  const [game, setGame] = useState<Game<DailyTrip>>(() => loadDailyGame(storage, graph, trip));
  const [finishedOnOpen] = useState(() => reviewGame(graph, game).status !== "playing");
  const [resultClosed] = useState(
    () => readJson(sessionStorage, CLOSED_RESULT_KEY) === trip.number,
  );
  const review = useMemo(() => reviewGame(graph, game), [graph, game]);
  const finished = review.status !== "playing";
  const ownResultSent = useRef(false);
  const [accountId, setAccountId] = useState(() => readSignedInAccount(storage)?.id);
  const [storedHistory, setStoredHistory] = useState(() => readHistory(storage));
  const { session, sendAtOnce } = useGlobalStatsSession({
    storage,
    globalStats,
    ownKey: dailyResultKey(trip.number),
    sendOwnOnJoin: () => sendOwnResult(),
    onAnswer: () => {
      setStoredHistory(readHistory(storage));
      const accountNow = readSignedInAccount(storage)?.id;
      const stored = loadDailyGame(storage, graph, trip);
      if (accountNow === accountId) {
        const finishedElsewhere = !finished && reviewGame(graph, stored).status !== "playing";
        // A page left open since an earlier day must not save its trip over the new day's.
        const laterTripBegun = (readGameSlot(storage)?.tripNumber ?? 0) > trip.number;
        if (accountNow !== undefined && finishedElsewhere && !laterTripBegun) onGameReplaced?.();
        return;
      }
      setAccountId(accountNow);
      const { guesses, hints } = stored;
      const onBoard = JSON.stringify([game.guesses, game.hints]);
      if (JSON.stringify([guesses, hints]) !== onBoard) onGameReplaced?.();
    },
  });
  const history = useMemo(
    () => withFinishedGame(storedHistory, graph, game),
    [storedHistory, graph, game],
  );
  const outcome = gameOutcome(review);
  const counted = history[trip.number];
  const isFirstGame =
    counted === undefined ||
    (counted.emojiLine === emojiLine(review.cards) && counted.hintsUsed === review.hintsUsed);
  // The game on screen, not today's entry: that may be an earlier one from another device.
  const share =
    outcome && shareText({ tripNumber: trip.number, outcome, emojiLine: emojiLine(review.cards) });

  useEffect(() => {
    saveGame(storage, game);
    recordFinishedGame(storage, graph, game, {
      withGuesses: readSignedInAccount(storage) !== undefined,
    });
  }, [storage, graph, game]);

  /** Sends the result on screen once; true if it went out. */
  function sendOwnResult() {
    if (!finished || ownResultSent.current) return false;
    ownResultSent.current = sendAtOnce();
    return ownResultSent.current;
  }
  // A finish played just now goes out at once; one already finished when the page opened goes
  // with the sweeps.
  useEffect(() => {
    if (finished && !finishedOnOpen) sendOwnResult();
  });
  // It is synced to the account at once too, for a player who has one.
  const accountSync = globalStats?.accountSync;
  useEffect(() => {
    if (finished && !finishedOnOpen) void accountSync?.sync("finish");
  }, [finished, finishedOnOpen, accountSync]);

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
        session && {
          id: "global",
          name: "Global statistik",
          leading: true,
          content: (
            <GlobalStatsPanel
              tripNumber={trip.number}
              history={history}
              distances={distances}
              earlierGameCounts={finished && !isFirstGame}
              session={session}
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

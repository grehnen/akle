import { useCallback, useState } from "react";
import type { ItineraryLeaderboardRow } from "../api/contract";
import { type ApiFetch, loadItineraryLeaderboard } from "../globalStats/apiClient";
import type { SendStatus } from "../globalStats/sentMarker";
import { LeaderboardTab, type OwnBoardResult, useLeaderboard } from "./Leaderboard";
import { scoreText, timeText, tripsWonText } from "./messages";

/** The finished itinerary on the device, as its board ranks it, to tell if a different one counts. */
export type DeviceItineraryResult = Pick<
  ItineraryLeaderboardRow,
  "tripsWon" | "score" | "tieBreakerTime"
>;

type ItineraryLeaderboardPanelProps = {
  /** The itinerary link's payload without its title, which its board is kept by. */
  linkPayload: string;
  device: DeviceItineraryResult;
  /** Where the itinerary's own result stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  /** Whether the itinerary holds more guesses than the server ranks, so it can never count. */
  overCap: boolean;
  /** The player ID, once joined. */
  playerId: string | undefined;
  onJoin: () => void;
  fetch: ApiFetch;
  /** The player's own result on its way to the server; the board loads once it's answered. */
  sending: Promise<unknown> | undefined;
  /** Unsent finished results besides this one, which joining sends too. */
  earlierResults?: number;
  /** _Försök igen_: sends the itinerary's own result at once if it's still unsent. */
  onRetry: () => void;
};

/** An itinerary's Topplista tab: its link's board by Standing, loaded each time the tab opens. */
export function ItineraryLeaderboardPanel({
  linkPayload,
  device,
  status,
  overCap,
  playerId,
  onJoin,
  fetch,
  sending,
  earlierResults,
  onRetry,
}: ItineraryLeaderboardPanelProps) {
  const [attempt, setAttempt] = useState(0);
  const load = useCallback(
    (all: boolean) => loadItineraryLeaderboard(fetch, playerId, linkPayload, { all }),
    [fetch, playerId, linkPayload],
  );
  // The board loads again once the itinerary's own result is answered, here or by a sweep.
  const { state, showAll } = useLeaderboard(load, {
    playerId,
    sending,
    reload: `${status}:${attempt}`,
  });
  const own = state.kind === "board" ? state.board.own : null;
  return (
    <section className="itinerary-leaderboard" aria-label="Topplista">
      <LeaderboardTab
        state={state}
        ownResult={ownBoardResult(status, overCap)}
        firstResultCounted={own !== null && !sameResult(own, device)}
        earlierResults={earlierResults}
        onJoin={onJoin}
        onRetry={() => {
          onRetry();
          setAttempt((count) => count + 1);
        }}
        onShowAll={showAll}
        renderCells={(row) => <ItineraryRowCells row={row} />}
      />
    </section>
  );
}

function ownBoardResult(
  status: SendStatus | undefined,
  overCap: boolean,
): OwnBoardResult | undefined {
  if (status === "counted") return undefined;
  return overCap ? "too-many-guesses" : status;
}

const sameResult = (counted: DeviceItineraryResult, device: DeviceItineraryResult) =>
  counted.tripsWon === device.tripsWon &&
  counted.score === device.score &&
  counted.tieBreakerTime === device.tieBreakerTime;

/** An itinerary row's cells after its name: trips won of all, the tie-breaker time if any, score. */
export function ItineraryRowCells({ row }: { row: ItineraryLeaderboardRow }) {
  return (
    <>
      <span className="leaderboard-outcome">{tripsWonText(row.tripsWon, row.trips)}</span>
      {row.tieBreakerTime !== null && (
        <span className="leaderboard-time">{timeText(row.tieBreakerTime)}</span>
      )}
      <span className="leaderboard-score">{scoreText(row.score)}</span>
    </>
  );
}

import { useCallback, useState } from "react";
import type { TripLeaderboardRow } from "../api/contract";
import { type ApiFetch, loadTripLeaderboard } from "../globalStats/apiClient";
import type { SendStatus } from "../globalStats/sentMarker";
import { LeaderboardTab, useLeaderboard } from "./Leaderboard";
import { scoreText, timeText } from "./messages";

/** The finished trip on the device, as its board ranks it, to tell if a different one counts. */
export type DeviceTripResult = Pick<TripLeaderboardRow, "won" | "score" | "time">;

type TripLeaderboardPanelProps = {
  /** The trip link's payload, which its board is kept by. */
  linkPayload: string;
  /** Whether the trip's mode keeps time, so its rows show one. */
  keepsTime: boolean;
  device: DeviceTripResult;
  /** Where the trip's own result stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  /** The player ID, once joined. */
  playerId: string | undefined;
  onJoin: () => void;
  fetch: ApiFetch;
  /** The player's own result on its way to the server; the board loads once it's answered. */
  sending: Promise<unknown> | undefined;
  /** Unsent finished results besides this one, which joining sends too. */
  earlierResults?: number;
  /** _Försök igen_: sends the trip's own result at once if it's still unsent. */
  onRetry: () => void;
};

/** A free-play trip's Topplista tab: its link's board, loaded each time the tab opens. */
export function TripLeaderboardPanel({
  linkPayload,
  keepsTime,
  device,
  status,
  playerId,
  onJoin,
  fetch,
  sending,
  earlierResults,
  onRetry,
}: TripLeaderboardPanelProps) {
  const [attempt, setAttempt] = useState(0);
  const load = useCallback(
    (all: boolean) => loadTripLeaderboard(fetch, playerId, linkPayload, { all }),
    [fetch, playerId, linkPayload],
  );
  // The board loads again once the trip's own result is answered, here or by a sweep.
  const { state, showAll } = useLeaderboard(load, {
    playerId,
    sending,
    reload: `${status}:${attempt}`,
  });
  const own = state.kind === "board" ? state.board.own : null;
  return (
    <section className="trip-leaderboard" aria-label="Topplista">
      <LeaderboardTab
        state={state}
        ownResult={status === "counted" ? undefined : status}
        firstResultCounted={own !== null && !sameResult(own, device)}
        earlierResults={earlierResults}
        onJoin={onJoin}
        onRetry={() => {
          onRetry();
          setAttempt((count) => count + 1);
        }}
        onShowAll={showAll}
        renderCells={(row) => <TripRowCells row={row} keepsTime={keepsTime} />}
      />
    </section>
  );
}

const sameResult = (counted: DeviceTripResult, device: DeviceTripResult) =>
  counted.won === device.won && counted.score === device.score && counted.time === device.time;

/** A trip row's cells after its name: Perfekt / +extra / N ifrån, a hint marker, time, score. */
export function TripRowCells({ row, keepsTime }: { row: TripLeaderboardRow; keepsTime: boolean }) {
  return (
    <>
      <span className="leaderboard-outcome">
        {tripRowOutcome(row)}
        {row.hintsUsed > 0 && (
          <>
            {" "}
            <span aria-hidden="true" title="Med ledtrådar">
              💡
            </span>
            <span className="visually-hidden">med ledtrådar</span>
          </>
        )}
      </span>
      {keepsTime && (
        <span className="leaderboard-time">{row.time === null ? "–" : timeText(row.time)}</span>
      )}
      <span className="leaderboard-score">{scoreText(row.score)}</span>
    </>
  );
}

/** `Perfekt`, `+2`, `1 ifrån`. */
export function tripRowOutcome({ won, perfect, extra, away }: TripLeaderboardRow): string {
  if (perfect) return "Perfekt";
  return won ? `+${extra ?? 0}` : `${away ?? 0} ifrån`;
}

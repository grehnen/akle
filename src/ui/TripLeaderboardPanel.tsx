import type { TripLeaderboardRow } from "../api/contract";
import { loadTripLeaderboard } from "../globalStats/apiClient";
import type { SendStatus } from "../globalStats/sentMarker";
import { LeaderboardPanel } from "./Leaderboard";
import { scoreText, timeText } from "./messages";
import type { GlobalStatsSession } from "./useGlobalStatsSession";

/** The finished trip on the device, as its board ranks it, to tell if a different one counts. */
export type DeviceTripResult = Pick<TripLeaderboardRow, "won" | "score" | "time">;

/** A free-play trip's Topplista: its link's board. */
export function TripLeaderboardPanel({
  linkPayload,
  keepsTime,
  device,
  status,
  session,
}: {
  /** The trip link's payload, which its board is kept by. */
  linkPayload: string;
  /** Whether the trip's mode keeps time, so its rows show one. */
  keepsTime: boolean;
  device: DeviceTripResult;
  /** Where the trip's own result stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  session: GlobalStatsSession;
}) {
  return (
    <LeaderboardPanel
      className="trip-leaderboard"
      loadBoard={loadTripLeaderboard}
      boardKey={linkPayload}
      session={session}
      status={status}
      isDeviceResult={(own) => sameResult(own, device)}
      renderCells={(row) => <TripRowCells row={row} keepsTime={keepsTime} />}
    />
  );
}

const sameResult = (counted: DeviceTripResult, device: DeviceTripResult) =>
  counted.won === device.won && counted.score === device.score && counted.time === device.time;

/** A trip row's cells after its name: Perfekt / +extra / N ifrån, a hint marker, time, score. */
export function TripRowCells({ row, keepsTime }: { row: TripLeaderboardRow; keepsTime: boolean }) {
  return (
    <>
      <RowOutcome row={row} />
      {keepsTime && (
        <span className="leaderboard-time">{row.time === null ? "–" : timeText(row.time)}</span>
      )}
      <span className="leaderboard-score">{scoreText(row.score)}</span>
    </>
  );
}

type OutcomeFields = Pick<TripLeaderboardRow, "won" | "perfect" | "extra" | "away">;

/** A trip row's outcome, with a hint marker if it used any. */
export function RowOutcome({ row }: { row: OutcomeFields & { hintsUsed: number } }) {
  return (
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
  );
}

/** `Perfekt`, `+2`, `1 ifrån`. */
export function tripRowOutcome({ won, perfect, extra, away }: OutcomeFields): string {
  if (perfect) return "Perfekt";
  return won ? `+${extra ?? 0}` : `${away ?? 0} ifrån`;
}

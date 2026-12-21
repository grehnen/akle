import type { ItineraryLeaderboardRow } from "../api/contract";
import { loadItineraryLeaderboard } from "../globalStats/apiClient";
import type { SendStatus } from "../globalStats/sentMarker";
import { LeaderboardPanel } from "./Leaderboard";
import { scoreText, timeText, tripsWonText } from "./messages";
import type { GlobalStatsSession } from "./useGlobalStatsSession";

/** The finished itinerary on the device, as its board ranks it, to tell if a different one counts. */
export type DeviceItineraryResult = Pick<
  ItineraryLeaderboardRow,
  "tripsWon" | "score" | "tieBreakerTime"
>;

/** An itinerary's Topplista tab: its link's board by Standing. */
export function ItineraryLeaderboardPanel({
  linkPayload,
  device,
  status,
  overCap,
  session,
}: {
  /** The itinerary link's payload without its title, which its board is kept by. */
  linkPayload: string;
  device: DeviceItineraryResult;
  /** Where the itinerary's own result stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  /** Whether the itinerary holds more guesses than the server ranks, so it can never count. */
  overCap: boolean;
  session: GlobalStatsSession;
}) {
  return (
    <LeaderboardPanel
      className="itinerary-leaderboard"
      loadBoard={loadItineraryLeaderboard}
      linkPayload={linkPayload}
      session={session}
      status={status}
      overCap={overCap}
      isDeviceResult={(own) => sameResult(own, device)}
      renderCells={(row) => <ItineraryRowCells row={row} />}
    />
  );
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

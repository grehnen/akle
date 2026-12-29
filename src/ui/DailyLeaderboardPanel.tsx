import type { DailyLeaderboardRow } from "../api/contract";
import { loadDailyLeaderboard } from "../globalStats/apiClient";
import { dailyResultKey } from "../globalStats/dailyResults";
import type { SendStatus } from "../globalStats/sentMarker";
import { LeaderboardPanel } from "./Leaderboard";
import { RowOutcome } from "./TripLeaderboardPanel";
import type { GlobalStatsSession } from "./useGlobalStatsSession";

/** A daily trip's Topplista. */
export function DailyLeaderboardPanel({
  tripNumber,
  status,
  earlierGameCounts,
  session,
}: {
  tripNumber: number;
  /** Where the player's own result stands with the server; none if they didn't play the trip. */
  status: SendStatus | undefined;
  /** Whether the game on screen isn't the one that counts. */
  earlierGameCounts: boolean;
  session: GlobalStatsSession;
}) {
  return (
    <LeaderboardPanel
      className="daily-leaderboard"
      loadBoard={loadDailyLeaderboard}
      boardKey={String(tripNumber)}
      resultKey={dailyResultKey(tripNumber)}
      session={session}
      status={status}
      isDeviceResult={() => !earlierGameCounts}
      // Leaving takes the result off the board but not out of the counts, and rejoining never resends it.
      unrankedNote="Ditt resultat räknas bara i fördelningen"
      renderCells={(row: DailyLeaderboardRow) => <RowOutcome row={row} />}
    />
  );
}

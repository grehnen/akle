import type { ItineraryPool } from "../api/contract";
import { loadItineraryPool } from "../globalStats/apiClient";
import type { SendStatus } from "../globalStats/sentMarker";
import { percent } from "../progress/stats";
import { type DeviceItineraryResult, ItineraryLeaderboardPanel } from "./ItineraryLeaderboardPanel";
import { LinkDistributionPanel } from "./LinkDistributionPanel";
import { PoolChart } from "./PoolChart";
import { tripsWonColumns } from "./poolColumns";
import type { Figure } from "./StatsPanel";
import { StatsViews } from "./StatsViews";
import type { GlobalStatsSession } from "./useGlobalStatsSession";

/** A finished itinerary's Global statistik tab: its link's Topplista, or its Fördelning. */
export function ItineraryStatsPanel({
  linkPayload,
  device,
  status,
  session,
}: {
  /** The itinerary link's payload without its title, which its pool is kept by. */
  linkPayload: string;
  device: DeviceItineraryResult;
  /** Where the itinerary's own result stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  session: GlobalStatsSession;
}) {
  return (
    <section className="link-stats" aria-label="Global statistik">
      <StatsViews joined={session.playerId !== undefined} defaultView="leaderboard">
        {(view) =>
          view === "leaderboard" ? (
            <ItineraryLeaderboardPanel
              linkPayload={linkPayload}
              device={device}
              status={status}
              session={session}
            />
          ) : (
            <LinkDistributionPanel
              loadPool={loadItineraryPool}
              linkPayload={linkPayload}
              session={session}
              status={status}
              deviceResult={device.tripsWon}
              figures={itineraryFigures}
              renderChart={(pool: ItineraryPool, own) => (
                <PoolChart
                  {...tripsWonColumns(pool)}
                  players={pool.players}
                  current={own === undefined ? undefined : String(own)}
                  label="Alla spelares fördelning"
                  marker="Du"
                />
              )}
            />
          )
        }
      </StatsViews>
    </section>
  );
}

const itineraryFigures = ({ players, trips, rows }: ItineraryPool): Figure[] => [
  ["Spelare", players.toLocaleString("sv-SE")],
  ["Vann alla %", percent(rows.find((row) => row.tripsWon === trips)?.results ?? 0, players)],
];

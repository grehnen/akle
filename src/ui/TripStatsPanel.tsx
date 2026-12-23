import type { TripPool } from "../api/contract";
import { possibleTripRows, tripOutcome } from "../api/dailyOutcome";
import type { Game, GameReview } from "../engine/game";
import { tripScore } from "../engine/score";
import { tripTime } from "../engine/tripTime";
import { loadTripPool } from "../globalStats/apiClient";
import type { SendStatus } from "../globalStats/sentMarker";
import { percent } from "../progress/stats";
import { LinkDistributionPanel } from "./LinkDistributionPanel";
import { PoolChart } from "./PoolChart";
import { outcomeColumns } from "./poolColumns";
import type { Figure } from "./StatsPanel";
import { StatsViews } from "./StatsViews";
import { TripLeaderboardPanel } from "./TripLeaderboardPanel";
import type { GlobalStatsSession } from "./useGlobalStatsSession";

/** A finished free-play trip's Global statistik tab: its link's Topplista, or its Fördelning. */
export function TripStatsPanel({
  linkPayload,
  game,
  review,
  status,
  session,
}: {
  /** The trip link's payload, which its pool is kept by. */
  linkPayload: string;
  /** The finished trip on the device. */
  game: Game;
  review: GameReview;
  /** Where the trip's own result stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  session: GlobalStatsSession;
}) {
  const won = review.status === "won";
  const { perfect, extra, away } = review;
  const trip = { distance: review.n, unlimited: game.rules.guessLimit === "none" };
  return (
    <section className="link-stats" aria-label="Global statistik">
      <StatsViews joined={session.playerId !== undefined} defaultView="leaderboard">
        {(view) =>
          view === "leaderboard" ? (
            <TripLeaderboardPanel
              linkPayload={linkPayload}
              keepsTime={game.rules.keepsTime}
              device={{ won, score: tripScore(review) ?? 0, time: tripTime(game) ?? null }}
              status={status}
              session={session}
            />
          ) : (
            <LinkDistributionPanel
              loadPool={loadTripPool}
              linkPayload={linkPayload}
              session={session}
              status={status}
              deviceResult={tripOutcome({ won, perfect, extra, away })}
              figures={tripFigures}
              renderChart={(pool: TripPool, own) => (
                <PoolChart
                  {...outcomeColumns(possibleTripRows(pool, trip))}
                  players={pool.players}
                  current={own}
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

const tripFigures = (pool: TripPool): Figure[] => [
  ["Spelare", pool.players.toLocaleString("sv-SE")],
  ["Vinst %", percent(pool.wins, pool.players)],
];

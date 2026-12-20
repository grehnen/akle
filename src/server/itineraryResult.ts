import type { ItineraryLeaderboardRow } from "../api/contract";
import { latestPlayedTripNumber } from "../daily/tripNumber";
import { ITINERARY_TRIPS } from "../freePlay/itineraryLink";
import { itineraryStanding, type StandingPart } from "../freePlay/itinerarySummary";
import { decodeLinkPayload, encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import type { D1Database, D1PreparedStatement } from "./d1";
import type { GameData } from "./gameData";
import type { BoardTable } from "./leaderboard";
import type { Player } from "./player";
import type { SubmittedGame } from "./replay";
import { SCORING_VERSION } from "./scoringVersion";
import { replayLinkedTrip } from "./tripResult";

/** An itinerary link, decoded: its pool key and what it pins. */
export type ItineraryLink = {
  poolKey: string;
  versionOrdinal: number;
  trips: readonly LinkedTrip[];
};

/**
 * An itinerary link's payload, decoded and encoded again as its pool key, so links that spell the
 * same trips differently share a pool. The title isn't part of it. Undefined for a payload that
 * isn't an itinerary's trips.
 */
export function readItineraryLink(payload: string): ItineraryLink | undefined {
  const decoded = decodeLinkPayload(payload);
  if (!decoded.ok) return undefined;
  const { versionOrdinal, trips } = decoded.payload;
  if (trips.length < ITINERARY_TRIPS.min || trips.length > ITINERARY_TRIPS.max) return undefined;
  return { poolKey: encodeLinkPayload({ versionOrdinal, trips }), versionOrdinal, trips };
}

/** The derived values an itinerary result is stored as; the games themselves are thrown away. */
export type ItineraryResult = Omit<ItineraryLeaderboardRow, "rank" | "name" | "you"> & {
  poolKey: string;
};

/**
 * Replays a finished itinerary, every trip on the graph version its link pins under the trip's
 * own mode, and works out its Standing. Undefined when it can't count: a link that isn't an
 * itinerary, a version not yet out anywhere, a game for each trip missing, or any one trip that
 * can't count (a tie-breaker win too fast among them), which rejects the whole itinerary.
 */
export async function replayItinerary(
  data: GameData,
  receivedAt: number,
  payload: string,
  games: readonly SubmittedGame[],
): Promise<ItineraryResult | undefined> {
  const link = readItineraryLink(payload);
  if (!link || games.length !== link.trips.length) return undefined;
  const latest = latestPlayedTripNumber(new Date(receivedAt), await data.epoch());
  const graph = await data.pinnedVersion(link.versionOrdinal, latest);
  if (!graph) return undefined;
  const parts: StandingPart[] = [];
  for (const [index, trip] of link.trips.entries()) {
    const replayed = replayLinkedTrip(graph, trip, games[index]!, { inItinerary: true });
    if (!replayed) return undefined;
    parts.push({ mode: trip.mode, ...replayed });
  }
  const standing = itineraryStanding(parts);
  const hasTieBreakerTrip = link.trips.some((trip) => trip.mode.kind === "tie-breaker");
  return {
    poolKey: link.poolKey,
    tripsWon: standing.tripsWon,
    trips: link.trips.length,
    score: standing.score,
    tieBreakerTime: hasTieBreakerTrip ? standing.tieBreakerTime : null,
  };
}

/**
 * The insert for an itinerary result under the current scoring version. It hits the unique key
 * when the player already has one for the link and then does nothing; it returns a row only when
 * it stored one.
 */
export function insertItineraryResult(
  db: D1Database,
  player: Player,
  result: ItineraryResult,
  receivedAt: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO itinerary_results (pool_key, scoring_version, player_hash, trips_won, trips,
         score, tie_breaker_time, received_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT DO NOTHING RETURNING pool_key`,
    )
    .bind(
      result.poolKey,
      SCORING_VERSION,
      player.idHash,
      result.tripsWon,
      result.trips,
      result.score,
      result.tieBreakerTime,
      receivedAt,
    );
}

/** An itinerary link's board, by Standing: more trips won, lower score, shorter tie-breaker time. */
export const ITINERARY_BOARD: BoardTable<Omit<ItineraryLeaderboardRow, "rank" | "name" | "you">> = {
  table: "itinerary_results",
  ranking: [
    { column: "trips_won", direction: "DESC" },
    { column: "score", direction: "ASC" },
    { column: "tie_breaker_time", direction: "ASC" },
  ],
  columns: ["trips_won", "trips", "score", "tie_breaker_time"],
  toRow: (record) => ({
    tripsWon: record.trips_won as number,
    trips: record.trips as number,
    score: record.score as number,
    tieBreakerTime: record.tie_breaker_time as number | null,
  }),
};

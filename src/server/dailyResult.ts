import { latestPlayedTripNumber } from "../daily/tripNumber";
import { DAILY_RULES } from "../engine/game";
import type { D1PreparedStatement, D1Database } from "./d1";
import type { GameData } from "./gameData";
import type { Player } from "./player";
import { type SubmittedGame, replayGame } from "./replay";
import { SCORING_VERSION } from "./scoringVersion";

/** The derived values a daily result is stored as; the game itself is thrown away. */
export interface DailyResult {
  trip: number;
  won: boolean;
  /** Guesses over the distance, for a win. */
  extra?: number;
  /** Kommuner still missing from the cheapest route, for a loss. */
  away?: number;
  perfect: boolean;
  hintsUsed: number;
}

/**
 * Replays a live daily game against its trip's graph version. Undefined when it can't count: a
 * trip not yet opened anywhere (today's number in the earliest time zone is the latest), one the
 * schedule doesn't have, or a game that couldn't have been played.
 */
export async function replayDailyGame(
  data: GameData,
  receivedAt: number,
  tripNumber: number,
  game: SubmittedGame,
): Promise<DailyResult | undefined> {
  if (tripNumber < 1) return undefined;
  if (tripNumber > latestPlayedTripNumber(new Date(receivedAt), await data.epoch())) {
    return undefined;
  }
  const daily = await data.dailyTrip(tripNumber);
  if (!daily) return undefined;
  const review = replayGame(daily.graph, daily.trip, DAILY_RULES, game);
  if (!review) return undefined;
  const won = review.status === "won";
  return {
    trip: tripNumber,
    won,
    ...(won ? { extra: review.extra } : { away: review.away }),
    perfect: review.perfect,
    hintsUsed: review.hintsUsed,
  };
}

/**
 * The insert for a daily result under the current scoring version. It hits the unique key when
 * the player already has one for the trip and then does nothing, so the histogram's trigger never
 * counts a duplicate; it returns a row only when it stored one.
 */
export function insertDailyResult(
  db: D1Database,
  player: Player,
  result: DailyResult,
  receivedAt: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO daily_results (trip_number, scoring_version, player_hash, won, extra, away,
         perfect, hints_used, backfilled, received_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9)
       ON CONFLICT DO NOTHING RETURNING trip_number`,
    )
    .bind(
      result.trip,
      SCORING_VERSION,
      player.idHash,
      result.won ? 1 : 0,
      result.extra ?? null,
      result.away ?? null,
      result.perfect ? 1 : 0,
      result.hintsUsed,
      receivedAt,
    );
}

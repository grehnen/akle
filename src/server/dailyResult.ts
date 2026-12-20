import { latestPlayedTripNumber } from "../daily/tripNumber";
import { DAILY_RULES } from "../engine/game";
import { guessLimit } from "../engine/guessLimit";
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
  /** Sent in backfill as an emoji line, not replayed: it counts in the pool but is never ranked. */
  backfilled?: true;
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
  const daily = await openedDailyTrip(data, receivedAt, tripNumber);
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
 * Derives a backfilled daily result from its emoji line and the trip's distance: won when its
 * ✅ + 🟩 reach the distance, extra = guesses − distance, away = distance − (✅ + 🟩), Perfekt
 * a win with extra 0 and no hints. Undefined when the trip can't count (as for a live game) or
 * the line is implausible: not ✅🟩🟧🟥 only, longer than the trip's guess limit, or more ✅ + 🟩
 * than the distance.
 */
export async function deriveBackfilledDaily(
  data: GameData,
  receivedAt: number,
  tripNumber: number,
  emojiLine: string,
  hintsUsed: number,
): Promise<DailyResult | undefined> {
  if (!Number.isInteger(hintsUsed) || hintsUsed < 0 || hintsUsed > 3) return undefined;
  const daily = await openedDailyTrip(data, receivedAt, tripNumber);
  if (!daily) return undefined;
  const distance = daily.trip.n;
  const feedback = Array.from(emojiLine);
  if (feedback.length === 0 || feedback.length > guessLimit(distance)) return undefined;
  if (!feedback.every((emoji) => FEEDBACK.has(emoji))) return undefined;
  const onRoute = feedback.filter((emoji) => emoji === "✅" || emoji === "🟩").length;
  if (onRoute > distance) return undefined;
  const won = onRoute === distance;
  const extra = feedback.length - distance;
  return {
    trip: tripNumber,
    won,
    ...(won ? { extra } : { away: distance - onRoute }),
    perfect: won && extra === 0 && hintsUsed === 0,
    hintsUsed,
    backfilled: true,
  };
}

const FEEDBACK = new Set(["✅", "🟩", "🟧", "🟥"]);

/**
 * A daily trip that has opened somewhere (today's number in the earliest time zone is the
 * latest) and that the schedule has.
 */
async function openedDailyTrip(data: GameData, receivedAt: number, tripNumber: number) {
  if (tripNumber < 1) return undefined;
  if (tripNumber > latestPlayedTripNumber(new Date(receivedAt), await data.epoch())) {
    return undefined;
  }
  return data.dailyTrip(tripNumber);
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
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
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
      result.backfilled ? 1 : 0,
      receivedAt,
    );
}

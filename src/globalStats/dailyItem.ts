import type { DailyTripItem } from "../api/contract";
import { RESULTS_FORMAT } from "../api/contract";
import type { DailyTrip } from "../daily/dailyTrip";
import type { Game } from "../engine/game";

/** A finished daily game as sent live: its guesses and hints, never its outcome. */
export function liveDailyItem(game: Game<DailyTrip>): DailyTripItem {
  return {
    format: RESULTS_FORMAT,
    kind: "daily",
    trip: game.trip.number,
    guesses: [...game.guesses],
    hints: game.hints?.taken ?? 0,
  };
}

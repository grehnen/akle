import { reviewGame } from "../engine/game";
import { tripScore } from "../engine/score";
import { tripTime } from "../engine/tripTime";
import { type GraphVersion, kommunName } from "../graph/graphVersion";
import { gameOutcome, type Outcome } from "../progress/outcome";
import { type ItineraryPlay, itineraryStage } from "./itineraryPlay";
import type { LinkedTrip, ModeSetting } from "./linkPayload";

/** One finished trip of an itinerary, as its summary row shows it. */
export type ItinerarySummaryRow = {
  mode: ModeSetting;
  /** The start's and destination's names. */
  start: string;
  destination: string;
  outcome: Outcome;
  hintsUsed: number;
  /** Thinking times that ran out; only a timed trip has any. */
  timeouts: number;
  score: number;
  /** A won tie-breaker trip's time in tenths of a second; nothing else has one. */
  time?: number;
};

/**
 * What ranks a finished itinerary (the glossary's Standing): how many trips were won, the summed
 * score, and the summed time over its tie-breaker trips.
 */
export type ItineraryStanding = {
  tripsWon: number;
  score: number;
  /** The tie-breaker trips' summed time in tenths of a second; a lost one counts as 5 minutes. */
  tieBreakerTime: number;
};

/** What a lost tie-breaker trip counts as in a Standing's summed time. */
export const LOST_TIE_BREAKER_TIME_MS = 5 * 60 * 1000;
/** {@link LOST_TIE_BREAKER_TIME_MS} in tenths of a second, as a trip's time is kept. */
export const LOST_TIE_BREAKER_TIME = LOST_TIE_BREAKER_TIME_MS / 100;

export type ItinerarySummary = {
  rows: readonly ItinerarySummaryRow[];
  standing: ItineraryStanding;
};

/**
 * A finished itinerary's summary, from its trips and its play alone (so a stored play shows it
 * again); undefined until the last trip is over.
 */
export function itinerarySummary(
  graph: GraphVersion,
  trips: readonly LinkedTrip[],
  play: ItineraryPlay,
): ItinerarySummary | undefined {
  if (itineraryStage(graph, trips, play).kind !== "finished") return undefined;
  const rows = trips.map((trip, index): ItinerarySummaryRow => {
    const game = play.games[index];
    const review = reviewGame(graph, game);
    const outcome = gameOutcome(review);
    const score = tripScore(review);
    if (outcome === undefined || score === undefined) throw new Error(`trip ${index} is not over`);
    const time = tripTime(game);
    return {
      mode: trip.mode,
      start: kommunName(graph, trip.start),
      destination: kommunName(graph, trip.destination),
      outcome,
      hintsUsed: review.hintsUsed,
      timeouts: review.timeouts,
      score,
      ...(time !== undefined && { time }),
    };
  });
  return {
    rows,
    standing: itineraryStanding(rows.map((row) => ({ ...row, won: row.outcome.kind !== "lost" }))),
  };
}

/** What a trip adds to its itinerary's Standing. */
export type StandingPart = { mode: ModeSetting; won: boolean; score: number; time?: number };

/** The Standing of an itinerary whose trips, all over, ended as `trips` say. */
export function itineraryStanding(trips: readonly StandingPart[]): ItineraryStanding {
  return {
    tripsWon: trips.filter((trip) => trip.won).length,
    score: sum(trips.map((trip) => trip.score)),
    tieBreakerTime: sum(
      trips
        .filter((trip) => trip.mode.kind === "tie-breaker")
        .map((trip) => trip.time ?? LOST_TIE_BREAKER_TIME),
    ),
  };
}

/**
 * A Standing's summed tie-breaker time as boards and the summary show it: none for an itinerary
 * without a tie-breaker trip, whose 0 would say nothing.
 */
export function shownTieBreakerTime(
  trips: readonly { mode: ModeSetting }[],
  standing: ItineraryStanding,
): number | null {
  return trips.some((trip) => trip.mode.kind === "tie-breaker") ? standing.tieBreakerTime : null;
}

function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}

/**
 * Orders two itinerary standings of the same itinerary, the better first (negative when `a` ranks
 * above `b`): more trips won, then the lower summed score, then the lower summed tie-breaker time.
 */
export function compareStandings(a: ItineraryStanding, b: ItineraryStanding): number {
  return b.tripsWon - a.tripsWon || a.score - b.score || a.tieBreakerTime - b.tieBreakerTime;
}

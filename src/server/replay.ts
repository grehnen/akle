import { type GameReview, reviewGame, type Rules, type Trip } from "../engine/game";
import { HINT_COUNT } from "../engine/hints";
import type { GraphVersion, KommunCode } from "../graph/graphVersion";
import { routeCost } from "../graph/routes";

/** A finished game as a submission item carries it: what was played, never its outcome. */
export interface SubmittedGame {
  guesses: readonly KommunCode[];
  /** How many hints were taken; counted, never checked. */
  hints: number;
  givenUp: boolean;
  startedAt?: number;
  wonAt?: number;
  guessedAt?: readonly number[];
  endedAt?: number;
}

/**
 * Replays a submitted game under `rules` and returns its review, or undefined when the game
 * couldn't have been played that way: an unknown, repeated or endpoint guess, a guess after the
 * game was over, a game still being played, a give-up the rules don't allow, a hint count out of
 * range, or timestamps that go backwards.
 */
export function replayGame(
  graph: GraphVersion,
  trip: Trip,
  rules: Rules,
  submitted: SubmittedGame,
): GameReview | undefined {
  const { guesses, hints, givenUp } = submitted;
  if (!Number.isInteger(hints) || hints < 0 || hints > HINT_COUNT) return undefined;
  if (givenUp && !rules.giveUp) return undefined;
  if (!guessesArePlayable(graph, trip, guesses)) return undefined;
  if (!timestampsInOrder(submitted)) return undefined;

  const review = reviewGame(graph, {
    trip,
    rules,
    guesses,
    ...(givenUp && { givenUp: true }),
    ...(submitted.startedAt !== undefined && { startedAt: submitted.startedAt }),
    ...(submitted.wonAt !== undefined && { wonAt: submitted.wonAt }),
    ...(submitted.guessedAt !== undefined && { guessedAt: submitted.guessedAt }),
    ...(submitted.endedAt !== undefined && { endedAt: submitted.endedAt }),
  });
  if (review.status === "playing") return undefined;
  if (review.limit !== undefined && review.cards.length > review.limit) return undefined;
  // A give-up ends an unwon trip still being played, so never one already at its limit.
  if (givenUp && (review.status === "won" || review.cards.length === review.limit)) {
    return undefined;
  }
  if (review.status === "won" && wonBeforeLastGuess(graph, trip, guesses)) return undefined;

  // Hints are counted, not replayed: the hint kommun isn't sent.
  return { ...review, hintsUsed: hints, perfect: review.perfect && hints === 0 };
}

function guessesArePlayable(graph: GraphVersion, trip: Trip, guesses: readonly KommunCode[]) {
  const seen = new Set<KommunCode>([trip.start, trip.destination]);
  for (const guess of guesses) {
    if (!graph.kommuner.has(guess) || seen.has(guess)) return false;
    seen.add(guess);
  }
  return true;
}

/** Guesses only ever lower the distance, so a win before the last guess shows without it. */
function wonBeforeLastGuess(graph: GraphVersion, trip: Trip, guesses: readonly KommunCode[]) {
  if (guesses.length === 0) return false;
  const known = new Set([trip.start, trip.destination, ...guesses.slice(0, -1)]);
  return routeCost(graph, trip.start, trip.destination, known) === 0;
}

/**
 * Each guess comes after the start and after the guess before it; a win comes after the start;
 * the end comes no earlier than anything else. Claimed times are otherwise trusted.
 */
function timestampsInOrder({ guesses, startedAt, wonAt, guessedAt, endedAt }: SubmittedGame) {
  if (guessedAt !== undefined && guessedAt.length !== guesses.length) return false;
  const run = [...(startedAt === undefined ? [] : [startedAt]), ...(guessedAt ?? [])];
  if (run.some((stamp, index) => index > 0 && stamp <= run[index - 1]!)) return false;
  if (wonAt !== undefined && startedAt !== undefined && wonAt <= startedAt) return false;
  const latest = Math.max(...run, ...(wonAt === undefined ? [] : [wonAt]));
  return endedAt === undefined || endedAt >= latest;
}

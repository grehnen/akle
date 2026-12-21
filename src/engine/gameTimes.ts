/**
 * The times a game keeps, as timestamps in milliseconds, each only where its mode keeps it: the
 * start (at Starta, or every itinerary trip's), the winning guess, each counted guess, the end.
 */
export type GameTimestamps = {
  startedAt?: number;
  wonAt?: number;
  guessedAt?: number[];
  endedAt?: number;
};

/** Just the times a game carries, leaving out those it lacks. */
export function timestampsOf({
  startedAt,
  wonAt,
  guessedAt,
  endedAt,
}: {
  startedAt?: number;
  wonAt?: number;
  guessedAt?: readonly number[];
  endedAt?: number;
}): GameTimestamps {
  return {
    ...(startedAt !== undefined && { startedAt }),
    ...(wonAt !== undefined && { wonAt }),
    ...(guessedAt !== undefined && { guessedAt: [...guessedAt] }),
    ...(endedAt !== undefined && { endedAt }),
  };
}

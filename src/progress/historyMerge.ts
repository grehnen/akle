import { onRouteGuesses } from "../engine/emojiLine";

/** What two finished games of the same daily trip are compared by. */
export interface ComparedEntry {
  won: boolean;
  /** Guesses beyond the shortest route on a win; null on a loss. */
  extra: number | null;
  perfect: boolean;
  hintsUsed: number;
  emojiLine: string;
}

/**
 * Whether `entry` is strictly better than `other`, for the same daily trip: a win, then Perfekt,
 * then fewer extra guesses, then more guesses on a cheapest route, then fewer hints. Two that are
 * equal in all of it are neither better. The server's SQL for the synced history ranks the same
 * way; `historyMergeCases.ts` holds both to it.
 */
export function betterHistoryEntry(entry: ComparedEntry, other: ComparedEntry): boolean {
  const ranked = ranking(entry);
  const otherRanked = ranking(other);
  const decisive = ranked.findIndex((value, index) => value !== otherRanked[index]);
  return decisive !== -1 && ranked[decisive]! > otherRanked[decisive]!;
}

/** What the comparison looks at, most important first; higher is better. */
const ranking = ({ won, perfect, extra, emojiLine, hintsUsed }: ComparedEntry): number[] => [
  won ? 1 : 0,
  perfect ? 1 : 0,
  -(extra ?? 0),
  onRouteGuesses(Array.from(emojiLine)),
  -hintsUsed,
];

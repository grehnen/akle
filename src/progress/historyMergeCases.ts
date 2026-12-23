import type { ComparedEntry } from "./historyMerge";

/** The distance of the trip every case below is a game of. */
export const CASES_DISTANCE = 4;

const win = (emojiLine: string, hintsUsed = 0): ComparedEntry => {
  const extra = Array.from(emojiLine).length - CASES_DISTANCE;
  return {
    won: true,
    extra,
    perfect: emojiLine === "✅✅✅✅" && hintsUsed === 0,
    hintsUsed,
    emojiLine,
  };
};
const loss = (emojiLine: string, hintsUsed = 0): ComparedEntry => ({
  won: false,
  extra: null,
  perfect: false,
  hintsUsed,
  emojiLine,
});

/**
 * For tests: what counts as a better game of a daily trip, for `betterHistoryEntry` and the
 * server's SQL alike. `better` must win over `worse`, and never the other way around.
 */
export const BETTER_HISTORY_CASES: { why: string; better: ComparedEntry; worse: ComparedEntry }[] =
  [
    {
      why: "a win over a loss, however many hints and guesses it took",
      better: win("🟥🟧🟥🟥✅✅✅✅", 3),
      worse: loss("✅✅✅🟥🟥🟥🟥🟥"),
    },
    { why: "Perfekt over +0 with a hint", better: win("✅✅✅✅"), worse: win("✅✅✅✅", 1) },
    {
      why: "Perfekt over +0 with a guess out of order",
      better: win("✅✅✅✅"),
      worse: win("✅🟩✅✅"),
    },
    {
      why: "fewer extra guesses, even with more hints",
      better: win("✅✅✅✅🟥", 3),
      worse: win("✅✅✅✅🟥🟥"),
    },
    {
      why: "fewer hints between equal wins",
      better: win("✅✅✅✅🟥", 1),
      worse: win("✅✅✅✅🟥", 2),
    },
    {
      why: "a closer loss, even with more hints",
      better: loss("✅🟩✅🟥🟥🟥🟥🟥", 3),
      worse: loss("✅✅🟥🟥🟥🟥🟥🟥"),
    },
    {
      why: "fewer hints between equally close losses",
      better: loss("✅🟥🟥🟥🟥🟥🟥🟥"),
      worse: loss("🟥✅🟥🟥🟥🟥🟥🟥", 1),
    },
  ];

/** Different games that count as equally good, so neither replaces the other. */
export const EQUAL_HISTORY_CASES: { why: string; one: ComparedEntry; other: ComparedEntry }[] = [
  { why: "the same game", one: win("✅✅✅✅"), other: win("✅✅✅✅") },
  {
    why: "wins that differ only in the order of their guesses",
    one: win("✅🟥✅✅✅"),
    other: win("🟧✅🟩✅✅"),
  },
  {
    why: "losses equally far away",
    one: loss("✅✅🟥🟥🟥🟥🟥🟥"),
    other: loss("🟧🟥🟥🟥🟥🟥🟩✅"),
  },
];

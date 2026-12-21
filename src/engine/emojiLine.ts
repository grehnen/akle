import type { Feedback } from "./game";

const FEEDBACK: ReadonlySet<string> = new Set<Feedback>(["✅", "🟩", "🟧", "🟥"]);

/** Whether every mark of an emoji line is a guess's feedback (✅🟩🟧🟥). */
export const onlyFeedback = (marks: readonly string[]): boolean =>
  marks.every((mark) => FEEDBACK.has(mark));

/** The guesses of an emoji line that were on a cheapest route: its ✅ and 🟩. */
export const onRouteGuesses = (marks: readonly string[]): number =>
  marks.filter((mark) => mark === "✅" || mark === "🟩").length;

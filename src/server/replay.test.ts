import { describe, expect, test } from "bun:test";
import { DAILY_RULES } from "../engine/game";
import { freePlayRules } from "../freePlay/modeRules";
import { parseGraphVersionFiles } from "../graph/graphVersionFiles";
import { type SubmittedGame, replayGame } from "./replay";
import { testSource } from "./testApi";

const graph = parseGraphVersionFiles(await testSource().graphVersionFiles("test"));
const trip = { start: "A", destination: "F" };
const timed = freePlayRules({ kind: "timed", thinkingTime: 10 });
const tieBreaker = freePlayRules({ kind: "tie-breaker" });
const standard = freePlayRules({ kind: "standard" });

const game = (submitted: Partial<SubmittedGame>): SubmittedGame => ({
  guesses: ["B", "C", "D", "E"],
  hints: 0,
  givenUp: false,
  ...submitted,
});

describe("replayGame", () => {
  test("derives a free-play win's timeouts from its claimed times", () => {
    const review = replayGame(
      graph,
      trip,
      timed,
      game({ startedAt: 0, guessedAt: [1000, 2000, 25000, 26000], endedAt: 26000 }),
    );

    expect(review).toMatchObject({ status: "won", perfect: true, timeouts: 2 });
  });

  test.each([
    ["a guess before the one before it", { startedAt: 0, guessedAt: [1000, 3000, 2000, 4000] }],
    ["two guesses at the same moment", { startedAt: 0, guessedAt: [1000, 2000, 2000, 4000] }],
    ["a guess before the start", { startedAt: 5000, guessedAt: [1000, 6000, 7000, 8000] }],
    ["an end before the last guess", { startedAt: 0, guessedAt: [1, 2, 3, 4], endedAt: 3 }],
    ["an end before the start", { startedAt: 5000, endedAt: 4000 }],
    ["guess times that don't match the guesses", { startedAt: 0, guessedAt: [1000, 2000] }],
  ])("refuses timestamps with %s", (_, stamps) => {
    expect(replayGame(graph, trip, timed, game(stamps))).toBeUndefined();
  });

  test("refuses a win timed before the start", () => {
    expect(
      replayGame(graph, trip, tieBreaker, game({ startedAt: 5000, wonAt: 4000 })),
    ).toBeUndefined();
  });

  test("takes a give-up where the rules allow one, as a loss", () => {
    const review = replayGame(graph, trip, standard, game({ guesses: ["B"], givenUp: true }));

    expect(review).toMatchObject({ status: "lost", givenUp: true, away: 3 });
  });

  test.each([
    ["in a daily trip", DAILY_RULES, ["B"]],
    ["after the win", standard, ["B", "C", "D", "E"]],
  ] as const)("refuses a give-up %s", (_, rules, guesses) => {
    expect(replayGame(graph, trip, rules, game({ guesses, givenUp: true }))).toBeUndefined();
  });

  test("counts hints without replaying them, and a hint rules out Perfect", () => {
    expect(replayGame(graph, trip, DAILY_RULES, game({ hints: 2 }))).toMatchObject({
      status: "won",
      hintsUsed: 2,
      perfect: false,
    });
  });
});

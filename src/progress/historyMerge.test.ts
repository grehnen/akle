import { describe, expect, test } from "bun:test";
import { betterHistoryEntry } from "./historyMerge";
import { BETTER_HISTORY_CASES, EQUAL_HISTORY_CASES } from "./historyMergeCases";

describe("betterHistoryEntry", () => {
  test.each(BETTER_HISTORY_CASES)("prefers $why", ({ better, worse }) => {
    expect(betterHistoryEntry(better, worse)).toBe(true);
    expect(betterHistoryEntry(worse, better)).toBe(false);
  });

  test.each(EQUAL_HISTORY_CASES)("prefers neither of $why", ({ one, other }) => {
    expect(betterHistoryEntry(one, other)).toBe(false);
    expect(betterHistoryEntry(other, one)).toBe(false);
  });
});

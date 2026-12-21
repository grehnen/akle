import { describe, expect, test } from "bun:test";
import { countTicks, tickLabel } from "./PoolChart";

describe("the pool chart's count axis", () => {
  test("steps by 1, 2 or 5 times a power of ten, at most three steps up", () => {
    expect(countTicks(0)).toEqual([0, 1]);
    expect(countTicks(1)).toEqual([0, 1]);
    expect(countTicks(3)).toEqual([0, 1, 2, 3]);
    expect(countTicks(4)).toEqual([0, 2, 4]);
    expect(countTicks(7)).toEqual([0, 5, 10]);
    expect(countTicks(16)).toEqual([0, 10, 20]);
    expect(countTicks(2400)).toEqual([0, 1000, 2000, 3000]);
  });

  test("reads counts in Swedish, in full below 10 000", () => {
    expect(tickLabel(2000)).toBe("2\u00a0000");
    expect(tickLabel(20_000)).toBe("20\u00a0tn");
  });
});

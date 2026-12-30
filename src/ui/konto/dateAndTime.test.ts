import { expect, test } from "bun:test";
import { dayAsOf } from "./dateAndTime";

const at = (day: number, hour: number) => new Date(2027, 0, day, hour).getTime();

test("a day is said as seen from today", () => {
  const now = at(1, 9);
  expect(dayAsOf(at(1, 0), now)).toBe("i dag");
  expect(dayAsOf(at(0, 23), now)).toBe("i går");
  expect(dayAsOf(at(-1, 23), now)).toBe("30 december 2026");
});

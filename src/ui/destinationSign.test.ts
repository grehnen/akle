import { expect, test } from "bun:test";
import { destinationSignWidth } from "./destinationSign";

// As measured in Chromium: the sign's width over its font size.
test.each([
  ["Skinnskatteberg", 16.55],
  ["Upplands Väsby", 15.92],
  ["Malung-Sälen", 13.76],
  ["Örnsköldsvik", 13.73],
  ["Nynäshamn", 11.39],
])("%s's sign is as wide as the browser draws it", (name, width) => {
  expect(Math.abs(destinationSignWidth(name) - width)).toBeLessThanOrEqual(0.02);
});

test("a letter without a known width counts as the widest", () => {
  expect(destinationSignWidth("Ž")).toBe(destinationSignWidth("M"));
});

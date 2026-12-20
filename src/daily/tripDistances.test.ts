import { describe, expect, test } from "bun:test";
import type { DailyTripSource } from "./loadDailyTrip";
import { loadTripDistances } from "./tripDistances";

/** A source with chunks 1 and 2, where trip t's distance is t % 7 + 1, recording what it fetched. */
function fakeSource() {
  const fetched: number[] = [];
  const chunk = (from: number, to: number) => {
    let csv = "trip,start,destination,n\n";
    for (let number = from; number <= to; number++) csv += `${number},01,03,${(number % 7) + 1}\n`;
    return csv;
  };
  const chunks: Record<number, string> = { 1: chunk(1, 1000), 2: chunk(1001, 1500) };
  const source: Pick<DailyTripSource, "scheduleChunk"> = {
    scheduleChunk: async (number) => {
      fetched.push(number);
      return chunks[number];
    },
  };
  return { source, fetched };
}

describe("loading trip distances", () => {
  test("reads each trip's distance from its schedule chunk, fetching each chunk once", async () => {
    const { source, fetched } = fakeSource();
    expect(await loadTripDistances(source, [3, 20, 1001, 999])).toEqual({
      3: 4,
      20: 7,
      999: 6,
      1001: 1,
    });
    expect(fetched.sort()).toEqual([1, 2]);
  });

  test("fetches nothing for no trips", async () => {
    const { source, fetched } = fakeSource();
    expect(await loadTripDistances(source, [])).toEqual({});
    expect(fetched).toEqual([]);
  });

  test("leaves out a trip whose chunk doesn't exist", async () => {
    const { source } = fakeSource();
    expect(await loadTripDistances(source, [5, 3001])).toEqual({ 5: 6 });
  });
});

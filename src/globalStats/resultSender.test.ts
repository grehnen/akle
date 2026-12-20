import { describe, expect, test } from "bun:test";
import { MAX_GUESSES_PER_ITEM, type ResultItem } from "../api/contract";
import { memoryStorage } from "../progress/storage";
import type { ApiFetch } from "./apiClient";
import { createResultSender, type UnsentResult } from "./resultSender";

const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";

/** A live daily item holding `guesses` guesses, keyed by its trip number. */
function unsentGame(trip: number, guesses: number): UnsentResult {
  const item: ResultItem = {
    format: 1,
    kind: "daily",
    trip,
    guesses: Array.from({ length: guesses }, (_, index) => `G${index}`),
    hints: 0,
  };
  return { key: `daily:${trip}`, item, guesses, record() {} };
}

/** Sweeps `results` once, answering every item `accepted`; the trip numbers each request carried. */
async function sweepRequests(results: UnsentResult[]): Promise<number[][]> {
  const storage = memoryStorage();
  storage.setItem("akle:player", JSON.stringify(PLAYER_ID));
  const requests: number[][] = [];
  const fetch: ApiFetch = async (_path, init) => {
    const items: ResultItem[] = JSON.parse(String(init?.body)).items;
    requests.push(items.map((item) => (item.kind === "trip" ? -1 : item.trip)));
    return Response.json({ answers: items.map(() => "accepted") });
  };
  let swept = false;
  const sender = createResultSender({
    storage,
    fetch,
    // Found once: answers aren't recorded here, so a second sweep would find them again.
    sources: [() => (swept ? [] : ((swept = true), results))],
  });
  await sender.sweep("load");
  return requests;
}

describe("a sweep's packing", () => {
  test("puts at most 50 results in a request", async () => {
    const results = Array.from({ length: 120 }, (_, index) => unsentGame(index + 1, 0));

    const requests = await sweepRequests(results);

    expect(requests.map((request) => request.length)).toEqual([50, 50, 20]);
  });

  test("keeps a request's guesses under the cap, in send order", async () => {
    const third = Math.floor(MAX_GUESSES_PER_ITEM / 3);

    const requests = await sweepRequests([
      unsentGame(1, third),
      unsentGame(2, third),
      unsentGame(3, third),
      unsentGame(4, third + 1),
      unsentGame(5, 0),
    ]);

    expect(requests).toEqual([
      [1, 2, 3],
      [4, 5],
    ]);
  });

  test("sends a result over the cap alone", async () => {
    const requests = await sweepRequests([
      unsentGame(1, 1),
      unsentGame(2, MAX_GUESSES_PER_ITEM + 1),
      unsentGame(3, 1),
    ]);

    expect(requests).toEqual([[1], [2], [3]]);
  });
});

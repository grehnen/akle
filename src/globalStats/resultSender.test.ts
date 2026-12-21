import { describe, expect, test } from "bun:test";
import { MAX_RESULTS_BODY_BYTES, type ResultItem } from "../api/contract";
import { memoryStorage } from "../progress/storage";
import type { ApiFetch } from "./apiClient";
import { createResultSender, type UnsentResult } from "./resultSender";

const PLAYER_ID = "3f2b8c1e-7a4d-4e9f-b1c2-5d6e7f8a9b0c";

/** A live daily item, keyed by its trip number. */
function unsentGame(trip: number): UnsentResult {
  const item: ResultItem = {
    format: 1,
    kind: "daily",
    trip,
    guesses: [],
    hints: 0,
  };
  return { key: `daily:${trip}`, item, record() {} };
}

const utf8Bytes = (text: string) => new TextEncoder().encode(text).byteLength;

/**
 * A backfilled daily item, keyed by its trip number, that serializes to exactly `bytes` UTF-8
 * bytes: its emoji line is as many `padding` as fit, topped up with `x`.
 */
function sizedResult(trip: number, bytes: number, padding = "x"): UnsentResult {
  const item = { format: 1, kind: "daily-backfill", trip, emojiLine: "", hints: 0 } as const;
  const left = bytes - utf8Bytes(JSON.stringify(item));
  const repeats = Math.floor(left / utf8Bytes(padding));
  const emojiLine = padding.repeat(repeats) + "x".repeat(left - repeats * utf8Bytes(padding));
  const sized: ResultItem = { ...item, emojiLine };
  expect(utf8Bytes(JSON.stringify(sized))).toBe(bytes);
  return { key: `daily:${trip}`, item: sized, record() {} };
}

/** A request body's bytes besides its items: `{"items":[]}`. */
const EMPTY_BODY = 12;

/** Sweeps `results` once, answering every item `accepted`; the trip numbers each request carried. */
async function sweepRequests(results: UnsentResult[]): Promise<number[][]> {
  const storage = memoryStorage();
  storage.setItem("akle:player", JSON.stringify(PLAYER_ID));
  const requests: number[][] = [];
  const fetch: ApiFetch = async (_path, init) => {
    const items: ResultItem[] = JSON.parse(String(init?.body)).items;
    requests.push(items.map((item) => ("trip" in item ? item.trip : -1)));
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
    const results = Array.from({ length: 120 }, (_, index) => unsentGame(index + 1));

    const requests = await sweepRequests(results);

    expect(requests.map((request) => request.length)).toEqual([50, 50, 20]);
  });

  test("fills a request up to exactly the size limit, in send order", async () => {
    // Two items and the comma between them fill the body to the byte.
    const first = 1000;
    const second = MAX_RESULTS_BODY_BYTES - EMPTY_BODY - 1 - first;

    const requests = await sweepRequests([
      sizedResult(1, first),
      sizedResult(2, second),
      sizedResult(3, 100),
    ]);

    expect(requests).toEqual([[1, 2], [3]]);
  });

  test("starts a new request when the next result would go over the size limit", async () => {
    const first = 1000;
    const second = MAX_RESULTS_BODY_BYTES - EMPTY_BODY - first;

    const requests = await sweepRequests([
      sizedResult(1, first),
      sizedResult(2, second),
      sizedResult(3, 100),
    ]);

    expect(requests).toEqual([[1], [2, 3]]);
  });

  test("counts a result's size in UTF-8 bytes, as the server does", async () => {
    // 🟩 is 4 bytes but 2 UTF-16 code units, so these two fit only when counted by characters.
    const half = (MAX_RESULTS_BODY_BYTES - EMPTY_BODY) / 2;
    const requests = await sweepRequests([sizedResult(1, half, "🟩"), sizedResult(2, half, "🟩")]);

    expect(requests).toEqual([[1], [2]]);
  });

  test("sends a result over the size limit alone", async () => {
    const requests = await sweepRequests([
      sizedResult(1, 100),
      sizedResult(2, MAX_RESULTS_BODY_BYTES + 4),
      sizedResult(3, 100),
    ]);

    expect(requests).toEqual([[1], [2], [3]]);
  });
});

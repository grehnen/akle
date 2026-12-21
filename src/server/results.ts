import {
  MAX_GUESSES_PER_ITEM,
  MAX_RESULTS_BODY_BYTES,
  MAX_RESULTS_PER_REQUEST,
  type ResultAnswer,
  type ResultsResponse,
} from "../api/contract";
import type { D1Database, D1PreparedStatement } from "./d1";
import { deriveBackfilledDaily, insertDailyResult, replayDailyGame } from "./dailyResult";
import type { GameData } from "./gameData";
import { emptyAnswer, json, parseJsonBody, readBody } from "./http";
import { calendarDay, insertPlayer, type Player } from "./player";
import { decodeItem, guessCount } from "./resultFormats";
import { ITINERARY_BOARD, replayItinerary } from "./itineraryResult";
import { insertResult } from "./leaderboard";
import { replayTripGame, TRIP_BOARD } from "./tripResult";
import type { RequestContext } from "./requestContext";

/** An item that replayed and can count: the insert that stores it, unless it's a duplicate. */
type ReplayedItem = {
  insert(db: D1Database, player: Player, receivedAt: number): D1PreparedStatement;
};

/** `POST /api/results`: replays each item and stores what counts, answering each in order. */
export async function submitResults(context: RequestContext): Promise<Response> {
  const { db, player, receivedAt, gameData } = context;
  if (!player) return emptyAnswer(400);
  const body = await readBody(context.request, MAX_RESULTS_BODY_BYTES);
  if (body === undefined) return emptyAnswer(413);
  const items = parseItems(body);
  if (!items || items.length > MAX_RESULTS_PER_REQUEST) return emptyAnswer(400);
  if (replayedGuesses(items) > MAX_GUESSES_PER_ITEM) return emptyAnswer(400);

  const results: (ReplayedItem | undefined)[] = [];
  for (const item of items) results.push(await replayItem(gameData, receivedAt, item));

  const accepted = results.filter((result) => result !== undefined);
  let stored: boolean[] = [];
  if (accepted.length > 0) {
    const statements: D1PreparedStatement[] = [
      // The first accepted result from an unknown ID makes it a player.
      insertPlayer(db, player, calendarDay(receivedAt)),
      ...accepted.map((result) => result.insert(db, player, receivedAt)),
    ];
    const outcomes = await db.batch(statements);
    stored = outcomes.slice(1).map((outcome) => outcome.results.length > 0);
  }

  let next = 0;
  const answers: ResultAnswer[] = results.map((result) =>
    result === undefined ? "rejected" : stored[next++] ? "accepted" : "duplicate",
  );
  return json({ answers } satisfies ResultsResponse);
}

async function replayItem(
  data: GameData,
  receivedAt: number,
  item: unknown,
): Promise<ReplayedItem | undefined> {
  if (guessCount(item) > MAX_GUESSES_PER_ITEM) return undefined;
  const decoded = decodeItem(item);
  if (!decoded) return undefined;
  if (decoded.kind === "itinerary") {
    const result = await replayItinerary(data, receivedAt, decoded.link, decoded.games);
    return (
      result && {
        insert: (db, player, at) => insertResult(db, ITINERARY_BOARD, player, result, at),
      }
    );
  }
  if (decoded.kind === "trip") {
    const result = await replayTripGame(data, receivedAt, decoded.link, decoded.game);
    return (
      result && { insert: (db, player, at) => insertResult(db, TRIP_BOARD, player, result, at) }
    );
  }
  const result =
    decoded.kind === "daily-backfill"
      ? await deriveBackfilledDaily(
          data,
          receivedAt,
          decoded.trip,
          decoded.emojiLine,
          decoded.hints,
        )
      : await replayDailyGame(data, receivedAt, decoded.trip, decoded.game);
  return result && { insert: (db, player, at) => insertDailyResult(db, player, result, at) };
}

/**
 * The guesses a request would replay: every item's but those over the cap, which are rejected
 * unreplayed. Kept under the cap too, so no request costs more than one item at it.
 */
function replayedGuesses(items: unknown[]): number {
  return items
    .map(guessCount)
    .filter((count) => count <= MAX_GUESSES_PER_ITEM)
    .reduce((total, count) => total + count, 0);
}

function parseItems(body: string): unknown[] | undefined {
  const items = (parseJsonBody(body) as { items?: unknown } | null | undefined)?.items;
  return Array.isArray(items) ? items : undefined;
}

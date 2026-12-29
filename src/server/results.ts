import {
  MAX_RESULTS_BODY_BYTES,
  MAX_RESULTS_PER_REQUEST,
  type ResultAnswer,
  type ResultsResponse,
} from "../api/contract";
import { storeNewEntries } from "./accounts/historyEntries";
import type { D1Database, D1PreparedStatement } from "./d1";
import { deriveBackfilledDaily, insertDailyResult, replayDailyGame } from "./dailyResult";
import type { GameData } from "./gameData";
import { emptyAnswer, json, parseJsonBody, readBody } from "./http";
import { calendarDay, insertPlayer, type Player } from "./player";
import { decodeItem } from "./resultFormats";
import { ITINERARY_BOARD, replayItinerary } from "./itineraryResult";
import { insertResult } from "./leaderboard";
import { replayTripGame, TRIP_BOARD } from "./tripResult";
import type { GameContext } from "./requestContext";

/**
 * An item that replayed and can count: the statements that store it, unless it's a duplicate. The
 * last one returns a row if it counted.
 */
type ReplayedItem = {
  store(db: D1Database, player: Player, receivedAt: number): D1PreparedStatement[];
};

/** `POST /api/results`: replays each item and stores what counts, answering each in order. */
export async function submitResults(context: GameContext): Promise<Response> {
  const { db, player, receivedAt, gameData } = context;
  if (!player) return emptyAnswer(400);
  const body = await readBody(context.request, MAX_RESULTS_BODY_BYTES);
  if (body === undefined) return emptyAnswer(413);
  const items = parseItems(body);
  if (!items || items.length > MAX_RESULTS_PER_REQUEST) return emptyAnswer(400);

  const results: (ReplayedItem | undefined)[] = [];
  for (const item of items) results.push(await replayItem(gameData, receivedAt, item));

  const accepted = results.filter((result) => result !== undefined);
  let stored: boolean[] = [];
  if (accepted.length > 0) {
    const statements: D1PreparedStatement[] = [
      // The first accepted result from an unknown ID makes it a player.
      insertPlayer(db, player, calendarDay(receivedAt)),
    ];
    const counting = accepted.map((result) => {
      statements.push(...result.store(db, player, receivedAt));
      return statements.length - 1;
    });
    const outcomes = await db.batch(statements);
    stored = counting.map((index) => outcomes[index]!.results.length > 0);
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
  const decoded = decodeItem(item);
  if (!decoded) return undefined;
  if (decoded.kind === "itinerary") {
    const result = await replayItinerary(data, receivedAt, decoded.link, decoded.games);
    return (
      result && {
        store: (db, player, at) => [insertResult(db, ITINERARY_BOARD, player, result, at)],
      }
    );
  }
  if (decoded.kind === "trip") {
    const result = await replayTripGame(data, receivedAt, decoded.link, decoded.game);
    return (
      result && { store: (db, player, at) => [insertResult(db, TRIP_BOARD, player, result, at)] }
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
  return (
    result && {
      store: (db, player, at) => [
        ...(player.accountId === undefined
          ? []
          : [storeNewEntries(db, player.accountId, [result])]),
        insertDailyResult(db, player, result, at),
      ],
    }
  );
}

function parseItems(body: string): unknown[] | undefined {
  const items = (parseJsonBody(body) as { items?: unknown } | null | undefined)?.items;
  return Array.isArray(items) ? items : undefined;
}

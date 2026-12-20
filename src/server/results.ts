import {
  MAX_RESULTS_BODY_BYTES,
  MAX_RESULTS_PER_REQUEST,
  type ResultAnswer,
  type ResultsResponse,
} from "../api/contract";
import type { D1PreparedStatement } from "./d1";
import {
  type DailyResult,
  deriveBackfilledDaily,
  insertDailyResult,
  replayDailyGame,
} from "./dailyResult";
import type { GameData } from "./gameData";
import { emptyAnswer, json } from "./http";
import { calendarDay } from "./player";
import { decodeItem, guessCount } from "./resultFormats";
import type { RequestContext } from "./worker";

/**
 * The most guesses one item may hold, counted before it's replayed, so no item can use up the
 * Worker's CPU time. Provisional: to be set from a CPU check on a real deploy before launch.
 */
export const MAX_GUESSES_PER_ITEM = 600;

/** `POST /api/results`: replays each item and stores what counts, answering each in order. */
export async function submitResults(context: RequestContext): Promise<Response> {
  const { db, player, receivedAt, gameData } = context;
  if (!player) return emptyAnswer(400);
  const body = await readBody(context.request, MAX_RESULTS_BODY_BYTES);
  if (body === undefined) return emptyAnswer(413);
  const items = parseItems(body);
  if (!items || items.length > MAX_RESULTS_PER_REQUEST) return emptyAnswer(400);

  const results: (DailyResult | undefined)[] = [];
  for (const item of items) results.push(await replayItem(gameData, receivedAt, item));

  const accepted = results.filter((result) => result !== undefined);
  let stored: boolean[] = [];
  if (accepted.length > 0) {
    const today = calendarDay(receivedAt);
    const statements: D1PreparedStatement[] = [
      // The first accepted result from an unknown ID makes it a player.
      db
        .prepare(
          `INSERT INTO players (id_hash, first_seen, last_seen) VALUES (?1, ?2, ?2)
           ON CONFLICT DO NOTHING`,
        )
        .bind(player.idHash, today),
      ...accepted.map((result) => insertDailyResult(db, player, result, receivedAt)),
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
): Promise<DailyResult | undefined> {
  if (guessCount(item) > MAX_GUESSES_PER_ITEM) return undefined;
  const decoded = decodeItem(item);
  if (!decoded) return undefined;
  if (decoded.kind === "daily-backfill") {
    return deriveBackfilledDaily(data, receivedAt, decoded.trip, decoded.emojiLine, decoded.hints);
  }
  return replayDailyGame(data, receivedAt, decoded.trip, decoded.game);
}

function parseItems(body: string): unknown[] | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    const items = (parsed as { items?: unknown } | null)?.items;
    return Array.isArray(items) ? items : undefined;
  } catch {
    return undefined;
  }
}

/** The body as text, or undefined when it's over `limit` bytes, which is never read in full. */
async function readBody(request: Request, limit: number): Promise<string | undefined> {
  const declared = Number(request.headers.get("Content-Length"));
  if (declared > limit) return undefined;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

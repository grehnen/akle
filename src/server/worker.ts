import type { Clock } from "../engine/clock";
import { readDailyPool } from "./dailyPool";
import type { Env } from "./env";
import type { GameData } from "./gameData";
import { emptyAnswer, json } from "./http";
import { calendarDay, expiryCutoff, markSeen, playerFromRequest } from "./player";
import { PLAYER_LIMIT_PERIOD_SECONDS, withinPlayerLimit } from "./playerLimit";
import { ITINERARY_BOARD, readItineraryLink } from "./itineraryResult";
import { type BoardTable, readLeaderboard } from "./leaderboard";
import { clearNickname, saveNickname } from "./nickname";
import { deletePlayer, deletePlayersLastSeenBefore, exportPlayer } from "./playerData";
import type { RequestContext } from "./requestContext";
import { submitResults } from "./results";
import { readTripLink, TRIP_BOARD } from "./tripResult";

interface Route {
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** Matched against the whole path; capture groups are passed to `handle`. */
  path: RegExp;
  handle(context: RequestContext, params: string[]): Promise<Response>;
}

const ROUTES: Route[] = [
  {
    method: "GET",
    path: /^\/api\/daily\/([1-9]\d{0,8})$/,
    handle: async ({ db, gameData }, [tripNumber]) => {
      const number = Number(tripNumber);
      const [pool, distance] = await Promise.all([
        readDailyPool(db, number),
        gameData.tripDistance(number),
      ]);
      return json(distance === undefined ? pool : { ...pool, distance });
    },
  },
  {
    method: "POST",
    path: /^\/api\/results$/,
    handle: submitResults,
  },
  boardRoute("trip", 64, readTripLink, TRIP_BOARD),
  // At most 20 trips of up to 36 bits each, with the header and check: 124 characters.
  boardRoute("itinerary", 128, readItineraryLink, ITINERARY_BOARD),
  {
    method: "GET",
    path: /^\/api\/player$/,
    handle: async ({ db, player }) =>
      player ? json(await exportPlayer(db, player)) : emptyAnswer(400),
  },
  {
    method: "DELETE",
    path: /^\/api\/player$/,
    handle: async ({ db, player }) => {
      if (!player) return emptyAnswer(400);
      await deletePlayer(db, player);
      return emptyAnswer(204);
    },
  },
  { method: "PUT", path: /^\/api\/player\/nickname$/, handle: saveNickname },
  { method: "DELETE", path: /^\/api\/player\/nickname$/, handle: clearNickname },
];

/**
 * `GET /api/boards/<kind>/<payload>`, with `/all` for every row: a link's board, read by its
 * pool key; a 404 for a payload that isn't such a link.
 */
function boardRoute<Fields>(
  kind: string,
  longestPayload: number,
  readLink: (payload: string) => { poolKey: string } | undefined,
  board: BoardTable<Fields>,
): Route {
  return {
    method: "GET",
    path: new RegExp(`^/api/boards/${kind}/([\\w-]{1,${longestPayload}})(/all)?$`),
    handle: async ({ db, player }, [payload, all]) => {
      const link = readLink(payload!);
      if (!link) return emptyAnswer(404);
      return json(await readLeaderboard(db, board, link.poolKey, player, { all: !!all }));
    },
  };
}

export interface WorkerOptions {
  clock: Clock;
  gameData: GameData;
}

/**
 * The results API under `/api/*` (ADR 0009). Pages and assets never reach it: the config runs
 * the Worker first only for `/api/*`, and anything else that misses an asset gets a 404 here.
 */
export function createWorker({ clock, gameData }: WorkerOptions) {
  async function answer(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const matching = ROUTES.map((route) => ({ route, match: route.path.exec(pathname) })).filter(
      ({ match }) => match,
    );
    if (matching.length === 0) return emptyAnswer(404);
    const found = matching.find(({ route }) => route.method === request.method);
    if (!found) {
      const allowed = matching.map(({ route }) => route.method).join(", ");
      return emptyAnswer(405, { Allow: allowed });
    }
    const caller = await playerFromRequest(request);
    if (caller.kind === "malformed") return emptyAnswer(400);
    const receivedAt = clock();
    const player = caller.kind === "player" ? caller.player : undefined;
    if (player && !(await withinPlayerLimit(env, player))) {
      return emptyAnswer(429, { "Retry-After": String(PLAYER_LIMIT_PERIOD_SECONDS) });
    }
    if (player) await markSeen(env.DB, player, calendarDay(receivedAt));
    const context: RequestContext = { request, db: env.DB, receivedAt, player, gameData };
    return found.route.handle(context, found.match!.slice(1));
  }

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      try {
        return await answer(request, env);
      } catch {
        // The API logs nothing (ADR 0009); the app retries a 5xx later.
        return emptyAnswer(500);
      }
    },
    /** The daily Cron Trigger: expires every player last seen more than 12 months ago. */
    async scheduled(controller: { scheduledTime: number }, env: Env): Promise<void> {
      await deletePlayersLastSeenBefore(env.DB, expiryCutoff(controller.scheduledTime));
    },
  };
}

import type { Clock } from "../engine/clock";
import type { D1Database } from "./d1";
import { readDailyPool } from "./dailyPool";
import { DAILY_BOARD } from "./dailyResult";
import type { Env } from "./env";
import type { GameData } from "./gameData";
import { emptyAnswer, json } from "./http";
import { calendarDay, expiryCutoff, markSeen, type Player, playerFromRequest } from "./player";
import { ITINERARY_BOARD, readItineraryLink } from "./itineraryResult";
import { type BoardTable, readLeaderboard } from "./leaderboard";
import { readItineraryPool, readTripPool } from "./linkPools";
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

const LONGEST_TRIP_PAYLOAD = 64;
/** At most 20 trips of up to 36 bits each, with the header and check: 124 characters. */
const LONGEST_ITINERARY_PAYLOAD = 128;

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
  {
    method: "GET",
    path: /^\/api\/boards\/daily\/([1-9]\d{0,8})(\/all)?$/,
    handle: async ({ db, player }, [tripNumber, all]) =>
      json(await readLeaderboard(db, DAILY_BOARD, Number(tripNumber), player, { all: !!all })),
  },
  boardRoute("trip", LONGEST_TRIP_PAYLOAD, readTripLink, TRIP_BOARD),
  boardRoute("itinerary", LONGEST_ITINERARY_PAYLOAD, readItineraryLink, ITINERARY_BOARD),
  poolRoute("trip", LONGEST_TRIP_PAYLOAD, readTripLink, readTripPool),
  poolRoute("itinerary", LONGEST_ITINERARY_PAYLOAD, readItineraryLink, readItineraryPool),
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

/**
 * `GET /api/pools/<kind>/<payload>`: how a link's results spread, read by its pool key; a 404 for a
 * payload that isn't such a link.
 */
function poolRoute<Link>(
  kind: string,
  longestPayload: number,
  readLink: (payload: string) => Link | undefined,
  readPool: (db: D1Database, link: Link, player: Player | undefined) => Promise<unknown>,
): Route {
  return {
    method: "GET",
    path: new RegExp(`^/api/pools/${kind}/([\\w-]{1,${longestPayload}})$`),
    handle: async ({ db, player }, [payload]) => {
      const link = readLink(payload!);
      return link ? json(await readPool(db, link, player)) : emptyAnswer(404);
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

import type { Clock } from "../engine/clock";
import type { D1Database } from "./d1";
import { readDailyPool } from "./dailyPool";
import type { Env } from "./env";
import type { GameData } from "./gameData";
import { emptyAnswer, json } from "./http";
import { calendarDay, expiryCutoff, markSeen, playerFromRequest, type Player } from "./player";
import { PLAYER_LIMIT_PERIOD_SECONDS, withinPlayerLimit } from "./playerLimit";
import { ITINERARY_BOARD, readItineraryLink } from "./itineraryResult";
import { readLeaderboard } from "./leaderboard";
import { deletePlayer, deletePlayersLastSeenBefore, exportPlayer } from "./playerData";
import { submitResults } from "./results";
import { readTripLink, TRIP_BOARD } from "./tripResult";

/** What a route handler gets: the request, the database, the time it arrived and the caller. */
export interface RequestContext {
  request: Request;
  db: D1Database;
  receivedAt: number;
  /** Set when the request carries a well-formed player ID; the player may not have a row yet. */
  player: Player | undefined;
  /** The schedule and graph versions bundled into this deploy, for replaying games. */
  gameData: GameData;
}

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
    handle: async ({ db }, [tripNumber]) => json(await readDailyPool(db, Number(tripNumber))),
  },
  {
    method: "POST",
    path: /^\/api\/results$/,
    handle: submitResults,
  },
  {
    method: "GET",
    path: /^\/api\/boards\/trip\/([\w-]{1,64})(\/all)?$/,
    handle: async ({ db, player }, [payload, all]) => {
      const link = readTripLink(payload!);
      if (!link) return emptyAnswer(404);
      return json(await readLeaderboard(db, TRIP_BOARD, link.poolKey, player, { all: !!all }));
    },
  },
  {
    method: "GET",
    // At most 20 trips of up to 36 bits each, with the header and check: 124 characters.
    path: /^\/api\/boards\/itinerary\/([\w-]{1,128})(\/all)?$/,
    handle: async ({ db, player }, [payload, all]) => {
      const link = readItineraryLink(payload!);
      if (!link) return emptyAnswer(404);
      const board = await readLeaderboard(db, ITINERARY_BOARD, link.poolKey, player, {
        all: !!all,
      });
      return json(board);
    },
  },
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
];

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

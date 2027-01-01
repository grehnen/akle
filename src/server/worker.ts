import { ACCOUNT_HEADER } from "../api/accountContract";
import type { Clock } from "../engine/clock";
import { deleteExpiredAccountRows } from "./accounts/cleanup";
import type { Deployment } from "./accounts/deployment";
import { accountRoutes } from "./accounts/routes/account";
import { deviceRoutes } from "./accounts/routes/device";
import { friendsRoutes } from "./accounts/routes/friends";
import { loginRoutes } from "./accounts/routes/login";
import { passkeysRoutes } from "./accounts/routes/passkeys";
import { profilesRoutes } from "./accounts/routes/profiles";
import { syncRoutes } from "./accounts/routes/sync";
import { useSession } from "./accounts/sessions";
import type { D1Database } from "./d1";
import { readDailyPool } from "./dailyPool";
import { DAILY_BOARD } from "./dailyResult";
import type { Env } from "./env";
import type { GameData } from "./gameData";
import { emptyAnswer, json } from "./http";
import { expiryCutoffs, type Player } from "./player";
import { ITINERARY_BOARD, readItineraryLink } from "./itineraryResult";
import { type BoardTable, readLeaderboard } from "./leaderboard";
import { readItineraryPool, readTripPool } from "./linkPools";
import { clearNickname, saveNickname } from "./nickname";
import { deleteExpiredPlayers, deletePlayer, exportPlayer } from "./playerData";
import { type GameContext, identify, identifyPlayer } from "./requestContext";
import { submitResults } from "./results";
import type { Route } from "./route";
import { readTripLink, TRIP_BOARD } from "./tripResult";

const LONGEST_TRIP_PAYLOAD = 64;
/** At most 20 trips of up to 36 bits each, with the header and check: 124 characters. */
const LONGEST_ITINERARY_PAYLOAD = 128;

/** Every route the API has. */
export const ROUTES: Route[] = [
  {
    method: "GET",
    path: /^\/api\/daily\/([1-9]\d{0,8})$/,
    access: "game",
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
    access: "game",
    handle: submitResults,
  },
  {
    method: "GET",
    path: /^\/api\/boards\/daily\/([1-9]\d{0,8})(\/friends)?(\/all)?$/,
    access: "game",
    handle: (context, [tripNumber, friends, all]) =>
      answerBoard(context, DAILY_BOARD, Number(tripNumber), { friends, all }),
  },
  boardRoute("trip", LONGEST_TRIP_PAYLOAD, readTripLink, TRIP_BOARD),
  boardRoute("itinerary", LONGEST_ITINERARY_PAYLOAD, readItineraryLink, ITINERARY_BOARD),
  poolRoute("trip", LONGEST_TRIP_PAYLOAD, readTripLink, readTripPool),
  poolRoute("itinerary", LONGEST_ITINERARY_PAYLOAD, readItineraryLink, readItineraryPool),
  {
    method: "GET",
    path: /^\/api\/player$/,
    access: "game",
    withoutAccount: true,
    handle: async ({ db, player }) =>
      player ? json(await exportPlayer(db, player)) : emptyAnswer(400),
  },
  {
    method: "DELETE",
    path: /^\/api\/player$/,
    access: "game",
    withoutAccount: true,
    handle: async ({ db, player }) => {
      if (!player) return emptyAnswer(400);
      await deletePlayer(db, player);
      return emptyAnswer(204);
    },
  },
  {
    method: "PUT",
    path: /^\/api\/player\/nickname$/,
    access: "game",
    withoutAccount: true,
    handle: saveNickname,
  },
  {
    method: "DELETE",
    path: /^\/api\/player\/nickname$/,
    access: "game",
    withoutAccount: true,
    handle: clearNickname,
  },
  ...loginRoutes,
  ...passkeysRoutes,
  ...accountRoutes,
  ...deviceRoutes,
  ...syncRoutes,
  ...friendsRoutes,
  ...profilesRoutes,
];

/**
 * `GET /api/boards/<kind>/<payload>`, then `/friends` for the caller's friends only and `/all` for
 * every row: a link's board, read by its pool key; a 404 for a payload that isn't such a link.
 */
function boardRoute<Fields>(
  kind: string,
  longestPayload: number,
  readLink: (payload: string) => { poolKey: string } | undefined,
  board: BoardTable<Fields>,
): Route {
  return {
    method: "GET",
    path: new RegExp(`^/api/boards/${kind}/([\\w-]{1,${longestPayload}})(/friends)?(/all)?$`),
    access: "game",
    handle: async (context, [payload, friends, all]) => {
      const link = readLink(payload!);
      if (!link) return emptyAnswer(404);
      return answerBoard(context, board, link.poolKey, { friends, all });
    },
  };
}

/** A board for everyone, or among the caller's friends: a 401 without an account. */
async function answerBoard<Fields>(
  { db, player }: GameContext,
  board: BoardTable<Fields>,
  poolKey: string | number,
  { friends, all }: { friends: string | undefined; all: string | undefined },
): Promise<Response> {
  if (friends && player?.accountId === undefined) return emptyAnswer(401);
  return json(
    await readLeaderboard(db, board, poolKey, player, { all: !!all, friendsOnly: !!friends }),
  );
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
    access: "game",
    handle: async ({ db, player }, [payload]) => {
      const link = readLink(payload!);
      return link ? json(await readPool(db, link, player)) : emptyAnswer(404);
    },
  };
}

export interface WorkerOptions {
  clock: Clock;
  gameData: GameData;
  deployment: Deployment;
  /** `ROUTES`, unless a test brings its own. */
  routes?: Route[];
}

/**
 * The results API under `/api/*` (ADR 0009). Pages and assets never reach it: the config runs
 * the Worker first only for `/api/*`, and anything else that misses an asset gets a 404 here.
 */
export function createWorker({ clock, gameData, deployment, routes = ROUTES }: WorkerOptions) {
  async function answer(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const matching = routes
      .map((route) => ({ route, match: route.path.exec(url.pathname) }))
      .filter(({ match }) => match);
    if (matching.length === 0) return emptyAnswer(404);
    const found = matching.find(({ route }) => route.method === request.method);
    if (!found) {
      const allowed = matching.map(({ route }) => route.method).join(", ");
      return emptyAnswer(405, { Allow: allowed });
    }
    const { route } = found;
    const params = found.match!.slice(1);
    const db = env.DB;
    const receivedAt = clock();
    const base = { request, db, receivedAt, gameData };

    if (route.access === "game") {
      const caller = await identify(request, db, receivedAt);
      if (caller.kind === "refused") return emptyAnswer(caller.status);
      const { player } = caller;
      const response =
        route.withoutAccount && player?.accountId !== undefined
          ? emptyAnswer(403)
          : await route.handle({ ...base, player }, params);
      return withRenewedCookie(response, caller.renewedCookie);
    }

    const site = deployment.site(url);
    if (!site) return emptyAnswer(503);
    // Browsers send the page's origin with every request but a GET, so another site's can't pass.
    if (request.method !== "GET" && request.headers.get("Origin") !== site.origin) {
      return emptyAnswer(403);
    }
    const loginDelivery = deployment.loginDelivery(env, receivedAt);
    if (route.access === "open") {
      const caller = await identifyPlayer(request, db, receivedAt);
      if (caller.kind === "refused") return emptyAnswer(caller.status);
      // An ID already merged is no reason to refuse a login: it just stands for nobody.
      const player = caller.kind === "claimed" ? undefined : caller.player;
      return route.handle({ ...base, player, site, loginDelivery }, params);
    }
    const accountId = request.headers.get(ACCOUNT_HEADER) ?? undefined;
    if (route.needsAccountHeader && accountId === undefined) return emptyAnswer(400);
    const inUse = await useSession(request, db, receivedAt, accountId);
    if (!inUse) return emptyAnswer(401);
    const { session, player, renewedCookie } = inUse;
    return withRenewedCookie(
      await route.handle({ ...base, session, player, site, loginDelivery }, params),
      renewedCookie,
    );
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
    /**
     * The daily Cron Trigger: expires every player last seen more than 12 months ago, or two
     * years for one with an account, which goes too, and deletes what has run out of the accounts' logins and links.
     */
    async scheduled(controller: { scheduledTime: number }, env: Env): Promise<void> {
      await deleteExpiredPlayers(env.DB, expiryCutoffs(controller.scheduledTime));
      await deleteExpiredAccountRows(env.DB, controller.scheduledTime);
    },
  };
}

/** Sends a renewed session's cookie again, unless the answer already sets or clears it. */
function withRenewedCookie(response: Response, cookie: string | undefined): Response {
  if (cookie !== undefined && !response.headers.has("Set-Cookie")) {
    response.headers.append("Set-Cookie", cookie);
  }
  return response;
}

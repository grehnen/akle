import {
  type DailyLeaderboard,
  type DailyPool,
  type ItineraryLeaderboard,
  type ItineraryPool,
  type NicknameRequest,
  type NicknameResponse,
  type PlayerExport,
  type ResultAnswer,
  type ResultItem,
  type ResultsResponse,
  type TripLeaderboard,
  type TripPool,
} from "../api/contract";
import { type Caller, callerHeader } from "./caller";

/**
 * How the app reaches the results API: the browser's `fetch` in the app, the Worker's handler
 * in-process in tests, or a stub that fails. Paths are relative to the app's origin.
 */
export type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const browserFetch: ApiFetch = (path, init) => fetch(path, init);

/**
 * What came of an API call. The client reads only the status and `Retry-After`, never an error
 * body: `retry-later` (429 or 5xx) and `network-error` may be tried again, `refused` (any other
 * 4xx) never. `signed-out` (401) says nothing about the request: the device's session has ended,
 * or its player was merged into an account, so it may be sent again once signed in.
 */
export type ApiReply<T> =
  | { kind: "ok"; value: T }
  | { kind: "retry-later"; status: number; retryAfterSeconds?: number }
  | { kind: "refused"; status: number }
  | { kind: "signed-out" }
  | { kind: "network-error" };

/** Makes one call as `caller`, and tells what came of it. */
export async function call<T>(
  fetch: ApiFetch,
  path: string,
  caller: Caller | undefined,
  init: RequestInit = {},
  readBody: (response: Response) => Promise<T> = (response) => response.json() as Promise<T>,
): Promise<ApiReply<T>> {
  const headers = new Headers(init.headers);
  if (caller) headers.set(...callerHeader(caller));
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch {
    return { kind: "network-error" };
  }
  if (response.status === 429 || response.status >= 500) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    return Number.isFinite(retryAfter) && retryAfter > 0
      ? { kind: "retry-later", status: response.status, retryAfterSeconds: retryAfter }
      : { kind: "retry-later", status: response.status };
  }
  if (response.status === 401) return { kind: "signed-out" };
  if (!response.ok) return { kind: "refused", status: response.status };
  try {
    return { kind: "ok", value: await readBody(response) };
  } catch {
    // A cut-off or garbled body is a transient failure, like a dropped connection.
    return { kind: "network-error" };
  }
}

/** `GET /api/daily/<number>`: a daily trip's pool. The caller, if any, is only marked seen. */
export function loadDailyPool(
  fetch: ApiFetch,
  caller: Caller | undefined,
  tripNumber: number,
): Promise<ApiReply<DailyPool>> {
  return call(fetch, `/api/daily/${tripNumber}`, caller);
}

export type BoardOptions = {
  /** Every row, not just the top ones. */
  all?: boolean;
  /** Ranks only the caller and their friends, for a signed-in account: `signed-out` without one. */
  friends?: boolean;
};

const boardPath = (kind: string, key: string, { all, friends }: BoardOptions) =>
  `/api/boards/${kind}/${key}${friends ? "/friends" : ""}${all ? "/all" : ""}`;

/**
 * `GET /api/boards/trip/<payload>`: a free-play trip link's board, its top rows or with `all`
 * every row, and the caller's own row when the caller is given.
 */
export function loadTripLeaderboard(
  fetch: ApiFetch,
  caller: Caller | undefined,
  linkPayload: string,
  { all = false, friends = false }: BoardOptions = {},
): Promise<ApiReply<TripLeaderboard>> {
  return call(fetch, boardPath("trip", linkPayload, { all, friends }), caller);
}

/** `GET /api/boards/itinerary/<payload>`: an itinerary link's board, every row with `all`. */
export function loadItineraryLeaderboard(
  fetch: ApiFetch,
  caller: Caller | undefined,
  linkPayload: string,
  { all = false, friends = false }: BoardOptions = {},
): Promise<ApiReply<ItineraryLeaderboard>> {
  return call(fetch, boardPath("itinerary", linkPayload, { all, friends }), caller);
}

/** `GET /api/boards/daily/<number>`: a daily trip's board, every row with `all`. */
export function loadDailyLeaderboard(
  fetch: ApiFetch,
  caller: Caller | undefined,
  tripNumber: string,
  { all = false, friends = false }: BoardOptions = {},
): Promise<ApiReply<DailyLeaderboard>> {
  return call(fetch, boardPath("daily", tripNumber, { all, friends }), caller);
}

/** `GET /api/pools/trip/<payload>`: how a free-play trip link's results spread. */
export function loadTripPool(
  fetch: ApiFetch,
  caller: Caller | undefined,
  linkPayload: string,
): Promise<ApiReply<TripPool>> {
  return call(fetch, `/api/pools/trip/${linkPayload}`, caller);
}

/** `GET /api/pools/itinerary/<payload>`: how many trips an itinerary link's players won. */
export function loadItineraryPool(
  fetch: ApiFetch,
  caller: Caller | undefined,
  linkPayload: string,
): Promise<ApiReply<ItineraryPool>> {
  return call(fetch, `/api/pools/itinerary/${linkPayload}`, caller);
}

/** `POST /api/results`: one answer per item, in item order. */
export async function sendResults(
  fetch: ApiFetch,
  caller: Caller,
  items: ResultItem[],
): Promise<ApiReply<ResultAnswer[]>> {
  const reply = await call<ResultsResponse>(fetch, "/api/results", caller, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  return reply.kind === "ok" ? { kind: "ok", value: reply.value.answers } : reply;
}

/** `GET /api/player`: everything the server holds for the player, for _Exportera_. */
export function loadPlayerData(fetch: ApiFetch, caller: Caller): Promise<ApiReply<PlayerExport>> {
  return call(fetch, "/api/player", caller);
}

/** `DELETE /api/player`: erases the player's server data, for _Lämna global statistik_. */
export function deletePlayer(fetch: ApiFetch, caller: Caller): Promise<ApiReply<void>> {
  return call(fetch, "/api/player", caller, { method: "DELETE" }, async () => {});
}

/**
 * `PUT /api/player/nickname`: saves the Smeknamn, answering with the name as the server cleaned
 * it. Check it with `cleanNickname` first: `refused` with 400 is a name against the rules, 422 a
 * name on the server's blocklist.
 */
export async function saveNickname(
  fetch: ApiFetch,
  caller: Caller,
  nickname: string,
): Promise<ApiReply<string>> {
  const reply = await call<NicknameResponse>(fetch, "/api/player/nickname", caller, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nickname } satisfies NicknameRequest),
  });
  return reply.kind === "ok" ? { kind: "ok", value: reply.value.nickname } : reply;
}

/** `DELETE /api/player/nickname`: clears the Smeknamn, making the player _Anonym_ again. */
export function clearNickname(fetch: ApiFetch, caller: Caller): Promise<ApiReply<void>> {
  return call(fetch, "/api/player/nickname", caller, { method: "DELETE" }, async () => {});
}

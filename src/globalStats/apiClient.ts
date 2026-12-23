import {
  type DailyLeaderboard,
  type DailyPool,
  type ItineraryLeaderboard,
  type ItineraryPool,
  type NicknameRequest,
  type NicknameResponse,
  PLAYER_ID_HEADER,
  type PlayerExport,
  type ResultAnswer,
  type ResultItem,
  type ResultsResponse,
  type TripLeaderboard,
  type TripPool,
} from "../api/contract";

/**
 * How the app reaches the results API: the browser's `fetch` in the app, the Worker's handler
 * in-process in tests, or a stub that fails. Paths are relative to the app's origin.
 */
export type ApiFetch = (path: string, init?: RequestInit) => Promise<Response>;

export const browserFetch: ApiFetch = (path, init) => fetch(path, init);

/**
 * What came of an API call. The client reads only the status and `Retry-After`, never an error
 * body: `retry-later` (429 or 5xx) and `network-error` may be tried again, `refused` (any other
 * 4xx) never.
 */
export type ApiReply<T> =
  | { kind: "ok"; value: T }
  | { kind: "retry-later"; status: number; retryAfterSeconds?: number }
  | { kind: "refused"; status: number }
  | { kind: "network-error" };

async function call<T>(
  fetch: ApiFetch,
  path: string,
  playerId: string | undefined,
  init: RequestInit = {},
  readBody: (response: Response) => Promise<T> = (response) => response.json() as Promise<T>,
): Promise<ApiReply<T>> {
  const headers = new Headers(init.headers);
  if (playerId) headers.set(PLAYER_ID_HEADER, playerId);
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
  if (!response.ok) return { kind: "refused", status: response.status };
  try {
    return { kind: "ok", value: await readBody(response) };
  } catch {
    // A cut-off or garbled body is a transient failure, like a dropped connection.
    return { kind: "network-error" };
  }
}

/** `GET /api/daily/<number>`: a daily trip's pool. The player ID, if any, only marks them seen. */
export function loadDailyPool(
  fetch: ApiFetch,
  playerId: string | undefined,
  tripNumber: number,
): Promise<ApiReply<DailyPool>> {
  return call(fetch, `/api/daily/${tripNumber}`, playerId);
}

/**
 * `GET /api/boards/trip/<payload>`: a free-play trip link's board, its top rows or with `all`
 * every row, and the caller's own row when the player ID is given.
 */
export function loadTripLeaderboard(
  fetch: ApiFetch,
  playerId: string | undefined,
  linkPayload: string,
  { all = false } = {},
): Promise<ApiReply<TripLeaderboard>> {
  return call(fetch, `/api/boards/trip/${linkPayload}${all ? "/all" : ""}`, playerId);
}

/** `GET /api/boards/itinerary/<payload>`: an itinerary link's board, every row with `all`. */
export function loadItineraryLeaderboard(
  fetch: ApiFetch,
  playerId: string | undefined,
  linkPayload: string,
  { all = false } = {},
): Promise<ApiReply<ItineraryLeaderboard>> {
  return call(fetch, `/api/boards/itinerary/${linkPayload}${all ? "/all" : ""}`, playerId);
}

/** `GET /api/boards/daily/<number>`: a daily trip's board, every row with `all`. */
export function loadDailyLeaderboard(
  fetch: ApiFetch,
  playerId: string | undefined,
  tripNumber: string,
  { all = false } = {},
): Promise<ApiReply<DailyLeaderboard>> {
  return call(fetch, `/api/boards/daily/${tripNumber}${all ? "/all" : ""}`, playerId);
}

/** `GET /api/pools/trip/<payload>`: how a free-play trip link's results spread. */
export function loadTripPool(
  fetch: ApiFetch,
  playerId: string | undefined,
  linkPayload: string,
): Promise<ApiReply<TripPool>> {
  return call(fetch, `/api/pools/trip/${linkPayload}`, playerId);
}

/** `GET /api/pools/itinerary/<payload>`: how many trips an itinerary link's players won. */
export function loadItineraryPool(
  fetch: ApiFetch,
  playerId: string | undefined,
  linkPayload: string,
): Promise<ApiReply<ItineraryPool>> {
  return call(fetch, `/api/pools/itinerary/${linkPayload}`, playerId);
}

/** `POST /api/results`: one answer per item, in item order. */
export async function sendResults(
  fetch: ApiFetch,
  playerId: string,
  items: ResultItem[],
): Promise<ApiReply<ResultAnswer[]>> {
  const reply = await call<ResultsResponse>(fetch, "/api/results", playerId, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  return reply.kind === "ok" ? { kind: "ok", value: reply.value.answers } : reply;
}

/** `GET /api/player`: everything the server holds for the player, for _Exportera_. */
export function loadPlayerData(fetch: ApiFetch, playerId: string): Promise<ApiReply<PlayerExport>> {
  return call(fetch, "/api/player", playerId);
}

/** `DELETE /api/player`: erases the player's server data, for _Lämna global statistik_. */
export function deletePlayer(fetch: ApiFetch, playerId: string): Promise<ApiReply<void>> {
  return call(fetch, "/api/player", playerId, { method: "DELETE" }, async () => {});
}

/**
 * `PUT /api/player/nickname`: saves the Smeknamn, answering with the name as the server cleaned
 * it. Check it with `cleanNickname` first: `refused` with 400 is a name against the rules, 422 a
 * name on the server's blocklist.
 */
export async function saveNickname(
  fetch: ApiFetch,
  playerId: string,
  nickname: string,
): Promise<ApiReply<string>> {
  const reply = await call<NicknameResponse>(fetch, "/api/player/nickname", playerId, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nickname } satisfies NicknameRequest),
  });
  return reply.kind === "ok" ? { kind: "ok", value: reply.value.nickname } : reply;
}

/** `DELETE /api/player/nickname`: clears the Smeknamn, making the player _Anonym_ again. */
export function clearNickname(fetch: ApiFetch, playerId: string): Promise<ApiReply<void>> {
  return call(fetch, "/api/player/nickname", playerId, { method: "DELETE" }, async () => {});
}

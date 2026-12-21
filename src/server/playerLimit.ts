import type { Env } from "./env";
import type { Player } from "./player";

/** Requests one player may make to `/api/*` per period, before getting 429. */
export const PLAYER_LIMIT_REQUESTS = 60;
export const PLAYER_LIMIT_PERIOD_SECONDS = 60 as const;

/** Whether this request keeps the player within their limit. */
export async function withinPlayerLimit(env: Env, player: Player): Promise<boolean> {
  const { success } = await env.PLAYER_LIMIT.limit({ key: player.idHash });
  return success;
}

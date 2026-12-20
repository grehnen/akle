import type { D1Database } from "./d1";

/** The part of a Workers Rate Limiting binding the API uses. */
export interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The Worker's bindings, as declared in `cloudflare.config.ts`. */
export interface Env {
  DB: D1Database;
  /**
   * Per-player limit on `/api/*`, keyed on the hashed player ID. Optional so the API still runs
   * if the binding is dropped (it may not work on the Free plan).
   */
  PLAYER_LIMIT?: RateLimit;
}

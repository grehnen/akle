import type { D1Database } from "./d1";
import type { GameData } from "./gameData";
import type { Player } from "./player";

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

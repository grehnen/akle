/**
 * What the app and the results API (`src/server/`) agree on. Plain data only, so both the
 * browser bundle and the Worker can import it.
 */

/** The request header that carries the player ID; it never goes in a URL or a response body. */
export const PLAYER_ID_HEADER = "Akle-Player-Id";

/** A daily pool's distribution rows, best first, labelled as the app shows them. */
export const DAILY_OUTCOMES = [
  "Perfekt",
  "+0",
  "+1",
  "+2",
  "+3",
  "+4",
  "+5",
  "+6",
  "+7",
  "+8",
  "1 ifrån",
  "2 ifrån",
  "3+ ifrån",
] as const;

export type DailyOutcome = (typeof DAILY_OUTCOMES)[number];

/** `GET /api/daily/<number>`: the pool's counts; the app works out shares and topp X % itself. */
export interface DailyPool {
  players: number;
  wins: number;
  /** Every outcome in `DAILY_OUTCOMES` order, with how many results it holds and how many of those used hints. */
  rows: { outcome: DailyOutcome; results: number; withHints: number }[];
}

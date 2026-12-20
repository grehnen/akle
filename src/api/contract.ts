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

/** The submission item format the app sends today; the server keeps a decoder per released one. */
export const RESULTS_FORMAT = 1;

/** `POST /api/results` takes at most this many items per request; more is a 400 for the whole list. */
export const MAX_RESULTS_PER_REQUEST = 50;

/**
 * The most guesses the server replays for one item; an item over it is rejected unreplayed, so
 * no item can use up the Worker's CPU time. The app packs a request's items under it too, so no
 * request costs more than one item at the cap. Provisional: to be set from a CPU check on a
 * real deploy before launch.
 */
export const MAX_GUESSES_PER_ITEM = 600;

/** A `POST /api/results` body larger than this is a 413, refused before it's parsed. */
export const MAX_RESULTS_BODY_BYTES = 64 * 1024;

/**
 * A finished daily trip, sent live: the game as played, never its outcome. Daily trips keep no
 * time and can't be given up, so the item carries neither.
 */
export interface DailyTripItem {
  format: typeof RESULTS_FORMAT;
  kind: "daily";
  trip: number;
  /** Kommun codes, in the order they were guessed. */
  guesses: string[];
  /** How many hints were taken, 0–3. */
  hints: number;
}

/**
 * An older daily trip, sent in backfill: the history keeps no guesses for it, only its emoji
 * line, so the server derives the outcome from the line and the trip's distance. It counts in
 * the pool but is never ranked.
 */
export interface BackfilledDailyItem {
  format: typeof RESULTS_FORMAT;
  kind: "daily-backfill";
  trip: number;
  /** One ✅/🟩/🟧/🟥 per guess, in guess order. */
  emojiLine: string;
  /** How many hints were taken, 0–3. */
  hints: number;
}

export type ResultItem = DailyTripItem | BackfilledDailyItem;

/** `POST /api/results`. */
export interface ResultsRequest {
  items: ResultItem[];
}

/**
 * What became of one item: `accepted` and counted, `duplicate` (an earlier result for the same
 * pool counts instead) or `rejected` (it can't count, and resending won't change that).
 */
export type ResultAnswer = "accepted" | "duplicate" | "rejected";

/** `POST /api/results`: one answer per item, in item order. */
export interface ResultsResponse {
  answers: ResultAnswer[];
}

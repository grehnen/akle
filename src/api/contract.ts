/**
 * What the app and the results API (`src/server/`) agree on. Plain data only, so both the
 * browser bundle and the Worker can import it.
 */

import type { GameTimestamps } from "../engine/gameTimes";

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
  /** The trip's distance, which rules out outcomes it can't have; absent for an unscheduled trip. */
  distance?: number;
}

/**
 * A free-play trip pool's distribution rows, best first: a daily trip's, with one more for the wins
 * a trip without a guess limit can have past +8.
 */
export const TRIP_OUTCOMES = [
  ...DAILY_OUTCOMES.slice(0, DAILY_OUTCOMES.indexOf("1 ifrån")),
  "+9 eller mer",
  ...DAILY_OUTCOMES.slice(DAILY_OUTCOMES.indexOf("1 ifrån")),
] as readonly TripOutcome[];

export type TripOutcome = DailyOutcome | "+9 eller mer";

/** `GET /api/pools/trip/<payload>`: how a free-play trip link's results spread. */
export interface TripPool {
  players: number;
  wins: number;
  /** Every outcome in `TRIP_OUTCOMES` order, counted as in a `DailyPool`. */
  rows: { outcome: TripOutcome; results: number; withHints: number }[];
  /** The row holding the caller's own counted result; null without one. */
  own: TripOutcome | null;
}

/** `GET /api/pools/itinerary/<payload>`: how many trips the players of an itinerary link won. */
export interface ItineraryPool {
  players: number;
  /** How many trips the itinerary has. */
  trips: number;
  /** Every number of trips won, from all of them down to none, with how many results it holds. */
  rows: { tripsWon: number; results: number }[];
  /** How many trips the caller's own counted result won; null without one. */
  own: number | null;
}

/** The submission item format the app sends today; the server keeps a decoder per released one. */
export const RESULTS_FORMAT = 1;

/** `POST /api/results` takes at most this many items per request; more is a 400 for the whole list. */
export const MAX_RESULTS_PER_REQUEST = 50;

/**
 * A `POST /api/results` body larger than this is a 413, refused before it's parsed. It fits the
 * largest itinerary there can be (31 timed trips, each guessing every kommun, about 190 KB), and
 * it bounds how many guesses one request makes the Worker replay. The app packs its requests
 * under it.
 */
export const MAX_RESULTS_BODY_BYTES = 256 * 1024;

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
 * An older daily trip, sent in backfill with its emoji line, as only an account's history may have
 * its guesses. The server derives the outcome from the line and the trip's distance. It counts in
 * the pool and is ranked like any other.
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

/**
 * A finished free-play trip, sent live or from its save: its link and the game as played, with
 * the timestamps its mode keeps (tie-breaker: `startedAt`, and `wonAt` on a win; timed:
 * `startedAt`, `guessedAt` and `endedAt`; standard and unlimited: none). Never its outcome.
 */
export interface FreePlayTripItem extends GameTimestamps {
  format: typeof RESULTS_FORMAT;
  kind: "trip";
  /** The trip link's payload, its `r`: start, destination, mode, thinking time and graph version. */
  link: string;
  /** Kommun codes, in the order they were guessed. */
  guesses: string[];
  /** How many hints were taken, 0–3. */
  hints: number;
  givenUp?: true;
}

/**
 * One trip of a finished itinerary, as played: its game with the timestamps an itinerary keeps
 * for its mode. Every trip of an itinerary has `startedAt`; tie-breaker adds `wonAt` on a win;
 * timed adds `guessedAt` and `endedAt`.
 */
export interface ItineraryTripGame extends GameTimestamps {
  /** Kommun codes, in the order they were guessed. */
  guesses: string[];
  /** How many hints were taken, 0–3. */
  hints: number;
  givenUp?: true;
  startedAt: number;
}

/**
 * A finished itinerary, sent whole, live or from its save: its trips payload (never its title)
 * and a game per trip in order. Never its outcome or Standing.
 */
export interface ItineraryItem {
  format: typeof RESULTS_FORMAT;
  kind: "itinerary";
  /** The itinerary link's payload, its `r`: the trips and the graph version, without the title. */
  link: string;
  trips: ItineraryTripGame[];
}

export type ResultItem = DailyTripItem | BackfilledDailyItem | FreePlayTripItem | ItineraryItem;

/** `POST /api/results`. */
export interface ResultsRequest {
  items: ResultItem[];
}

/**
 * What became of one item: `accepted` and counted, `duplicate` (what already counts for the same
 * pool stays) or `rejected` (it can't count, and resending won't change that). The
 * first result counts, so any later one is a `duplicate`, also from another of an account's
 * devices.
 */
export type ResultAnswer = "accepted" | "duplicate" | "rejected";

/** `POST /api/results`: one answer per item, in item order. */
export interface ResultsResponse {
  answers: ResultAnswer[];
}

/** How many rows a leaderboard shows before _Visa alla_. */
export const LEADERBOARD_TOP = 20;

/**
 * One ranked result on a leaderboard. Rows that tie share a rank (1, 2, 2, 4) and are listed in
 * the order the server received them.
 */
export interface LeaderboardRowBase {
  rank: number;
  /** The player's Smeknamn; null for a player without one, shown as _Anonym_. */
  name: string | null;
  /** Whether this is the caller's own result. */
  you: boolean;
  /** Whether the player has an account, whose username only they can have; a Smeknamn may equal it. */
  account: boolean;
}

/** A free-play trip's result as its board ranks it: wins first, then lower score, then time. */
export interface TripLeaderboardRow extends LeaderboardRowBase {
  won: boolean;
  perfect: boolean;
  /** Guesses over the distance, for a win. */
  extra: number | null;
  /** Kommuner still missing, for a loss. */
  away: number | null;
  givenUp: boolean;
  hintsUsed: number;
  timeouts: number;
  score: number;
  /** A tie-breaker win's time in tenths of a second; null for anything else. */
  time: number | null;
}

/**
 * A leaderboard: how many players it ranks, its top `LEADERBOARD_TOP` rows (every row when asked
 * for all), the caller's own row with its rank, wherever it is, or null without one, and the
 * caller's saved Smeknamn.
 *
 * Every board below is also there among the caller and their friends only, ranks and player count
 * included, with `/friends` after its path and before `/all`: a 401 without a signed-in account.
 */
export interface Leaderboard<Row extends LeaderboardRowBase> {
  players: number;
  rows: Row[];
  own: Row | null;
  /**
   * The caller's Smeknamn as saved, whether or not they have a row here; null without a player
   * ID, for an ID the server doesn't know, or for a player without one.
   */
  nickname: string | null;
}

/** `GET /api/boards/trip/<payload>`, with `/all` for every row: a free-play trip link's board. */
export type TripLeaderboard = Leaderboard<TripLeaderboardRow>;

/**
 * A daily trip's result as its board ranks it: by outcome (Perfekt, +0 … +8, then the losses by how
 * many away), then fewer hints, then the one the server received first.
 */
export interface DailyLeaderboardRow extends LeaderboardRowBase {
  won: boolean;
  perfect: boolean;
  /** Guesses over the distance, for a win. */
  extra: number | null;
  /** Kommuner still missing, for a loss. */
  away: number | null;
  hintsUsed: number;
}

/**
 * `GET /api/boards/daily/<number>`, with `/all` for every row: a daily trip's board, backfilled
 * results included.
 */
export type DailyLeaderboard = Leaderboard<DailyLeaderboardRow>;

/** A finished itinerary's result as its board ranks it, by Standing. */
export interface ItineraryLeaderboardRow extends LeaderboardRowBase {
  tripsWon: number;
  /** How many trips the itinerary has. */
  trips: number;
  /** The trips' summed score. */
  score: number;
  /**
   * The tie-breaker trips' summed time in tenths of a second, a lost one counting as 5 minutes;
   * null for an itinerary without a tie-breaker trip.
   */
  tieBreakerTime: number | null;
}

/** `GET /api/boards/itinerary/<payload>`, with `/all` for every row: an itinerary link's board. */
export type ItineraryLeaderboard = Leaderboard<ItineraryLeaderboardRow>;

/**
 * `PUT /api/player/nickname`: saves the caller's Smeknamn, the same on every board, making them a
 * player if the ID is new. It needn't be unique, and may be an account's username. The server cleans the name as `cleanNickname` (`src/engine/nickname.ts`)
 * does and answers with the name as saved. A name against the rules, or a body that isn't this
 * shape, is a 400; a name on the blocklist a 422; a body over `MAX_NICKNAME_BODY_BYTES` a 413.
 * `DELETE /api/player/nickname` clears it, making the player _Anonym_ again: a 204, also for an
 * ID the server doesn't know, which it doesn't store.
 */
export interface NicknameRequest {
  nickname: string;
}

/** `PUT /api/player/nickname`: the Smeknamn as saved, after cleaning. */
export interface NicknameResponse {
  nickname: string;
}

/** A `PUT /api/player/nickname` body larger than this is a 413, refused before it's parsed. */
export const MAX_NICKNAME_BODY_BYTES = 1024;

/**
 * `GET /api/player`: everything the server holds for the caller's ID hash, as stored, for the
 * player to download (_Exportera_). An ID the server doesn't know gets `player: null` and no rows.
 */
export interface PlayerExport {
  player: {
    idHash: string;
    /** UTC calendar dates, YYYY-MM-DD. */
    firstSeen: string;
    lastSeen: string;
    nickname: string | null;
  } | null;
  dailyResults: {
    trip: number;
    scoringVersion: number;
    won: boolean;
    extra: number | null;
    away: number | null;
    perfect: boolean;
    hintsUsed: number;
    backfilled: boolean;
    /** When the server received it, as an ISO 8601 time. */
    receivedAt: string;
  }[];
  tripResults: {
    /** The pool: the trip link's payload. */
    pool: string;
    scoringVersion: number;
    won: boolean;
    extra: number | null;
    away: number | null;
    perfect: boolean;
    givenUp: boolean;
    hintsUsed: number;
    timeouts: number;
    score: number;
    time: number | null;
    receivedAt: string;
  }[];
  itineraryResults: {
    /** The pool: the itinerary link's trips payload, without its title. */
    pool: string;
    scoringVersion: number;
    tripsWon: number;
    trips: number;
    score: number;
    tieBreakerTime: number | null;
    receivedAt: string;
  }[];
}

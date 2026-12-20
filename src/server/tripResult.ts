import type { TripLeaderboardRow } from "../api/contract";
import { latestPlayedTripNumber } from "../daily/tripNumber";
import type { Game, GameReview } from "../engine/game";
import { tripScore } from "../engine/score";
import { tripTime } from "../engine/tripTime";
import { decodeLinkPayload, encodeLinkPayload, type LinkedTrip } from "../freePlay/linkPayload";
import { freePlayRules } from "../freePlay/modeRules";
import { pickedTrip } from "../freePlay/endpoints";
import type { GraphVersion } from "../graph/graphVersion";
import type { D1Database, D1PreparedStatement } from "./d1";
import type { GameData } from "./gameData";
import type { BoardTable } from "./leaderboard";
import type { Player } from "./player";
import { replayGame, type SubmittedGame } from "./replay";
import { SCORING_VERSION } from "./scoringVersion";

/** The least time a tie-breaker win may take per counted guess; a faster one is rejected. */
export const MIN_TIE_BREAKER_MS_PER_GUESS = 500;

/** A free-play trip link, decoded: its pool key and what it pins. */
export type TripLink = { poolKey: string; versionOrdinal: number; trip: LinkedTrip };

/**
 * A trip link's payload, decoded and encoded again as its pool key, so links that spell the same
 * trip differently share a pool. Undefined for a payload that isn't one trip.
 */
export function readTripLink(payload: string): TripLink | undefined {
  const decoded = decodeLinkPayload(payload);
  if (!decoded.ok || decoded.payload.trips.length !== 1) return undefined;
  const { versionOrdinal, trips } = decoded.payload;
  return { poolKey: encodeLinkPayload({ versionOrdinal, trips }), versionOrdinal, trip: trips[0] };
}

/** The derived values a free-play trip result is stored as; the game itself is thrown away. */
export type TripResult = Omit<TripLeaderboardRow, "rank" | "name" | "you"> & { poolKey: string };

/**
 * Replays a free-play trip game on the graph version its link pins, under its mode's rules.
 * Undefined when it can't count: a link that isn't one playable trip, a version not yet out
 * anywhere, timestamps its mode doesn't keep or lacks, a game that couldn't have been played, or
 * a tie-breaker win faster than `MIN_TIE_BREAKER_MS_PER_GUESS` per counted guess.
 */
export async function replayTripGame(
  data: GameData,
  receivedAt: number,
  payload: string,
  game: SubmittedGame,
): Promise<TripResult | undefined> {
  const link = readTripLink(payload);
  if (!link) return undefined;
  const latest = latestPlayedTripNumber(new Date(receivedAt), await data.epoch());
  const graph = await data.pinnedVersion(link.versionOrdinal, latest);
  if (!graph) return undefined;
  const replayed = replayLinkedTrip(graph, link.trip, game, { inItinerary: false });
  if (!replayed) return undefined;
  const { review, won, score, time } = replayed;
  return {
    poolKey: link.poolKey,
    won,
    perfect: review.perfect,
    extra: won ? (review.extra ?? 0) : null,
    away: won ? null : review.away,
    givenUp: review.givenUp,
    hintsUsed: review.hintsUsed,
    timeouts: review.timeouts,
    score,
    time: time ?? null,
  };
}

/** A linked trip's game, replayed: its review, whether it was won, its score and a win's time. */
export type ReplayedTrip = { review: GameReview; won: boolean; score: number; time?: number };

/**
 * Replays one linked trip's game on `graph` under its mode's rules, alone or as a trip of an
 * itinerary (which stamps every trip's start). Undefined when it can't count: ends that aren't a
 * playable trip, timestamps its mode doesn't keep or lacks, a game that couldn't have been
 * played, or a tie-breaker win faster than `MIN_TIE_BREAKER_MS_PER_GUESS` per counted guess.
 */
export function replayLinkedTrip(
  graph: GraphVersion,
  trip: LinkedTrip,
  game: SubmittedGame,
  { inItinerary }: { inItinerary: boolean },
): ReplayedTrip | undefined {
  if (!graph.kommuner.has(trip.start) || !graph.kommuner.has(trip.destination)) return undefined;
  if (!pickedTrip(graph, trip.start, trip.destination)) return undefined;
  if (!keepsModeStamps(trip, game, inItinerary)) return undefined;

  const rules = freePlayRules(trip.mode);
  const review = replayGame(graph, trip, rules, game);
  if (!review) return undefined;
  const won = review.status === "won";
  const played: Game = { trip, rules, guesses: game.guesses, ...stampsOf(game) };
  if (trip.mode.kind === "tie-breaker") {
    // A win has its time and only a win has one; it can't be faster than people type.
    if (won !== (game.wonAt !== undefined)) return undefined;
    const taken = (game.wonAt ?? 0) - (game.startedAt ?? 0);
    if (won && taken < MIN_TIE_BREAKER_MS_PER_GUESS * review.cards.length) return undefined;
  }
  const score = tripScore(review);
  if (score === undefined) return undefined;
  const time = won ? tripTime(played) : undefined;
  return { review, won, score, ...(time !== undefined && { time }) };
}

/**
 * Whether a game carries exactly the timestamps its mode keeps. An itinerary starts every
 * trip's time, so there standard and unlimited trips keep `startedAt` too.
 */
function keepsModeStamps({ mode }: LinkedTrip, game: SubmittedGame, inItinerary: boolean) {
  const has = {
    startedAt: game.startedAt !== undefined,
    wonAt: game.wonAt !== undefined,
    guessedAt: game.guessedAt !== undefined,
    endedAt: game.endedAt !== undefined,
  };
  switch (mode.kind) {
    case "standard":
    case "unlimited":
      return has.startedAt === inItinerary && !has.wonAt && !has.guessedAt && !has.endedAt;
    case "tie-breaker":
      return has.startedAt && !has.guessedAt && !has.endedAt;
    case "timed":
      return has.startedAt && !has.wonAt && has.guessedAt && has.endedAt;
  }
}

const stampsOf = ({ startedAt, wonAt, guessedAt, endedAt, givenUp }: SubmittedGame) => ({
  ...(givenUp && { givenUp: true as const }),
  ...(startedAt !== undefined && { startedAt }),
  ...(wonAt !== undefined && { wonAt }),
  ...(guessedAt !== undefined && { guessedAt }),
  ...(endedAt !== undefined && { endedAt }),
});

/**
 * The insert for a free-play trip result under the current scoring version. It hits the unique
 * key when the player already has one for the link and then does nothing; it returns a row only
 * when it stored one.
 */
export function insertTripResult(
  db: D1Database,
  player: Player,
  result: TripResult,
  receivedAt: number,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO trip_results (pool_key, scoring_version, player_hash, won, extra, away,
         perfect, given_up, hints_used, timeouts, score, time, received_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
       ON CONFLICT DO NOTHING RETURNING pool_key`,
    )
    .bind(
      result.poolKey,
      SCORING_VERSION,
      player.idHash,
      result.won ? 1 : 0,
      result.extra,
      result.away,
      result.perfect ? 1 : 0,
      result.givenUp ? 1 : 0,
      result.hintsUsed,
      result.timeouts,
      result.score,
      result.time,
      receivedAt,
    );
}

/** A free-play trip link's board: wins first, then lower score, then shorter time. */
export const TRIP_BOARD: BoardTable<Omit<TripLeaderboardRow, "rank" | "name" | "you">> = {
  table: "trip_results",
  ranking: [
    { column: "won", direction: "DESC" },
    { column: "score", direction: "ASC" },
    { column: "time", direction: "ASC" },
  ],
  columns: [
    "won",
    "perfect",
    "extra",
    "away",
    "given_up",
    "hints_used",
    "timeouts",
    "score",
    "time",
  ],
  toRow: (record) => ({
    won: record.won === 1,
    perfect: record.perfect === 1,
    extra: record.extra as number | null,
    away: record.away as number | null,
    givenUp: record.given_up === 1,
    hintsUsed: record.hints_used as number,
    timeouts: record.timeouts as number,
    score: record.score as number,
    time: record.time as number | null,
  }),
};

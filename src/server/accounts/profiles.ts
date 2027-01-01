import {
  PROFILE_ITEMS,
  type ProfileItem,
  type ProfileResponse,
  type ProfileStatistics,
  type ProfileTrip,
  type ProfileViewer,
  type ProfileVisibility,
  type Visibility,
} from "../../api/accountContract";
import { tripNumberInSweden } from "../../daily/tripNumber";
import { usernameKey } from "../../engine/usernameKey";
import type { History } from "../../progress/history";
import { deriveStats, type Stats, type TripDistances } from "../../progress/stats";
import type { D1Database } from "../d1";
import type { GameData } from "../gameData";
import { idFor } from "./friends";

const MAX_RECENT_TRIPS = 10;

/** What of a profile a viewer may see: the only place that decides it. */
export function visibleItems(
  visibility: ProfileVisibility | null,
  viewer: ProfileViewer,
): readonly ProfileItem[] {
  if (viewer === "holder") return PROFILE_ITEMS;
  if (visibility === null) return [];
  return PROFILE_ITEMS.filter(
    (item) =>
      visibility[item] === "anyone" || (visibility[item] === "friends" && viewer === "friend"),
  );
}

/**
 * The profile of the account with that username, in any spelling, with only what `viewerId`'s
 * account may see of it, or anyone when undefined. Undefined when no account has the name, also if
 * it is a player's Smeknamn. The history isn't read unless some of it is to be shown.
 */
export async function readProfile(
  db: D1Database,
  gameData: GameData,
  username: string,
  viewerId: string | undefined,
  now: number,
): Promise<ProfileResponse | undefined> {
  const holder = await findHolder(db, username, viewerId);
  if (!holder) return undefined;
  const { accountId, viewer, visibility, requestsOff } = holder;
  const items = visibleItems(visibility, viewer);
  return {
    username: holder.username,
    viewer,
    ...(viewer === "friend" && { friendId: await idFor(viewerId!, accountId) }),
    ...(requestsOff && { requestsOff: true }),
    ...(viewer === "holder" && { visibility }),
    ...(items.length > 0 && (await deriveItems(db, gameData, accountId, items, now))),
  };
}

interface Holder {
  accountId: string;
  username: string;
  viewer: ProfileViewer;
  /** Null when the account hasn't been asked yet. */
  visibility: ProfileVisibility | null;
  /** Whether to tell the viewer that asking to be friends would be refused. */
  requestsOff: boolean;
}

interface HolderRow {
  id: string;
  username: string;
  statistics: Visibility | null;
  recent_trips: Visibility | null;
  friends: number;
  asked: number;
  requested: number;
  accepts: number;
  /** Whether the holder sees a request to the viewer waiting, who may have declined it. */
  awaiting: number;
}

/**
 * Whose profile it is and who the viewer is to them, read in one statement so that the two agree.
 * What each side is told of a friend request is as in `friends.ts`: the sender sees a declined one
 * waiting, and the receiver no longer sees it.
 */
async function findHolder(
  db: D1Database,
  username: string,
  viewerId: string | undefined,
): Promise<Holder | undefined> {
  const row = await db
    .prepare(
      `SELECT accounts.id, players.nickname AS username,
         visibility.statistics, visibility.recent_trips,
         EXISTS (SELECT 1 FROM friendships
           WHERE account_id = accounts.id AND friend_id = ?2) AS friends,
         EXISTS (SELECT 1 FROM friend_requests
           WHERE from_id = accounts.id AND to_id = ?2 AND declined_at IS NULL) AS asked,
         EXISTS (SELECT 1 FROM friend_requests
           WHERE from_id = ?2 AND to_id = accounts.id AND created_at > 0) AS requested,
         accounts.accepts_friend_requests AS accepts,
         EXISTS (SELECT 1 FROM friend_requests
           WHERE from_id = accounts.id AND to_id = ?2 AND created_at > 0) AS awaiting
       FROM accounts JOIN players ON players.id_hash = accounts.player_hash
         LEFT JOIN profile_visibility AS visibility ON visibility.account_id = accounts.id
       WHERE accounts.username_key = ?1`,
    )
    .bind(usernameKey(username), viewerId ?? null)
    .first<HolderRow>();
  if (!row) return undefined;
  const { statistics, recent_trips: recentTrips } = row;
  const viewer = viewerOf(row, viewerId);
  const canOnlyAsk = viewer === "stranger" || viewer === "signed-out";
  return {
    accountId: row.id,
    username: row.username,
    viewer,
    visibility: statistics === null || recentTrips === null ? null : { statistics, recentTrips },
    requestsOff: canOnlyAsk && row.accepts === 0 && row.awaiting === 0,
  };
}

function viewerOf(row: HolderRow, viewerId: string | undefined): ProfileViewer {
  if (viewerId === undefined) return "signed-out";
  if (viewerId === row.id) return "holder";
  if (row.friends === 1) return "friend";
  if (row.asked === 1) return "asked";
  return row.requested === 1 ? "requested" : "stranger";
}

/** The given items and no others, from the trips the account has synced. */
async function deriveItems(
  db: D1Database,
  gameData: GameData,
  accountId: string,
  items: readonly ProfileItem[],
  now: number,
): Promise<Pick<ProfileResponse, ProfileItem>> {
  const [trips, epoch] = await Promise.all([readTrips(db, accountId), gameData.epoch()]);
  const todayInSweden = tripNumberInSweden(new Date(now), epoch);
  // A holder east of Sweden may already have played the next trip.
  const today = trips.reduce((latest, { trip }) => Math.max(latest, trip), todayInSweden);
  const stats = deriveStats(historyOf(trips), today, await lossDistances(gameData, trips));
  const derived: Required<Pick<ProfileResponse, ProfileItem>> = {
    statistics: profileStatistics(stats),
    recentTrips: recentTrips(trips, todayInSweden),
  };
  return Object.fromEntries(items.map((item) => [item, derived[item]]));
}

/** A finished trip as the stats are derived from it: what a profile shows, and its emoji line. */
interface FinishedTrip extends ProfileTrip {
  emojiLine: string;
}

/** The account's finished trips, newest first. A profile never needs the guesses. */
async function readTrips(db: D1Database, accountId: string): Promise<FinishedTrip[]> {
  const { results } = await db
    .prepare(
      `SELECT trip_number AS trip, won, perfect, extra, away, hints_used AS hintsUsed,
         emoji_line AS emojiLine
       FROM history_entries WHERE account_id = ?1 ORDER BY trip_number DESC`,
    )
    .bind(accountId)
    .all<Omit<FinishedTrip, "won" | "perfect"> & { won: number; perfect: number }>();
  return results.map((row) => ({ ...row, won: row.won === 1, perfect: row.perfect === 1 }));
}

const historyOf = (trips: readonly FinishedTrip[]): History =>
  Object.fromEntries(
    trips.map(({ trip, won, extra, perfect, hintsUsed, emojiLine }) => [
      trip,
      { won, extra, perfect, hintsUsed, emojiLine },
    ]),
  );

/** The distances of the lost trips, which place them in the distribution. */
async function lossDistances(
  gameData: GameData,
  trips: readonly FinishedTrip[],
): Promise<TripDistances> {
  const distances: Record<number, number> = {};
  await Promise.all(
    trips
      .filter(({ won }) => !won)
      .map(async ({ trip }) => {
        const distance = await gameData.tripDistance(trip);
        if (distance !== undefined) distances[trip] = distance;
      }),
  );
  return distances;
}

/**
 * The stats, but not which row today's trip is in. Each figure is named, so that a new one isn't
 * shown before someone decides it.
 */
const profileStatistics = (stats: Stats): ProfileStatistics => ({
  played: stats.played,
  winPercent: stats.winPercent,
  perfectPercent: stats.perfectPercent,
  hintFreeWinPercent: stats.hintFreeWinPercent,
  hints: stats.hints,
  last10: stats.last10,
  currentStreak: stats.currentStreak,
  longestStreak: stats.longestStreak,
  distribution: stats.distribution.map(({ label, games, withHints }) => ({
    label,
    games,
    withHints,
  })),
});

/** The latest trips before today's, from `trips` newest first; field by field, as above. */
const recentTrips = (trips: readonly FinishedTrip[], todayInSweden: number): ProfileTrip[] =>
  trips
    .filter(({ trip }) => trip < todayInSweden)
    .slice(0, MAX_RECENT_TRIPS)
    .map(({ trip, won, perfect, extra, away, hintsUsed }) => ({
      trip,
      won,
      perfect,
      extra,
      away,
      hintsUsed,
    }));

import {
  type ProfileItem,
  type ProfileVisibility,
  VISIBILITIES,
  type Visibility,
} from "../../api/accountContract";
import type { D1Database, D1PreparedStatement } from "../d1";

/*
 * Who may see each item on an account's profile. An account without a row hasn't been asked, so
 * nothing on its profile is shown to anybody else.
 */

const COLUMNS: Record<ProfileItem, string> = {
  streak: "streak",
  statistics: "statistics",
  recentTrips: "recent_trips",
};

export const isVisibility = (value: unknown): value is Visibility =>
  VISIBILITIES.some((visibility) => visibility === value);

/** The account's row, for `visibilityFrom`; none when it hasn't been asked. */
export const profileChoices = (db: D1Database, accountId: string): D1PreparedStatement =>
  db.prepare("SELECT * FROM profile_visibility WHERE account_id = ?1").bind(accountId);

export function visibilityFrom(row: Record<string, unknown>): ProfileVisibility {
  const of = (item: ProfileItem) => row[COLUMNS[item]] as Visibility;
  return { streak: of("streak"), statistics: of("statistics"), recentTrips: of("recentTrips") };
}

/**
 * Shows the whole profile of an account being created to its friends. It fails when the account
 * isn't there, and with it the transaction it is part of.
 */
export const showToFriendsFromStart = (
  db: D1Database,
  accountId: string,
  now: number,
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO profile_visibility (account_id, streak, statistics, recent_trips, answered_at)
       VALUES (?1, 'friends', 'friends', 'friends', ?2)`,
    )
    .bind(accountId, now);

/**
 * Answers the question for an account that hasn't yet, and gives what then applies: the first
 * answer stays, so that a device showing an old page can't open what another closed. Undefined when
 * the account is gone.
 */
export async function answerProfileQuestion(
  db: D1Database,
  accountId: string,
  show: boolean,
  now: number,
): Promise<ProfileVisibility | undefined> {
  const [, stored] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `INSERT INTO profile_visibility (account_id, streak, statistics, recent_trips, answered_at)
         SELECT id, ?2, ?2, ?2, ?3 FROM accounts WHERE id = ?1
         ON CONFLICT DO NOTHING`,
      )
      .bind(accountId, show ? "friends" : "nobody", now),
    profileChoices(db, accountId),
  ]);
  const row = stored!.results[0];
  return row && visibilityFrom(row);
}

/**
 * Changes one item and gives all of them. The others are left as they are stored, whatever the
 * device last saw. Undefined when the account hasn't been asked.
 */
export async function setItemVisibility(
  db: D1Database,
  accountId: string,
  item: ProfileItem,
  visibility: Visibility,
): Promise<ProfileVisibility | undefined> {
  const row = await db
    .prepare(
      `UPDATE profile_visibility SET ${COLUMNS[item]} = ?2 WHERE account_id = ?1 RETURNING *`,
    )
    .bind(accountId, visibility)
    .first<Record<string, unknown>>();
  return row ? visibilityFrom(row) : undefined;
}

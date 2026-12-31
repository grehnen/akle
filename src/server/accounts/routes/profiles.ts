import type { ProfileResponse } from "../../../api/accountContract";
import { NICKNAME_MAX_CODE_UNITS } from "../../../engine/nickname";
import { emptyAnswer, json } from "../../http";
import type { GameContext } from "../../requestContext";
import type { Route } from "../../route";
import { readProfile } from "../profiles";

/** A code unit of a name takes at most three bytes in UTF-8, each written `%XX` in a path. */
const LONGEST_ENCODED_USERNAME = NICKNAME_MAX_CODE_UNITS * 9;

/**
 * `GET /api/profiles/<username>`. The answer depends on who asks and must follow a changed setting
 * or an ended friendship at once, so it relies on `json` and `emptyAnswer` never being cached.
 */
async function showProfile(
  { db, gameData, player, receivedAt }: GameContext,
  [encoded]: string[],
): Promise<Response> {
  const username = decoded(encoded!);
  const profile =
    username === undefined
      ? undefined
      : await readProfile(db, gameData, username, player?.accountId, receivedAt);
  return profile ? json(profile satisfies ProfileResponse) : emptyAnswer(404);
}

/** Undefined for a malformed encoding, which is no name's. */
function decoded(encoded: string): string | undefined {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

export const profilesRoutes: Route[] = [
  {
    method: "GET",
    path: new RegExp(`^/api/profiles/([^/]{1,${LONGEST_ENCODED_USERNAME}})$`),
    access: "game",
    handle: showProfile,
  },
];

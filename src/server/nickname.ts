import { MAX_NICKNAME_BODY_BYTES, type NicknameResponse } from "../api/contract";
import { cleanNickname } from "../engine/nickname";
import { emptyAnswer, json, parseJsonBody, readBody } from "./http";
import { isBlockedNickname } from "./nicknameBlocklist";
import { calendarDay, insertPlayerWithNickname } from "./player";
import type { GameContext } from "./requestContext";

/**
 * `PUT /api/player/nickname`: cleans the name and saves it on the player's row, creating the row,
 * seen today, for an ID the server doesn't know yet. Every board reads names from that row, so a
 * change renames all the player's rows at once. An account's username isn't refused: the boards mark
 * which rows are an account's.
 */
export async function saveNickname({ request, db, player, receivedAt }: GameContext) {
  if (!player) return emptyAnswer(400);
  const body = await readBody(request, MAX_NICKNAME_BODY_BYTES);
  if (body === undefined) return emptyAnswer(413);
  const typed = parseNickname(body);
  if (typed === undefined) return emptyAnswer(400);
  const cleaned = cleanNickname(typed);
  if (cleaned.kind === "invalid") return emptyAnswer(400);
  if (isBlockedNickname(cleaned.nickname)) return emptyAnswer(422);

  const today = calendarDay(receivedAt);
  const saved = await insertPlayerWithNickname(db, player, today, cleaned.nickname).first();
  // The ID was merged into an account just now.
  if (!saved) return emptyAnswer(401);
  return json({ nickname: cleaned.nickname } satisfies NicknameResponse);
}

/**
 * `DELETE /api/player/nickname`: clears the name, so the player is _Anonym_ on every board. An ID
 * the server doesn't know stays unknown.
 */
export async function clearNickname({ db, player }: GameContext) {
  if (!player) return emptyAnswer(400);
  await db
    .prepare("UPDATE players SET nickname = NULL WHERE id_hash = ?1")
    .bind(player.idHash)
    .run();
  return emptyAnswer(204);
}

/** The `nickname` of a `{"nickname": "..."}` body, or undefined for any other body. */
function parseNickname(body: string): string | undefined {
  const nickname = (parseJsonBody(body) as { nickname?: unknown } | null | undefined)?.nickname;
  return typeof nickname === "string" ? nickname : undefined;
}

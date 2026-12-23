import { type DeviceRequest, MAX_ACCOUNT_BODY_BYTES } from "../../../api/accountContract";
import { PLAYER_ID_HEADER } from "../../../api/contract";
import { emptyAnswer, readJsonObject } from "../../http";
import { type Player, playerFromHeader } from "../../player";
import type { SessionContext } from "../../requestContext";
import type { Route } from "../../route";
import { mergePlayer } from "../mergePlayers";

export const deviceRoutes: Route[] = [
  {
    method: "POST",
    path: /^\/api\/account\/device$/,
    access: "session",
    needsAccountHeader: true,
    handle: mergeDevice,
  },
];

/** `POST /api/account/device`: merges the player this device was before it signed in, if any. */
async function mergeDevice({ request, db, session }: SessionContext): Promise<Response> {
  const read = await readJsonObject(request, MAX_ACCOUNT_BODY_BYTES);
  if ("refusal" in read) return read.refusal;
  const { playerId } = read.body as { [Key in keyof DeviceRequest]: unknown };
  if (playerId === undefined) return emptyAnswer(204);
  const player = await playerWithId(playerId);
  if (!player) return emptyAnswer(400);
  const merged = await mergePlayer(db, player, session.accountId);
  return emptyAnswer(merged ? 204 : 409);
}

/** The player an ID stands for, read just as the header that carries it on the game's routes. */
async function playerWithId(playerId: unknown): Promise<Player | undefined> {
  if (typeof playerId !== "string" || !/^[\w-]+$/.test(playerId)) return undefined;
  const headers = { [PLAYER_ID_HEADER]: playerId };
  const found = await playerFromHeader(new Request("https://akle.invalid", { headers }));
  return found.kind === "player" ? found.player : undefined;
}

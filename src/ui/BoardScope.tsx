import { type KeyValueStorage, readJson, writeJson } from "../progress/storage";
import { AppLink } from "./AppLink";
import { FRIENDS_PATH } from "./paths";
import { ViewSwitch } from "./ViewSwitch";
import "./BoardScope.css";

/** Whom an account's Topplista ranks: every player, or the player and their friends. */
export type BoardScope = "all" | "friends";

/** Why a board among friends shows nobody but the player. */
export type NoFriendsShown = "no-friends" | "none-played";

const BOARD_SCOPE_KEY = "akle:board-scope";

/** The choice kept on the device, the same for every board; Alla until one is made. */
export const readBoardScope = (storage: KeyValueStorage): BoardScope =>
  readJson(storage, BOARD_SCOPE_KEY) === "friends" ? "friends" : "all";

export const keepBoardScope = (storage: KeyValueStorage, scope: BoardScope): void =>
  void writeJson(storage, BOARD_SCOPE_KEY, scope);

const SCOPES = [
  { view: "all", name: "Alla" },
  { view: "friends", name: "Vänner" },
] as const;

/** How many players a board ranks. */
export const PlayerCount = ({ players }: { players: number }) => (
  <p className="leaderboard-players">{players.toLocaleString("sv-SE")} spelare</p>
);

/**
 * Above an account's Topplista: how many it ranks beside Alla / Vänner, and why Vänner has nobody
 * to show, if so.
 */
export function BoardScopeSwitch({
  scope,
  onChoose,
  players,
  noFriendsShown,
}: {
  scope: BoardScope;
  onChoose: (scope: BoardScope) => void;
  /** None until the board has loaded. */
  players?: number;
  noFriendsShown?: NoFriendsShown;
}) {
  return (
    <div className="board-scope">
      <div className="board-scope-row">
        {players !== undefined && noFriendsShown !== "no-friends" && (
          <PlayerCount players={players} />
        )}
        <ViewSwitch label="Visa topplista för" views={SCOPES} chosen={scope} onChoose={onChoose} />
      </div>
      {/* Always there, as screen readers announce only what changes inside a status. */}
      <p role="status" className="leaderboard-note">
        {noFriendsShown === "no-friends" && (
          <>
            Du har inga vänner här än. <AppLink href={FRIENDS_PATH}>Lägg till vänner</AppLink>
          </>
        )}
        {noFriendsShown === "none-played" && "Ingen av dina vänner har spelat den här än."}
      </p>
    </div>
  );
}

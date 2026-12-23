import { type KeyValueStorage, readJson, writeJson } from "../progress/storage";
import { AppLink } from "./AppLink";
import { ACCOUNT_PATH } from "./SignedOutNote";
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

/** Above an account's Topplista: Alla / Vänner, and why Vänner has nobody to show, if so. */
export function BoardScopeSwitch({
  scope,
  onChoose,
  noFriendsShown,
}: {
  scope: BoardScope;
  onChoose: (scope: BoardScope) => void;
  noFriendsShown?: NoFriendsShown;
}) {
  return (
    <div className="board-scope">
      <ViewSwitch label="Visa topplista för" views={SCOPES} chosen={scope} onChoose={onChoose} />
      {/* Always there, as screen readers announce only what changes inside a status. */}
      <p role="status" className="leaderboard-note">
        {noFriendsShown === "no-friends" && (
          <>
            Du har inga vänner här än. <AppLink href={ACCOUNT_PATH}>Lägg till vänner</AppLink>
          </>
        )}
        {noFriendsShown === "none-played" && "Ingen av dina vänner har spelat den här än."}
      </p>
    </div>
  );
}

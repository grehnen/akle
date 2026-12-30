import { type ReactNode, useCallback, useState } from "react";
import type { Leaderboard as Board, LeaderboardRowBase } from "../api/contract";
import { loadFriends } from "../accounts/accountClient";
import {
  type ApiFetch,
  type ApiReply,
  type BoardOptions,
  clearNickname,
  saveNickname,
} from "../globalStats/apiClient";
import { accountIdOf, type Caller } from "../globalStats/caller";
import type { SendStatus } from "../globalStats/sentMarker";
import {
  type BoardScope,
  BoardScopeSwitch,
  keepBoardScope,
  type NoFriendsShown,
  PlayerCount,
  readBoardScope,
} from "./BoardScope";
import { boardName } from "./boardName";
import { JoinCard } from "./JoinCard";
import {
  type JoinedTabState,
  OWN_RESULT_NOTES,
  type OwnResultNote,
  useJoinedLoad,
} from "./joinedTab";
import type { GlobalStatsSession } from "./useGlobalStatsSession";
import { NicknameField, UsernameLine } from "./NicknameField";
import { SignedOutNote } from "./SignedOutNote";
import { Tooltip } from "./Tooltip";
import "./Leaderboard.css";

/** A board as its Topplista shows it. */
export type ShownBoard<Row extends LeaderboardRowBase> = {
  board: Board<Row>;
  /** Whether its rows are all of them. */
  all: boolean;
  /** Whether it is a board among friends, where everyone has an account and none is marked. */
  friends?: boolean;
  /** Set for a board among friends that has no friend on it. */
  noFriendsShown?: NoFriendsShown;
};

/** Loads a board; the same for every kind of play. */
export type LoadBoard<Row extends LeaderboardRowBase> = (
  fetch: ApiFetch,
  caller: Caller | undefined,
  boardKey: string,
  options: BoardOptions,
) => Promise<ApiReply<Board<Row>>>;

type LeaderboardPanelProps<Row extends LeaderboardRowBase> = {
  /** The section's class, such as `trip-leaderboard`. */
  className: string;
  loadBoard: LoadBoard<Row>;
  /** What the board is kept by: its link's payload, or a daily trip's number. */
  boardKey: string;
  /** The result _Försök igen_ sends if it's still unsent; the one on screen by default. */
  resultKey?: string;
  session: GlobalStatsSession;
  /** Where the result on screen stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  /** Whether the counted row is the result on the device, else a note says the first counts. */
  isDeviceResult: (own: Row) => boolean;
  /** The cells after a row's rank and name, such as its outcome, time and score. */
  renderCells: (row: Row) => ReactNode;
  /** Said when the player's own result counts in the pool but isn't on the board. */
  unrankedNote?: string;
};

/**
 * A pool's Topplista, as every kind of play shares it: the board loads each time
 * the view opens, and again once the result on screen is answered, here or by a sweep, on
 * _Försök igen_, or once the Smeknamn is saved or cleared, so its rows show the new name.
 * An account chooses between Alla and Vänner, which the device keeps for every board.
 */
export function LeaderboardPanel<Row extends LeaderboardRowBase>({
  className,
  loadBoard,
  boardKey,
  resultKey,
  session,
  status,
  isDeviceResult,
  unrankedNote,
  renderCells,
}: LeaderboardPanelProps<Row>) {
  const { fetch, caller, signIn, storage, sending, onJoin, onRetry } = session;
  const accountId = accountIdOf(caller);
  const [attempt, setAttempt] = useState(0);
  const [all, setAll] = useState(false);
  const [scope, setScope] = useState(() => readBoardScope(storage));
  const friends = accountId !== undefined && scope === "friends";
  const [nicknameChanges, setNicknameChanges] = useState(0);
  const load = useCallback(async (): Promise<ApiReply<ShownBoard<Row>>> => {
    const reply = await loadBoard(fetch, caller, boardKey, { all, friends });
    if (reply.kind !== "ok") return reply;
    const board = reply.value;
    if (!friends || board.players > (board.own ? 1 : 0)) {
      return { kind: "ok", value: { board, all, friends } };
    }
    // The board can't tell having no friends from none of them having played.
    const known = await loadFriends(fetch, accountId);
    if (known.kind !== "ok") return known;
    const noFriendsShown = known.value.friends.length === 0 ? "no-friends" : "none-played";
    return { kind: "ok", value: { board, all, friends, noFriendsShown } };
  }, [loadBoard, fetch, caller, accountId, boardKey, all, friends]);
  // A Smeknamn change refreshes the board in place, so its line keeps focus where it was.
  const state = useJoinedLoad(load, {
    caller,
    signIn,
    sending,
    reload: `${status}:${attempt}`,
    refresh: nicknameChanges,
  });
  const own = state.kind === "loaded" ? state.loaded.board.own : null;
  const chooseScope = (chosen: BoardScope) => {
    keepBoardScope(storage, chosen);
    setScope(chosen);
    setAll(false);
  };
  return (
    <section className={className} aria-label="Topplista">
      {accountId !== undefined && (
        <BoardScopeSwitch
          scope={scope}
          onChoose={chooseScope}
          players={state.kind === "loaded" ? state.loaded.board.players : undefined}
          noFriendsShown={state.kind === "loaded" ? state.loaded.noFriendsShown : undefined}
        />
      )}
      <LeaderboardTab
        state={state}
        countedAbove={accountId !== undefined}
        ownResult={status === "counted" ? undefined : status}
        firstResultCounted={own !== null && !isDeviceResult(own)}
        unrankedNote={status === "counted" && own === null ? unrankedNote : undefined}
        onJoin={onJoin}
        onRetry={() => {
          onRetry(resultKey);
          setAttempt((count) => count + 1);
        }}
        onShowAll={() => setAll(true)}
        renderCells={renderCells}
        renderNickname={(nickname) =>
          caller &&
          (accountId !== undefined ? (
            <UsernameLine username={nickname} />
          ) : (
            <NicknameField
              nickname={nickname}
              onSave={(name) => saveNickname(fetch, caller, name)}
              onClear={() => clearNickname(fetch, caller)}
              onChanged={() => setNicknameChanges((count) => count + 1)}
            />
          ))
        }
      />
    </section>
  );
}

type LeaderboardTabProps<Row extends LeaderboardRowBase> = {
  state: JoinedTabState<ShownBoard<Row>>;
  /** Whether how many players it ranks is said above it already, beside Alla / Vänner. */
  countedAbove?: boolean;
  /** Set when the player's own result isn't counted (yet): the board shows without _Du_. */
  ownResult?: OwnResultNote;
  /** Set when the counted result isn't the one on the device: a note says the first counts. */
  firstResultCounted?: boolean;
  /** Set when the player's own result counts in the pool but isn't on the board. */
  unrankedNote?: string;
  onJoin: () => void;
  onRetry: () => void;
  onShowAll: () => void;
  /** The cells after a row's rank and name, such as its outcome, time and score. */
  renderCells: (row: Row) => ReactNode;
  /** Below a loaded board: who the player shows as, given their saved Smeknamn or null. */
  renderNickname?: (nickname: string | null) => ReactNode;
};

/**
 * A Topplista: the _Gå med_ card until the player joins, then N spelare, the top rows and
 * the player's own row below them when it ranks lower, with _Visa alla_ for every row, and the
 * player's Smeknamn line.
 */
export function LeaderboardTab<Row extends LeaderboardRowBase>({
  state,
  countedAbove = false,
  ownResult,
  firstResultCounted,
  unrankedNote,
  onJoin,
  onRetry,
  onShowAll,
  renderCells,
  renderNickname,
}: LeaderboardTabProps<Row>) {
  switch (state.kind) {
    case "not-joined":
      return <JoinCard teaser="leaderboard" onJoin={onJoin} />;
    case "loading":
      return <p className="leaderboard-note">Laddar topplistan…</p>;
    case "signed-out":
      return <SignedOutNote className="leaderboard-note" />;
    case "unavailable":
      return (
        <div role="alert" className="leaderboard-unavailable">
          <p className="leaderboard-note">Topplista kan inte visas just nu</p>
          <button type="button" className="leaderboard-retry" onClick={onRetry}>
            Försök igen
          </button>
        </div>
      );
    case "loaded": {
      const { board, all, friends, noFriendsShown } = state.loaded;
      return (
        <div className="leaderboard">
          {noFriendsShown !== "no-friends" && (
            <>
              {!countedAbove && <PlayerCount players={board.players} />}
              <LeaderboardRows
                board={board}
                hideYou={ownResult !== undefined}
                hideAccounts={friends}
                renderCells={renderCells}
              />
            </>
          )}
          {!all && board.players > board.rows.length && (
            <button type="button" className="leaderboard-all" onClick={onShowAll}>
              Visa alla {board.players.toLocaleString("sv-SE")}
            </button>
          )}
          {ownResult && <p className="leaderboard-note">{OWN_RESULT_NOTES[ownResult]}</p>}
          {!ownResult && firstResultCounted && noFriendsShown !== "no-friends" && (
            <p className="leaderboard-note">Topplistan räknar ditt första resultat</p>
          )}
          {unrankedNote && <p className="leaderboard-note">{unrankedNote}</p>}
          {renderNickname?.(board.nickname)}
        </div>
      );
    }
  }
}

/**
 * A board's rows in rank order, one line each, then the player's own row with its rank when it
 * isn't among them. `hideYou` leaves the player's row unmarked and unrepeated, `hideAccounts`
 * the names of accounts.
 */
export function LeaderboardRows<Row extends LeaderboardRowBase>({
  board,
  hideYou = false,
  hideAccounts = false,
  renderCells,
}: {
  board: Board<Row>;
  hideYou?: boolean;
  hideAccounts?: boolean;
  renderCells: (row: Row) => ReactNode;
}) {
  const ownBelow = !hideYou && board.own && !board.rows.some((row) => row.you) ? board.own : null;
  return (
    <ol className="leaderboard-rows" aria-label="Topplista">
      {board.rows.map((row, index) => (
        <LeaderboardRow
          // oxlint-disable-next-line react/no-array-index-key -- rows have no identity but their place.
          key={index}
          row={row}
          you={row.you && !hideYou}
          account={row.account && !hideAccounts}
          renderCells={renderCells}
        />
      ))}
      {ownBelow && (
        <>
          <li className="leaderboard-gap" aria-hidden="true">
            ⋮
          </li>
          <LeaderboardRow
            row={ownBelow}
            you
            account={ownBelow.account && !hideAccounts}
            renderCells={renderCells}
          />
        </>
      )}
    </ol>
  );
}

function LeaderboardRow<Row extends LeaderboardRowBase>({
  row,
  you,
  account,
  renderCells,
}: {
  row: Row;
  you: boolean;
  /** Marks the name as an account's, which someone else's Smeknamn may equal. */
  account: boolean;
  renderCells: (row: Row) => ReactNode;
}) {
  const name = boardName(row.name);
  return (
    <li className="leaderboard-row" aria-current={you ? "true" : undefined}>
      <span className="leaderboard-rank">{row.rank}</span>
      <span className="leaderboard-name">
        {account ? (
          <span className="leaderboard-account">
            <Tooltip text="Har konto">{name}</Tooltip>
          </span>
        ) : (
          <span className="leaderboard-name-text" title={name}>
            {name}
          </span>
        )}
        {you && <span className="leaderboard-you">Du</span>}
      </span>
      {renderCells(row)}
    </li>
  );
}

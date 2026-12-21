import { type ReactNode, useCallback, useState } from "react";
import type { Leaderboard as Board, LeaderboardRowBase } from "../api/contract";
import {
  type ApiFetch,
  type ApiReply,
  clearNickname,
  saveNickname,
} from "../globalStats/apiClient";
import type { SendStatus } from "../globalStats/sentMarker";
import { boardName } from "./boardName";
import { JoinCard } from "./JoinCard";
import {
  type JoinedTabState,
  OWN_RESULT_NOTES,
  type OwnResultNote,
  useJoinedLoad,
} from "./joinedTab";
import type { GlobalStatsSession } from "./useGlobalStatsSession";
import { NicknameField } from "./NicknameField";
import "./Leaderboard.css";

/** A board as its Topplista tab shows it: its rows, and whether they're all of them. */
export type ShownBoard<Row extends LeaderboardRowBase> = { board: Board<Row>; all: boolean };

/** Loads a link's board, every row when `all`; the same for free-play trips and itineraries. */
export type LoadBoard<Row extends LeaderboardRowBase> = (
  fetch: ApiFetch,
  playerId: string | undefined,
  linkPayload: string,
  options: { all: boolean },
) => Promise<ApiReply<Board<Row>>>;

type LeaderboardPanelProps<Row extends LeaderboardRowBase> = {
  /** The section's class, such as `trip-leaderboard`. */
  className: string;
  loadBoard: LoadBoard<Row>;
  /** The link's payload, which its board is kept by. */
  linkPayload: string;
  session: GlobalStatsSession;
  /** Where the result on screen stands with the server; none while it has no save. */
  status: SendStatus | undefined;
  /** Whether the result holds more guesses than the server ranks, so it can never count. */
  overCap?: boolean;
  /** Whether the counted row is the result on the device, else a note says the first counts. */
  isDeviceResult: (own: Row) => boolean;
  /** The cells after a row's rank and name, such as its outcome, time and score. */
  renderCells: (row: Row) => ReactNode;
};

/**
 * A link's Topplista tab, as free-play trips and itineraries share it: the board loads each time
 * the tab opens, and again once the result on screen is answered, here or by a sweep, on
 * _Försök igen_, or once the Smeknamn is saved or cleared, so its rows show the new name.
 */
export function LeaderboardPanel<Row extends LeaderboardRowBase>({
  className,
  loadBoard,
  linkPayload,
  session,
  status,
  overCap = false,
  isDeviceResult,
  renderCells,
}: LeaderboardPanelProps<Row>) {
  const { fetch, playerId, sending, earlierResults, onJoin, onRetry } = session;
  const [attempt, setAttempt] = useState(0);
  const [all, setAll] = useState(false);
  const [nicknameChanges, setNicknameChanges] = useState(0);
  const load = useCallback(async (): Promise<ApiReply<ShownBoard<Row>>> => {
    const reply = await loadBoard(fetch, playerId, linkPayload, { all });
    return reply.kind === "ok" ? { kind: "ok", value: { board: reply.value, all } } : reply;
  }, [loadBoard, fetch, playerId, linkPayload, all]);
  // A Smeknamn change refreshes the board in place, so its line keeps focus where it was.
  const state = useJoinedLoad(load, {
    playerId,
    sending,
    reload: `${status}:${attempt}`,
    refresh: nicknameChanges,
  });
  const own = state.kind === "loaded" ? state.loaded.board.own : null;
  return (
    <section className={className} aria-label="Topplista">
      <LeaderboardTab
        state={state}
        ownResult={ownResultNote(status, overCap)}
        firstResultCounted={own !== null && !isDeviceResult(own)}
        earlierResults={earlierResults}
        onJoin={onJoin}
        onRetry={() => {
          onRetry();
          setAttempt((count) => count + 1);
        }}
        onShowAll={() => setAll(true)}
        renderCells={renderCells}
        renderNickname={(nickname) =>
          playerId && (
            <NicknameField
              nickname={nickname}
              onSave={(name) => saveNickname(fetch, playerId, name)}
              onClear={() => clearNickname(fetch, playerId)}
              onChanged={() => setNicknameChanges((count) => count + 1)}
            />
          )
        }
      />
    </section>
  );
}

function ownResultNote(
  status: SendStatus | undefined,
  overCap: boolean,
): OwnResultNote | undefined {
  if (status === "counted") return undefined;
  return overCap ? "too-many-guesses" : status;
}

type LeaderboardTabProps<Row extends LeaderboardRowBase> = {
  state: JoinedTabState<ShownBoard<Row>>;
  /** Set when the player's own result isn't counted (yet): the board shows without _Du_. */
  ownResult?: OwnResultNote;
  /** Set when the counted result isn't the one on the device: a note says the first counts. */
  firstResultCounted?: boolean;
  earlierResults?: number;
  onJoin: () => void;
  onRetry: () => void;
  onShowAll: () => void;
  /** The cells after a row's rank and name, such as its outcome, time and score. */
  renderCells: (row: Row) => ReactNode;
  /** Below a loaded board: who the player shows as, given their saved Smeknamn or null. */
  renderNickname?: (nickname: string | null) => ReactNode;
};

/**
 * A Topplista tab: the _Gå med_ card until the player joins, then N spelare, the top rows and
 * the player's own row below them when it ranks lower, with _Visa alla_ for every row, and the
 * player's Smeknamn line.
 */
export function LeaderboardTab<Row extends LeaderboardRowBase>({
  state,
  ownResult,
  firstResultCounted = false,
  earlierResults,
  onJoin,
  onRetry,
  onShowAll,
  renderCells,
  renderNickname,
}: LeaderboardTabProps<Row>) {
  switch (state.kind) {
    case "not-joined":
      return <JoinCard shows="Topplistan" earlierResults={earlierResults} onJoin={onJoin} />;
    case "loading":
      return <p className="leaderboard-note">Laddar topplistan…</p>;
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
      const { board, all } = state.loaded;
      return (
        <div className="leaderboard">
          <p className="leaderboard-players">{board.players.toLocaleString("sv-SE")} spelare</p>
          <LeaderboardRows
            board={board}
            hideYou={ownResult !== undefined}
            renderCells={renderCells}
          />
          {!all && board.players > board.rows.length && (
            <button type="button" className="leaderboard-all" onClick={onShowAll}>
              Visa alla {board.players.toLocaleString("sv-SE")}
            </button>
          )}
          {ownResult && <p className="leaderboard-note">{OWN_RESULT_NOTES[ownResult]}</p>}
          {!ownResult && firstResultCounted && (
            <p className="leaderboard-note">Topplistan räknar ditt första resultat</p>
          )}
          {renderNickname?.(board.nickname)}
        </div>
      );
    }
  }
}

/**
 * A board's rows in rank order, one line each, then the player's own row with its rank when it
 * isn't among them. `hideYou` leaves the player's row unmarked and unrepeated.
 */
export function LeaderboardRows<Row extends LeaderboardRowBase>({
  board,
  hideYou = false,
  renderCells,
}: {
  board: Board<Row>;
  hideYou?: boolean;
  renderCells: (row: Row) => ReactNode;
}) {
  const ownBelow = !hideYou && board.own && !board.rows.some((row) => row.you) ? board.own : null;
  return (
    <ol className="leaderboard-rows" aria-label="Topplista">
      {board.rows.map((row, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- rows have no identity but their place.
        <LeaderboardRow key={index} row={row} you={row.you && !hideYou} renderCells={renderCells} />
      ))}
      {ownBelow && (
        <>
          <li className="leaderboard-gap" aria-hidden="true">
            ⋮
          </li>
          <LeaderboardRow row={ownBelow} you renderCells={renderCells} />
        </>
      )}
    </ol>
  );
}

function LeaderboardRow<Row extends LeaderboardRowBase>({
  row,
  you,
  renderCells,
}: {
  row: Row;
  you: boolean;
  renderCells: (row: Row) => ReactNode;
}) {
  const name = boardName(row.name);
  return (
    <li className="leaderboard-row" aria-current={you ? "true" : undefined}>
      <span className="leaderboard-rank">{row.rank}</span>
      <span className="leaderboard-name">
        <span className="leaderboard-name-text" title={name}>
          {name}
        </span>
        {you && <span className="leaderboard-you">Du</span>}
      </span>
      {renderCells(row)}
    </li>
  );
}

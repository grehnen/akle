import { type ReactNode, useEffect, useState } from "react";
import type { Leaderboard as Board, LeaderboardRowBase } from "../api/contract";
import type { ApiReply } from "../globalStats/apiClient";
import { JoinCard } from "./JoinCard";
import "./Leaderboard.css";

/** What a Topplista tab shows: the same states as Global statistik. */
export type LeaderboardTabState<Row extends LeaderboardRowBase> =
  | { kind: "not-joined" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "board"; board: Board<Row>; all: boolean };

/**
 * Why the player's own row isn't marked: their result is still unsent, can't count, or (an
 * itinerary) holds too many guesses for the server to rank.
 */
export type OwnBoardResult = "unsent" | "not-counted" | "too-many-guesses";

/** A name as a board shows it: the Smeknamn, or _Anonym_ without one. */
export const boardName = (name: string | null) => name ?? "Anonym";

/**
 * Loads a board each time its inputs change (boards are never kept for offline viewing): only
 * for a joined player, once their own result's send has settled. `reload` changes to load again,
 * as when the player's own result is answered or on _Försök igen_. `showAll` loads every row.
 */
export function useLeaderboard<Row extends LeaderboardRowBase>(
  load: (all: boolean) => Promise<ApiReply<Board<Row>>>,
  {
    playerId,
    sending,
    reload,
  }: { playerId: string | undefined; sending: Promise<unknown> | undefined; reload: string },
): { state: LeaderboardTabState<Row>; showAll: () => void } {
  const [all, setAll] = useState(false);
  const [loaded, setLoaded] = useState<{ key: unknown[]; state: LeaderboardTabState<Row> }>();
  const key = [load, playerId, sending, reload, all];
  useEffect(() => {
    if (!playerId) return;
    let current = true;
    const run = async () => {
      await sending;
      const reply = await load(all);
      if (!current) return;
      const state: LeaderboardTabState<Row> =
        reply.kind === "ok" ? { kind: "board", board: reply.value, all } : { kind: "unavailable" };
      setLoaded({ key: [load, playerId, sending, reload, all], state });
    };
    void run();
    return () => {
      current = false;
    };
  }, [load, playerId, sending, reload, all]);
  const showAll = () => setAll(true);
  if (!playerId) return { state: { kind: "not-joined" }, showAll };
  const fresh = loaded && loaded.key.every((part, index) => part === key[index]);
  return { state: fresh ? loaded.state : { kind: "loading" }, showAll };
}

type LeaderboardTabProps<Row extends LeaderboardRowBase> = {
  state: LeaderboardTabState<Row>;
  /** Set when the player's own result isn't counted (yet): the board shows without _Du_. */
  ownResult?: OwnBoardResult;
  /** Set when the counted result isn't the one on the device: a note says the first counts. */
  firstResultCounted?: boolean;
  earlierResults?: number;
  onJoin: () => void;
  onRetry: () => void;
  onShowAll: () => void;
  /** The cells after a row's rank and name, such as its outcome, time and score. */
  renderCells: (row: Row) => ReactNode;
};

/**
 * A Topplista tab: the _Gå med_ card until the player joins, then N spelare, the top rows and
 * the player's own row below them when it ranks lower, with _Visa alla_ for every row.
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
    case "board": {
      const { board, all } = state;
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
        </div>
      );
    }
  }
}

const OWN_RESULT_NOTES: Record<OwnBoardResult, string> = {
  unsent: "Ditt resultat skickas när du är uppkopplad igen",
  "not-counted": "Ditt resultat kunde inte räknas",
  "too-many-guesses": "För många gissningar för topplistan",
};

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

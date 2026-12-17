/**
 * PROTOTYPE (throwaway, #219): where free-play and itinerary leaderboards (Topplista) appear.
 * Four placements, switched with `?variant=A|B|C|D` and the floating bar; every board is stubbed.
 *
 * A  Topplista-flik: a Topplista tab in the free-play result view, a Sammanfattning / Topplista
 *    tab pair in the itinerary summary. Reached only once the trip or itinerary is finished.
 * B  Sektion: the board as a section of its own, under the result's tabs (free play) and under
 *    the totals (itinerary). Only once finished.
 * C  Inline topp 3: the top 3 and your row in the result header and the summary's headline, Visa
 *    alla opening the whole board in a modal. Only once finished.
 * D  Egen sida per länk: a page per link (the link plus `&topplista=1`), linked from the result and the summary,
 *    and also before playing: from the trip's label (on its Starta gate and board) and from the
 *    itinerary's intro.
 */
import { createContext, type ReactNode, use, useState } from "react";
import type { ModeKind, ModeSetting } from "../../../freePlay/linkPayload";
import { Modal } from "../../Modal";
import { MODE_NAMES, scoreText, timeText, tripsWonText } from "../../messages";
import { ScoreLabel } from "../../ScoreLabel";
import {
  type Board,
  params,
  type ItineraryRow,
  itineraryBoard,
  randomNickname,
  type Row,
  toggles,
  type TripRow,
  tripBoard,
} from "./stubBoard";
import "./prototype.css";

export { currentVariant } from "./stubBoard";

/** What the free-play screen tells its result view: this trip has a link, so a board. */
export type FreePlayBoardLink = { mode: ModeSetting; link: string };
export const FreePlayBoardContext = createContext<FreePlayBoardLink | undefined>(undefined);
export const useFreePlayBoard = () => use(FreePlayBoardContext);

/** What an itinerary's board needs to know to be faked plausibly. */
export type ItineraryBoardLink = { link: string; tripCount: number; hasTieBreaker: boolean };

export function setParams(changes: Record<string, string | undefined>) {
  const url = new URL(window.location.href);
  const merged = params();
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) merged.delete(key);
    else merged.set(key, value);
  }
  for (const [key, value] of merged) url.searchParams.set(key, value);
  for (const key of Object.keys(changes)) if (!merged.has(key)) url.searchParams.delete(key);
  // Reading the toggles at render, a reload is the bluntest way to re-render everything.
  window.location.replace(url);
}

/** The prototype's params, carried onto D's page and back so the toggles survive the trip. */
export function prototypeQuery(): string {
  return params().toString();
}

/** The Gå med card, standing in for a board until the player joins. */
function JoinCard() {
  const [later, setLater] = useState(false);
  if (later) {
    return (
      <p className="proto-lb-later">
        Topplistan visas när du går med.{" "}
        <button type="button" className="proto-lb-link" onClick={() => setLater(false)}>
          Gå med
        </button>
      </p>
    );
  }
  return (
    <div className="proto-lb-join">
      <h3>Se hur andra reste</h3>
      <p>
        Gå med i Åkles globala statistik för att se topplistan. Dina resultat, även dina 12
        tidigare, skickas anonymt till Åkles server. <a href="#integritet">Så hanteras dina data</a>
      </p>
      <div className="proto-lb-join-actions">
        <button
          type="button"
          className="proto-lb-primary"
          onClick={() => setParams({ joined: "1" })}
        >
          Gå med
        </button>
        <button type="button" onClick={() => setLater(true)}>
          Inte nu
        </button>
      </div>
    </div>
  );
}

/** Choosing or changing the one Smeknamn every leaderboard shows. */
function NicknameLine({ named }: { named: boolean }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(() => (named ? "Snabb Älg 42" : randomNickname()));
  if (editing) {
    return (
      <form
        className="proto-lb-nickname-form"
        onSubmit={(event) => {
          event.preventDefault();
          setParams({ smeknamn: "1" });
        }}
      >
        <label>
          Smeknamn
          <input value={name} maxLength={20} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="button" className="proto-lb-link" onClick={() => setName(randomNickname())}>
          Slumpa
        </button>
        <button type="submit" className="proto-lb-primary">
          Spara
        </button>
        {named && (
          <button
            type="button"
            className="proto-lb-link"
            onClick={() => setParams({ smeknamn: "0" })}
          >
            Rensa
          </button>
        )}
      </form>
    );
  }
  return named ? (
    <p className="proto-lb-note">
      Du syns som <strong>Snabb Älg 42</strong>.{" "}
      <button type="button" className="proto-lb-link" onClick={() => setEditing(true)}>
        Ändra smeknamn
      </button>
    </p>
  ) : (
    <p className="proto-lb-note">
      Du syns som <strong>Anonym</strong>.{" "}
      <button type="button" className="proto-lb-link" onClick={() => setEditing(true)}>
        Välj smeknamn
      </button>{" "}
      för att synas med namn.
    </p>
  );
}

function TripRowView({ row }: { row: TripRow }) {
  return (
    <li className={row.you ? "proto-lb-row proto-lb-row--you" : "proto-lb-row"}>
      <span className="proto-lb-rank">{row.rank}</span>
      <span className="proto-lb-name">
        {row.name}
        {row.you && <span className="proto-lb-du">Du</span>}
      </span>
      <span className="proto-lb-outcome">
        <ScoreLabel outcome={row.outcome} />
      </span>
      {row.time !== undefined && <span className="proto-lb-time">{timeText(row.time)}</span>}
      <span className="proto-lb-score">{scoreText(row.score)}</span>
    </li>
  );
}

function ItineraryRowView({ row }: { row: ItineraryRow }) {
  return (
    <li className={row.you ? "proto-lb-row proto-lb-row--you" : "proto-lb-row"}>
      <span className="proto-lb-rank">{row.rank}</span>
      <span className="proto-lb-name">
        {row.name}
        {row.you && <span className="proto-lb-du">Du</span>}
      </span>
      <span className="proto-lb-outcome">{tripsWonText(row.won, row.of)}</span>
      {row.time !== undefined && <span className="proto-lb-time">{timeText(row.time)}</span>}
      <span className="proto-lb-score">{scoreText(row.score)}</span>
    </li>
  );
}

const RowView = ({ row }: { row: Row }) =>
  row.kind === "trip" ? <TripRowView row={row} /> : <ItineraryRowView row={row} />;

/**
 * The ranked rows: the top `top`, then your own row with its rank if it's below them, and Visa
 * alla, which either expands in place or is handed to `onShowAll` (a modal, a page).
 */
function Rows({
  board,
  top,
  played,
  onShowAll,
}: {
  board: Board;
  top: number;
  played: boolean;
  onShowAll?: () => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? board.rows : board.rows.slice(0, top);
  const you = played ? board.rows.find((row) => row.you) : undefined;
  const youBelow = you !== undefined && !shown.includes(you);
  const rows = played ? shown : shown.filter((row) => !row.you);
  return (
    <>
      <ol className="proto-lb-rows">
        {rows.map((row, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a fake, fixed list.
          <RowView key={index} row={row} />
        ))}
        {youBelow && (
          <>
            <li className="proto-lb-gap" aria-hidden="true">
              ⋮
            </li>
            <RowView row={you} />
          </>
        )}
      </ol>
      {!all && board.rows.length > top && (
        <button
          type="button"
          className="proto-lb-link proto-lb-all"
          onClick={() => (onShowAll ? onShowAll() : setAll(true))}
        >
          Visa alla {board.players}
        </button>
      )}
    </>
  );
}

type LeaderboardProps = {
  /** A trip's mode, or an itinerary's shape. */
  of:
    | { kind: "trip"; mode: ModeKind }
    | { kind: "itinerary"; tripCount: number; hasTieBreaker: boolean };
  top?: number;
  /** Whether the player has finished this link, so has a row; false before playing (D only). */
  played?: boolean;
  /** Visa alla opens the whole board in a modal rather than in place. */
  allInModal?: boolean;
  /** Leaves out the heading, where a tab already names the board. */
  hideHeading?: boolean;
  compact?: boolean;
  className?: string;
};

/**
 * A link's Topplista as every variant shows it: the Gå med card until the player joins; then N
 * spelare, the rows, the note about the first result, and the Smeknamn line.
 */
export function Leaderboard({
  of,
  top = 20,
  played = true,
  allInModal = false,
  hideHeading = false,
  compact = false,
  className,
}: LeaderboardProps) {
  const state = toggles();
  const [modal, setModal] = useState(false);
  const board =
    of.kind === "trip"
      ? tripBoard(of.mode, state)
      : itineraryBoard(of.tripCount, of.hasTieBreaker, state);
  const classes = ["proto-lb", compact && "proto-lb--compact", className].filter(Boolean).join(" ");
  if (!state.joined) {
    return (
      <section className={classes} aria-label="Topplista">
        {!hideHeading && <h3 className="proto-lb-heading">Topplista</h3>}
        <JoinCard />
      </section>
    );
  }
  return (
    <section className={classes} aria-label="Topplista">
      <header className="proto-lb-head">
        {!hideHeading && <h3 className="proto-lb-heading">Topplista</h3>}
        <span className="proto-lb-players">{board.players} spelare</span>
      </header>
      {!played && (
        <p className="proto-lb-note">Du har inte spelat än. Spela klart för att hamna på listan.</p>
      )}
      <Rows
        board={board}
        top={top}
        played={played}
        onShowAll={allInModal ? () => setModal(true) : undefined}
      />
      {played && state.differs && (
        <p className="proto-lb-note">Topplistan räknar ditt första resultat.</p>
      )}
      {played && !compact && <NicknameLine named={state.nickname} />}
      {modal && (
        <Modal label="Topplista" sheet onClose={() => setModal(false)}>
          <div className="proto-lb">
            <header className="proto-lb-head">
              <h3 className="proto-lb-heading">Topplista</h3>
              <span className="proto-lb-players">{board.players} spelare</span>
            </header>
            <Rows board={board} top={board.rows.length} played={played} />
            <NicknameLine named={state.nickname} />
          </div>
        </Modal>
      )}
    </section>
  );
}

/** D's links to a link's own page. `played` says whether you finished it here. */
export function boardPageHref(
  of: { kind: "trip"; mode: ModeKind; link: string } | ({ kind: "itinerary" } & ItineraryBoardLink),
  played: boolean,
): string {
  // Each page is its own HTML entry, so the page lives on the link's own path: `&topplista=1`.
  const url = new URL(of.link, window.location.origin);
  for (const [key, value] of new URLSearchParams(prototypeQuery()))
    url.searchParams.set(key, value);
  url.searchParams.set(BOARD_PAGE_PARAM, "1");
  if (of.kind === "trip") url.searchParams.set("lage", of.mode);
  else {
    url.searchParams.set("resor", String(of.tripCount));
    if (of.hasTieBreaker) url.searchParams.set("tidtagning", "1");
  }
  if (played) url.searchParams.set("spelad", "1");
  return url.pathname + url.search;
}

export const BOARD_PAGE_PARAM = "topplista";
const PAGE_ONLY_PARAMS = [BOARD_PAGE_PARAM, "lage", "resor", "tidtagning", "spelad"];

/** D: a link's own Topplista page, the link with `&topplista=1`. */
export function LeaderboardPage({ path, search }: { path: string; search: string }) {
  const query = new URLSearchParams(search);
  const played = query.get("spelad") === "1";
  const itinerary = path.startsWith("/resplan");
  const backQuery = new URLSearchParams(search);
  for (const key of PAGE_ONLY_PARAMS) backQuery.delete(key);
  const back = `${path}?${backQuery}`;
  const mode = (query.get("lage") ?? "standard") as ModeKind;
  const subtitle = itinerary
    ? `Resplan · ${query.get("namn") ?? "utan namn"} · ${query.get("resor")} resor`
    : `Fri resa · ${MODE_NAMES[mode]}`;
  return (
    <section className="proto-lb-page" aria-labelledby="proto-lb-page-heading">
      <a className="start-gate-back" href={back}>
        ‹ Tillbaka
      </a>
      <h2 id="proto-lb-page-heading">Topplista</h2>
      <p className="proto-lb-page-eyebrow">{subtitle}</p>
      <Leaderboard
        hideHeading
        played={played}
        of={
          itinerary
            ? {
                kind: "itinerary",
                tripCount: Number(query.get("resor") ?? 4),
                hasTieBreaker: query.get("tidtagning") === "1",
              }
            : { kind: "trip", mode }
        }
      />
      {!played && (
        <a className="proto-lb-primary proto-lb-play" href={back}>
          {itinerary ? "Starta resplanen" : "Spela resan"}
        </a>
      )}
    </section>
  );
}

/** D's way to the page, as a quiet link. */
export function BoardPageLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="proto-lb-page-link" href={href}>
      {children}
    </a>
  );
}

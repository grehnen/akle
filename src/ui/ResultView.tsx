import {
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Game, GameReview } from "../engine/game";
import { routeStops } from "../engine/routeStops";
import { type GraphVersion, type KommunCode, kommunName } from "../graph/graphVersion";
import { SatelliteMap } from "../map/SatelliteMap";
import { emojiLine } from "../progress/history";
import type { Stats } from "../progress/stats";
import { type KeyValueStorage, readJson, writeJson } from "../progress/storage";
import { balancedRows } from "./balancedRows";
import { CloseIcon } from "./CloseIcon";
import { countdownToMidnight } from "./countdown";
import { resultOutcome } from "./messages";
import { StatsPanel } from "./StatsPanel";
import { useScrollingTabRow } from "./useScrollingTabRow";
import "./ResultView.css";

/**
 * A tab that the screen around the board supplies, such as Global statistik or Topplista. It goes
 * after the route tabs and Min statistik, unless `leading`. Its content renders only while it's
 * chosen.
 */
export type ExtraResultTab = {
  id: string;
  name: string;
  content: ReactNode;
  /**
   * Goes first, before Min rutt, and is the tab a game finished just now opens on, as the daily
   * trip's Global statistik is. It's also the default while the session remembers no tab.
   */
  leading?: boolean;
};

/** A finished trip's score as the result lays it out, and the detail that goes with it. */
export type ResultScore = { score: ReactNode; detail: ReactNode };

type ResultViewProps = {
  graph: GraphVersion;
  game: Game;
  review: GameReview;
  /** Heads the result in place of the daily outcome, such as a free-play headline. */
  headline?: string;
  /** What the screen around the board adds beside the outcome, such as sharing. */
  actions?: ReactNode;
  /**
   * A score with its detail, which lay the header out in two columns: the outcome, the emoji line
   * and the score on one side, the actions on the other. On a phone the actions are a button grid.
   */
  score?: ResultScore;
  /** Adds the Min statistik tab. */
  stats?: Stats;
  /** Adds a tab, last or, if `leading`, first, such as Global statistik. */
  extraTab?: ExtraResultTab;
  /** Where the chosen tab is kept for the rest of the browser session. */
  sessionStorage: KeyValueStorage;
  onClose?: () => void;
  /** Moves focus to the heading when the view opens, for keyboard and screen reader users. */
  focusOnOpen?: boolean;
  /**
   * The view opens on a game finished just now on this page, not one reopened or reloaded: it
   * opens on a leading extra tab whatever tab the session remembers.
   */
  openedOnFinish?: boolean;
};

/**
 * Opens when the game ends: a header with the outcome, the emoji line and the screen's actions,
 * over the tabs Min rutt (the cheapest route), Kortaste rutt, given stats, Min statistik, and any
 * extra tab, last or, if leading, first.
 */
export function ResultView({
  graph,
  game,
  review,
  headline,
  actions,
  score,
  stats,
  extraTab,
  sessionStorage,
  onClose,
  focusOnOpen = false,
  openedOnFinish = false,
}: ResultViewProps) {
  const ownTabs = stats ? RESULT_TABS : RESULT_TABS.filter(({ id }) => id !== "stats");
  const extra = extraTab && [{ id: extraTab.id, name: extraTab.name }];
  const leadingTab = extraTab?.leading ? extraTab.id : undefined;
  const tabs: ResultTabList = leadingTab
    ? [...(extra ?? []), ...ownTabs]
    : [...ownTabs, ...(extra ?? [])];
  const [finishTab] = useState(openedOnFinish ? leadingTab : undefined);
  const [tab, setTab] = useState(
    () => finishTab ?? readTab(sessionStorage, tabs, leadingTab ?? "mine"),
  );
  const chooseTab = (chosen: ResultTab) => {
    setTab(chosen);
    writeJson(sessionStorage, TAB_KEY, chosen);
  };
  // The tab a finish opens on is remembered as if chosen, so reopening the result keeps it.
  useEffect(() => {
    if (finishTab) writeJson(sessionStorage, TAB_KEY, finishTab);
  }, [finishTab, sessionStorage]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusOnOpen) heading.current?.focus();
  }, [focusOnOpen]);
  const outcome = headline ?? resultOutcome(review);
  const { cheapestRoute, shortestRoute } = review;
  // Both route maps share one framing, so switching tabs doesn't move the map.
  const frame = useMemo(
    () => [...new Set([...(cheapestRoute ?? []), ...(shortestRoute ?? [])])],
    [cheapestRoute, shortestRoute],
  );
  const shownRoute = tab === "shortest" ? "shortest" : "mine";
  const hiddenRoute = shownRoute === "mine" ? "shortest" : "mine";
  const route = shownRoute === "mine" ? cheapestRoute : shortestRoute;

  return (
    <section className="result-view" aria-labelledby="result-heading">
      <header className={score ? "result-header result-header--columns" : "result-header"}>
        <h2 id="result-heading" ref={heading} tabIndex={-1} className="result-outcome">
          {outcome}
        </h2>
        {score?.score}
        {onClose && (
          <button
            type="button"
            className="result-close"
            aria-label="Stäng resultat"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        )}

        <div className="result-line">
          <p className="result-emoji" aria-label={`Gissningar: ${emojiLine(review.cards)}`}>
            {emojiLine(review.cards)}
          </p>
          {score?.detail}
        </div>

        {actions && <div className="result-actions">{actions}</div>}
      </header>

      <ResultTabs tabs={tabs} selected={tab} onSelect={chooseTab} />
      {tabs.map(({ id: slot }) => {
        // Min rutt and Kortaste rutt share one panel element, which stays in Min rutt's place and
        // takes the id of whichever of them is shown, so switching between them redraws the route
        // on the same map instead of loading a new one. The other gets the empty panel after it.
        const id = slot === "mine" ? shownRoute : slot === "shortest" ? hiddenRoute : slot;
        return (
          <div
            key={slot}
            id={resultPanelId(id)}
            role="tabpanel"
            aria-labelledby={resultTabId(id)}
            className="result-panel"
            hidden={id !== tab}
          >
            {id === tab && slot === "mine" && route && (
              <RoutePanel
                graph={graph}
                game={game}
                review={review}
                route={route}
                label={id === "mine" ? "Bästa vägen med dina gissningar" : "Kortaste rutten"}
                frame={frame}
                note={
                  id === "shortest" && cheapestRoute?.length === route.length
                    ? "Din rutt var en av de kortaste!"
                    : undefined
                }
              />
            )}
            {id === tab && id === "stats" && stats && <StatsPanel stats={stats} hideHeading />}
            {id === tab && id === extraTab?.id && extraTab.content}
          </div>
        );
      })}
    </section>
  );
}

type ResultStripProps = {
  review: GameReview;
  /** Heads the strip in place of the daily outcome, such as a free-play headline. */
  headline?: string;
  /** What the screen around the board adds before Visa resultat, such as sharing. */
  actions?: ReactNode;
  onOpen: () => void;
  openButtonRef?: Ref<HTMLButtonElement>;
};

/** The result view collapsed to one row over the board: the outcome, the actions and Visa resultat. */
export function ResultStrip({
  review,
  headline,
  actions,
  onOpen,
  openButtonRef,
}: ResultStripProps) {
  return (
    <div className="result-strip">
      <p className="result-outcome">{headline ?? resultOutcome(review)}</p>
      <div className="result-actions">
        {actions}
        <button ref={openButtonRef} type="button" className="result-reopen" onClick={onOpen}>
          Visa resultat <span aria-hidden="true">›</span>
        </button>
      </div>
    </div>
  );
}

const TAB_KEY = "akle:result-tab";

const RESULT_TABS = [
  { id: "mine", name: "Min rutt" },
  { id: "shortest", name: "Kortaste rutt" },
  { id: "stats", name: "Min statistik" },
] as const;

type ResultTab = string;
type ResultTabList = readonly { id: ResultTab; name: string }[];

/** The tab last chosen this session if this view has it, else `fallback`. */
function readTab(storage: KeyValueStorage, tabs: ResultTabList, fallback: ResultTab): ResultTab {
  const stored = readJson(storage, TAB_KEY);
  return tabs.find(({ id }) => id === stored)?.id ?? fallback;
}

export const resultTabId = (tab: ResultTab) => `result-tab-${tab}`;
export const resultPanelId = (tab: ResultTab) => `result-panel-${tab}`;

/**
 * The tab row, following the WAI-ARIA tabs pattern: arrow keys, Home and End move between tabs.
 * Each tab controls the panel with the id `resultPanelId(tab)`. Where the tabs don't fit, as on a
 * phone, the row scrolls sideways, keeps the selected tab in view and fades the ends hiding more.
 */
export function ResultTabs({
  tabs,
  selected,
  onSelect,
  label = "Resultat",
}: {
  tabs: ResultTabList;
  selected: ResultTab;
  onSelect: (tab: ResultTab) => void;
  /** Names the row for screen readers. */
  label?: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  const hiddenEnds = useScrollingTabRow(
    list,
    resultTabId(selected),
    tabs.map(({ id }) => resultTabId(id)),
  );
  const moveTo = (index: number) => {
    const count = tabs.length;
    const target = tabs[(index + count) % count];
    if (!target) return;
    onSelect(target.id);
    // The row scrolls the tab into view itself, without moving the page.
    list.current
      ?.querySelector<HTMLElement>(`#${resultTabId(target.id)}`)
      ?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const current = tabs.findIndex(({ id }) => id === selected);
    const next = {
      ArrowRight: current + 1,
      ArrowLeft: current - 1,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    moveTo(next);
  };

  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      className={[
        "result-tabs",
        hiddenEnds.start && "result-tabs--more-before",
        hiddenEnds.end && "result-tabs--more-after",
      ]
        .filter(Boolean)
        .join(" ")}
      onKeyDown={onKeyDown}
    >
      {tabs.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={resultTabId(id)}
          aria-selected={id === selected}
          aria-controls={resultPanelId(id)}
          tabIndex={id === selected ? 0 : -1}
          data-label={name}
          onClick={() => onSelect(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

type RoutePanelProps = {
  graph: GraphVersion;
  game: Game;
  review: GameReview;
  route: KommunCode[];
  /** Names the map and the list of stops for screen readers. */
  label: string;
  frame: readonly KommunCode[];
  /** Floats over the map's top-left corner, so showing it moves nothing. */
  note?: string;
};

/** A route tab: the route on the map and as a line of stops, guessed or missed. */
function RoutePanel({ graph, game, review, route, label, frame, note }: RoutePanelProps) {
  const guessed = useMemo(() => new Set(game.guesses), [game.guesses]);
  const mapRoute = useMemo(() => ({ kommuner: route, label, frame }), [route, label, frame]);
  return (
    <>
      <div className="map-frame">
        <SatelliteMap
          graph={graph}
          trip={game.trip}
          cards={review.cards}
          route={mapRoute}
          allOutlines
        />
        {note && <p className="map-corner result-note">{note}</p>}
      </div>
      <RouteLine
        stops={routeStops(game.trip, route, guessed)}
        label={label}
        nameOf={(code) => kommunName(graph, code)}
      />
    </>
  );
}

/** Must match the stop width in ResultView.css. */
const STOP_WIDTH_REM = 5.75;

type RouteLineProps = {
  stops: ReturnType<typeof routeStops>;
  label: string;
  nameOf: (code: string) => string;
};

/**
 * The route as a line of stops. When it doesn't fit on one row, the stops are split so every row
 * holds an equal share. Each stop spans two half-width grid tracks, so shorter rows can be centred.
 */
function RouteLine({ stops, label, nameOf }: RouteLineProps) {
  const list = useRef<HTMLOListElement>(null);
  const [fitPerRow, setFitPerRow] = useState(stops.length);

  useEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setFitPerRow(entry.contentRect.width / (STOP_WIDTH_REM * rem));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rows = balancedRows(stops.length, fitPerRow);
  const columns = rows[0] ?? 1;
  const placements = rows.flatMap((length, row) =>
    Array.from({ length }, (_, position) => ({
      gridRow: row + 1,
      gridColumn: `${columns - length + 2 * position + 1} / span 2`,
    })),
  );

  return (
    <ol
      ref={list}
      aria-label={label}
      className="result-route"
      style={{ gridTemplateColumns: `repeat(${2 * columns}, minmax(0, ${STOP_WIDTH_REM / 2}rem))` }}
    >
      {stops.map(({ code, kind }, index) => (
        <li key={code} className={`stop-${kind}`} style={placements[index]}>
          {nameOf(code)}
          {kind === "guessed" && <span className="visually-hidden"> (gissad)</span>}
          {kind === "missed" && <span className="visually-hidden"> (missad)</span>}
        </li>
      ))}
    </ol>
  );
}

/** The time left until the next daily trip, ticking every second from `from`. */
export function Countdown({ from }: { from: Date }) {
  const [offset] = useState(() => from.getTime() - Date.now());
  const [now, setNow] = useState(from);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date(Date.now() + offset)), 1000);
    return () => clearInterval(timer);
  }, [offset]);
  return <time className="countdown">{countdownToMidnight(now)}</time>;
}

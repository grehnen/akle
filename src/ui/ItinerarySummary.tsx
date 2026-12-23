import { type ReactNode, useState } from "react";
import {
  type ItinerarySummary,
  type ItinerarySummaryRow,
  LOST_TIE_BREAKER_TIME,
  shownTieBreakerTime,
} from "../freePlay/itinerarySummary";
import { ITINERARY_PATH } from "../freePlay/itineraryLink";
import { itineraryShareText } from "../freePlay/shareText";
import { FREE_PLAY_PATH } from "../freePlay/tripLink";
import { AppLink } from "./AppLink";
import { ButtonGroup } from "./ButtonGroup";
import {
  LOST_TIE_BREAKER_TIME_EXPLANATION,
  modeName,
  scoreText,
  timeText,
  tripsWonText,
} from "./messages";
import { ScoreLabel } from "./ScoreLabel";
import { ScoreTooltip } from "./ScoreTooltip";
import { ShareButton } from "./ShareButton";
import { Tooltip } from "./Tooltip";
import { ResultTabs, resultPanelId, resultTabId } from "./ResultView";
import "./ItinerarySummary.css";

/**
 * A finished itinerary's summary: its title, how many trips were won, a row per trip (its ends,
 * mode, outcome label as the share text words it, a tie-breaker trip's time and its score), and
 * the list's footer with the total score in its score column, and under it the total time when
 * there is a tie-breaker trip. A lost tie-breaker trip shows the time it counts as, explained.
 * With `globalStats`, a Global statistik / Sammanfattning tab pair, opening on Global statistik,
 * holds them or the rows and totals. Then share, the primary, over a Vidare group: the builder,
 * today's trip and free play.
 */
export function ItinerarySummaryView({
  title,
  summary,
  link,
  globalStats,
}: {
  title?: string;
  summary: ItinerarySummary;
  /** The itinerary's link, shared with the summary: `/resplan?namn=…&r=…`. */
  link: string;
  /** The itinerary's Global statistik, in a tab beside the summary; no tab row without it. */
  globalStats?: ReactNode;
}) {
  const { rows, standing } = summary;
  const [tab, setTab] = useState<SummaryTab>("global");
  const shown = globalStats === undefined ? "summary" : tab;
  const totals = <SummaryTotals summary={summary} />;
  return (
    <section className="itinerary-summary" aria-labelledby="itinerary-summary-heading">
      <h2 id="itinerary-summary-heading">{title ?? "Resplan"}</h2>
      {globalStats === undefined ? (
        <p className="itinerary-summary-subtitle">Sammanfattning</p>
      ) : (
        <ResultTabs
          tabs={SUMMARY_TABS}
          selected={tab}
          onSelect={(id) => setTab(id as SummaryTab)}
          label="Resplan"
        />
      )}
      <p className="itinerary-summary-headline">{tripsWonText(standing.tripsWon, rows.length)}</p>
      {globalStats === undefined
        ? totals
        : SUMMARY_TABS.map(({ id }) => (
            <div
              key={id}
              id={resultPanelId(id)}
              role="tabpanel"
              aria-labelledby={resultTabId(id)}
              className="itinerary-summary-panel"
              hidden={id !== shown}
            >
              {id === shown && (id === "summary" ? totals : globalStats)}
            </div>
          ))}
      <ShareButton text={itineraryShareText({ title, summary, link })} primary />
      <ButtonGroup as="nav" label="Vidare">
        <AppLink href={ITINERARY_PATH}>Bygg en resplan</AppLink>
        <AppLink href="/">Dagens resa</AppLink>
        <AppLink href={FREE_PLAY_PATH}>Fri resa</AppLink>
      </ButtonGroup>
    </section>
  );
}

const SUMMARY_TABS = [
  { id: "global", name: "Global statistik" },
  { id: "summary", name: "Sammanfattning" },
] as const;

type SummaryTab = (typeof SUMMARY_TABS)[number]["id"];

/** The trips, a row each, and the totals under them. */
function SummaryTotals({ summary: { rows, standing } }: { summary: ItinerarySummary }) {
  const tieBreakerTime = shownTieBreakerTime(rows, standing);
  return (
    <>
      <ol className="itinerary-summary-trips" aria-label="Resorna">
        {rows.map((row, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- the order is fixed: a trip is its place.
          <SummaryRow key={index} row={row} />
        ))}
      </ol>
      <dl className="itinerary-summary-totals">
        <div className="itinerary-summary-totals-row">
          <dt>Totalt</dt>
          <dd className="itinerary-summary-total">
            <ScoreTooltip>{scoreText(standing.score)}</ScoreTooltip>
          </dd>
        </div>
        {tieBreakerTime !== null && (
          <div className="itinerary-summary-totals-row">
            <dt>Total tid</dt>
            <dd className="itinerary-summary-total">{timeText(tieBreakerTime)}</dd>
          </div>
        )}
      </dl>
    </>
  );
}

function SummaryRow({ row }: { row: ItinerarySummaryRow }) {
  return (
    <li className="itinerary-summary-trip" data-mode={row.mode.kind}>
      <p className="itinerary-summary-pair">
        {row.start} → {row.destination}
      </p>
      <p className="itinerary-summary-facts">
        <span className="itinerary-summary-mode">{modeName(row.mode)}</span>
        <span className="itinerary-summary-outcome">
          <ScoreLabel outcome={row.outcome} />
        </span>
        {row.time !== undefined && (
          <span className="itinerary-summary-time">{timeText(row.time)}</span>
        )}
        {row.time === undefined && row.mode.kind === "tie-breaker" && (
          <span className="itinerary-summary-time">
            <Tooltip text={LOST_TIE_BREAKER_TIME_EXPLANATION}>
              {timeText(LOST_TIE_BREAKER_TIME)}
            </Tooltip>
          </span>
        )}
      </p>
      <p className="itinerary-summary-score">
        <ScoreTooltip>{scoreText(row.score)}</ScoreTooltip>
      </p>
    </li>
  );
}

import type { CSSProperties } from "react";
import type { DailyOutcome, DailyPool } from "../api/contract";
import { isLoss } from "../api/dailyOutcome";
import { percent } from "../progress/stats";
import "./PoolChart.css";

/** At most this many steps up the count axis, besides 0. */
const MOST_COUNT_STEPS = 3;

/** Steps the count axis takes, within each power of ten. */
const NICE_STEPS = [1, 2, 5, 10];

/**
 * The counts the Y-axis marks, from 0 to the first round step at or above `most`: whole numbers
 * in steps of 1, 2 or 5 times a power of ten, at most `MOST_COUNT_STEPS` steps.
 */
export function countTicks(most: number): number[] {
  if (most <= 0) return [0, 1];
  const rough = most / MOST_COUNT_STEPS;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const nice = NICE_STEPS.map((step) => step * magnitude).find((step) => step >= rough) ?? rough;
  const step = Math.max(1, nice);
  const top = Math.ceil(most / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
}

const compactCount = new Intl.NumberFormat("sv-SE", { notation: "compact" });

/** A tick's count: in full below 10 000 (1 000, 2 000), compact from there (10 tn, 20 tn). */
export function tickLabel(count: number): string {
  return count < 10_000 ? count.toLocaleString("sv-SE") : compactCount.format(count);
}

/** What a column reads under the X-axis; losses drop _ifrån_, which their group label says once. */
function columnLabel(outcome: DailyOutcome): string {
  return isLoss(outcome) ? outcome.replace(" ifrån", "") : outcome;
}

function columnClass(outcome: DailyOutcome): string {
  if (outcome === "Perfekt") return "row-perfect";
  return isLoss(outcome) ? "row-loss" : "row-win";
}

/** The first and last two columns align their notes to the chart's edge, so they never spill. */
function edgeOf(index: number, columns: number): "start" | "end" | undefined {
  if (index < 2) return "start";
  return index >= columns - 2 ? "end" : undefined;
}

function hintShare(results: number, withHints: number): "some" | "all" | undefined {
  if (withHints === 0) return undefined;
  return withHints === results ? "all" : "some";
}

function tickPosition(tick: number, top: number): CSSProperties {
  return { "--at": tick / top } as CSSProperties;
}

/**
 * A daily pool as vertical columns, one per outcome from Perfekt to 3+ ifrån, against a count
 * axis with a few round ticks. Each column's results with hints are its base, drawn like hint
 * outlines on the map. The player's column is drawn in its row colour, with `marker` (such as
 * _Du_) and `markerNote` (such as _topp 30 %_) pointing down at it. Heights move smoothly as the
 * pool changes, so stepping between trips animates rather than redraws; `updating` dims the
 * chart while the next pool loads.
 */
export function PoolChart({
  pool,
  current,
  label,
  marker,
  markerNote,
  updating = false,
}: {
  pool: DailyPool;
  /** The player's own outcome; none if they didn't play or their result isn't counted. */
  current: DailyOutcome | undefined;
  label: string;
  marker?: string;
  markerNote?: string;
  updating?: boolean;
}) {
  const most = Math.max(0, ...pool.rows.map((row) => row.results));
  const ticks = countTicks(most);
  const top = ticks.at(-1) ?? 1;
  const widestTick = ticks
    .map(tickLabel)
    .reduce((widest, tick) => (tick.length > widest.length ? tick : widest));
  const anyHints = pool.rows.some((row) => row.withHints > 0);
  const lossColumns = pool.rows.filter((row) => isLoss(row.outcome)).length;
  return (
    <div className="pool-chart" aria-busy={updating || undefined}>
      <div className="pool-chart-plot">
        <div className="pool-chart-y" aria-hidden="true">
          <span className="pool-chart-y-sizer">{widestTick}</span>
          <div className="pool-chart-y-track">
            {ticks.map((tick) => (
              <span key={tick} className="pool-chart-tick" style={tickPosition(tick, top)}>
                {tickLabel(tick)}
              </span>
            ))}
          </div>
        </div>
        <div className="pool-chart-grid" aria-hidden="true">
          <div className="pool-chart-grid-track">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={
                  tick === 0 ? "pool-chart-gridline pool-chart-baseline" : "pool-chart-gridline"
                }
                style={tickPosition(tick, top)}
              />
            ))}
          </div>
        </div>
        <ol
          className="pool-chart-columns"
          aria-label={label}
          style={{ "--columns": pool.rows.length } as CSSProperties}
        >
          {pool.rows.map((row, index) => {
            const isCurrent = row.outcome === current;
            const share = percent(row.results, pool.players);
            const edge = edgeOf(index, pool.rows.length);
            const spoken = [
              `${row.outcome}: ${row.results.toLocaleString("sv-SE")} spelare, ${share} %`,
              row.withHints > 0 && `varav ${row.withHints.toLocaleString("sv-SE")} med ledtrådar`,
              isCurrent && marker,
              isCurrent && markerNote,
            ].filter(Boolean);
            return (
              <li
                key={row.outcome}
                aria-current={isCurrent ? "true" : undefined}
                className={`pool-column ${columnClass(row.outcome)}`}
                data-hints={hintShare(row.results, row.withHints)}
                data-empty={row.results === 0 || undefined}
                style={
                  {
                    "--share": row.results / top,
                    "--hinted": row.results === 0 ? 0 : row.withHints / row.results,
                  } as CSSProperties
                }
              >
                <span className="visually-hidden">{spoken.join(", ")}</span>
                <span className="pool-column-track" aria-hidden="true">
                  <span className="pool-column-bar">
                    <span className="pool-column-hinted" />
                  </span>
                  {isCurrent && marker && (
                    <>
                      <span className="pool-column-pointer" />
                      <span className="pool-column-marker" data-edge={edge}>
                        <strong>{marker}</strong>
                        {markerNote && <span>{markerNote}</span>}
                      </span>
                    </>
                  )}
                  <span className="pool-column-tip" data-edge={edge}>
                    {row.results.toLocaleString("sv-SE")} · {share} %
                  </span>
                </span>
                <span
                  className="pool-column-label"
                  data-long={row.outcome === "Perfekt" || undefined}
                  aria-hidden="true"
                >
                  {columnLabel(row.outcome)}
                </span>
              </li>
            );
          })}
        </ol>
        {lossColumns > 0 && (
          <div
            className="pool-chart-groups"
            aria-hidden="true"
            style={{ "--columns": pool.rows.length } as CSSProperties}
          >
            <span style={{ gridColumn: `${pool.rows.length - lossColumns + 1} / -1` }}>ifrån</span>
          </div>
        )}
      </div>
      {anyHints && (
        <p className="pool-chart-key" aria-hidden="true">
          <span className="pool-chart-key-swatch" />
          Med ledtrådar
        </p>
      )}
    </div>
  );
}

import type { CSSProperties } from "react";
import { percent } from "../progress/stats";
import type { PoolColumns } from "./poolColumns";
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

/** With fewer columns than this, each is wide enough to centre its notes on, even at the edges. */
const NARROW_COLUMNS = 7;

/** The first and last two narrow columns align their notes to the chart's edge, so they never spill. */
function edgeOf(index: number, columns: number): "start" | "end" | undefined {
  if (columns < NARROW_COLUMNS) return undefined;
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
 * A pool as vertical columns, best first, such as one per outcome its trip can have from Perfekt to
 * 3+ ifrån, against a count axis with a few round ticks. Each column's results with hints are its base,
 * drawn like hint outlines on the map. The player's column is drawn in its row colour, with `marker` (such as
 * _Du_) and `markerNote` (such as _topp 30 %_) pointing down at it. Heights move smoothly as the
 * pool changes, so stepping between trips animates rather than redraws.
 */
export function PoolChart({
  columns,
  group,
  players,
  current,
  label,
  marker,
  markerNote,
}: PoolColumns & {
  /** How many results the shares are of. */
  players: number;
  /** The id of the player's own column; none if they didn't play or their result isn't counted. */
  current: string | undefined;
  label: string;
  marker?: string;
  markerNote?: string;
}) {
  const most = Math.max(0, ...columns.map((column) => column.results));
  const ticks = countTicks(most);
  const top = ticks.at(-1) ?? 1;
  const widestTick = ticks
    .map(tickLabel)
    .reduce((widest, tick) => (tick.length > widest.length ? tick : widest));
  const anyHints = columns.some((column) => column.withHints > 0);
  return (
    <div className="pool-chart">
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
          style={{ "--columns": columns.length } as CSSProperties}
        >
          {columns.map((column, index) => {
            const isCurrent = column.id === current;
            const share = percent(column.results, players);
            const edge = edgeOf(index, columns.length);
            const spoken = [
              `${column.name}: ${column.results.toLocaleString("sv-SE")} spelare, ${share} %`,
              column.withHints > 0 &&
                `varav ${column.withHints.toLocaleString("sv-SE")} med ledtrådar`,
              isCurrent && marker,
              isCurrent && markerNote,
            ].filter(Boolean);
            return (
              <li
                key={column.id}
                aria-current={isCurrent ? "true" : undefined}
                className={`pool-column row-${column.kind}`}
                data-hints={hintShare(column.results, column.withHints)}
                data-empty={column.results === 0 || undefined}
                style={
                  {
                    "--share": column.results / top,
                    "--hinted": column.results === 0 ? 0 : column.withHints / column.results,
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
                    {column.results.toLocaleString("sv-SE")} · {share} %
                  </span>
                </span>
                <span
                  className="pool-column-label"
                  data-long={column.kind === "perfect" || undefined}
                  aria-hidden="true"
                >
                  {column.label}
                </span>
              </li>
            );
          })}
        </ol>
        {group && (
          <div
            className="pool-chart-groups"
            aria-hidden="true"
            style={{ "--columns": columns.length } as CSSProperties}
          >
            <span style={{ gridColumn: `${group.from + 1} / -1` }}>{group.label}</span>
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

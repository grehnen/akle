import type { CSSProperties } from "react";
import type { DailyOutcome } from "../api/contract";
import { isLoss } from "../api/dailyOutcome";
import "./StatsPanel.css";

/** One bar of a distribution: Perfekt, +0 … +8, 1 ifrån, 2 ifrån or 3+ ifrån. */
export type ChartRow = {
  label: DailyOutcome;
  /** Every result in the row, with and without hints. */
  count: number;
  /** The results in the row that used hints. */
  withHints: number;
  /** What the bar reads, such as the count or a share in %. */
  value: string;
  /** The row holding the player's own result, drawn in its colour. */
  current: boolean;
};

/**
 * Results as a sideways histogram: one bar per row growing right from an axis, the longest row
 * filling it. Each row's results with hints start
 * its bar as an unfilled outline, like hint outlines on the map. `marker` labels the current row,
 * such as _Du_.
 */
export function DistributionChart({
  rows,
  label,
  marker,
}: {
  rows: ChartRow[];
  label: string;
  marker?: string;
}) {
  const most = Math.max(1, ...rows.map((row) => row.count));
  const anyHints = rows.some((row) => row.withHints > 0);
  return (
    <>
      <ol className="stats-distribution" aria-label={label}>
        {rows.map((row) => (
          <li
            key={row.label}
            aria-current={row.current ? "true" : undefined}
            className={rowClass(row.label)}
          >
            <span className="row-label">{row.label}</span>
            <span className="row-track">
              <span
                className={row.count === 0 ? "row-bar row-empty" : "row-bar"}
                data-hints={hintShare(row.count, row.withHints)}
                style={
                  {
                    "--share": row.count / most,
                    "--hinted": row.count === 0 ? 0 : row.withHints / row.count,
                  } as CSSProperties
                }
              >
                {row.value}
              </span>
              {row.current && marker && <span className="row-marker">{marker}</span>}
            </span>
            {row.withHints > 0 && (
              <span className="visually-hidden">, varav {row.withHints} med ledtrådar</span>
            )}
          </li>
        ))}
      </ol>
      {anyHints && (
        <p className="stats-key" aria-hidden="true">
          <span className="stats-key-swatch" />
          Med ledtrådar
        </p>
      )}
    </>
  );
}

function hintShare(count: number, withHints: number): "some" | "all" | undefined {
  if (withHints === 0) return undefined;
  return withHints === count ? "all" : "some";
}

function rowClass(label: DailyOutcome): string {
  if (label === "Perfekt") return "row-perfect";
  return isLoss(label) ? "row-loss" : "row-win";
}

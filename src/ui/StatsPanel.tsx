import { useId } from "react";
import type { Stats } from "../progress/stats";
import { DistributionChart } from "./DistributionChart";
import "./StatsPanel.css";

/**
 * Spelade, Vinst %, the two streaks, the distribution with today's row highlighted, and under a
 * rule the smaller Perfekt %, Utan ledtråd %, Ledtrådar and Senaste 10. Each row's games with
 * hints end its bar as an unfilled outline, like hint outlines on the map.
 * Inside the result view's Min statistik tab the tab already names it, so the heading is only
 * read out.
 */
export function StatsPanel({
  stats,
  hideHeading = false,
}: {
  stats: Stats;
  hideHeading?: boolean;
}) {
  const headingId = useId();
  const figures: Figure[] = [
    ["Spelade", stats.played],
    ["Vinst %", stats.winPercent],
    ["Nuvarande svit", stats.currentStreak],
    ["Längsta svit", stats.longestStreak],
  ];
  const minorFigures: Figure[] = [
    ["Perfekt %", stats.perfectPercent],
    ["Utan ledtråd %", stats.hintFreeWinPercent],
    ["Ledtrådar", stats.hints],
    ["Senaste 10", stats.last10],
  ];

  return (
    <section className="stats" aria-labelledby={headingId}>
      <h3 id={headingId} className={hideHeading ? "visually-hidden" : undefined}>
        Statistik
      </h3>
      <FigureList className="stats-figures" figures={figures} />
      <DistributionChart
        label="Fördelning"
        rows={stats.distribution.map((row) => ({
          label: row.label,
          count: row.games,
          withHints: row.withHints,
          value: String(row.games),
          current: row.today,
        }))}
      />
      <FigureList className="stats-figures stats-figures-minor" figures={minorFigures} />
    </section>
  );
}

export type Figure = [label: string, value: number | string];

export function FigureList({ className, figures }: { className: string; figures: Figure[] }) {
  return (
    <dl className={className}>
      {figures.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

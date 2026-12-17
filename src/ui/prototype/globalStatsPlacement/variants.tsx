/**
 * PROTOTYPE (throwaway) for "Where global stats and the percentile show, and whether past daily
 * trips can be browsed" (#192, map #184). Three variants of the daily result view, switchable
 * with `?variant=A|B|C` and the floating bar (← →):
 *
 *  A "Egen flik"      a new Alla spelare tab; topp X % as a chip in the header; browse past trips
 *                     with a ‹ #n › stepper in that tab; the 8 personal figures as a 2×4 grid.
 *  B "Du | Alla"      one Statistik tab with a Du / Alla spelare switch over the same chart; topp
 *                     X % as a sentence over the tabs; past trips as a list of your trips, each
 *                     opening its pool; the 4 new figures as a smaller second row.
 *  C "I rubriken"     the pool always in the result header as a compact histogram; Statistik
 *                     stays personal, figures grouped; past trips only from the header's
 *                     Statistik button, as a grid of trip numbers.
 *
 * All pool data is stubbed (stubPool.ts). Losses' away is stubbed for past trips.
 */
import { type CSSProperties, useState } from "react";
import { readHistory, type History } from "../../../progress/history";
import type { Stats } from "../../../progress/stats";
import { browserStorage } from "../../../progress/storage";
import { StatsPanel } from "../../StatsPanel";
import {
  extraFigures,
  MIN_PLAYERS_FOR_PERCENTILE,
  percentile,
  type Pool,
  type PoolRowLabel,
  poolRowOf,
  stubHistory,
  stubPool,
} from "./stubPool";
import "./prototype.css";

export const VARIANTS = [
  { key: "A", name: "Egen flik" },
  { key: "B", name: "Du | Alla" },
  { key: "C", name: "I rubriken" },
] as const;
export type VariantKey = (typeof VARIANTS)[number]["key"];

export function currentVariant(): VariantKey | undefined {
  if (!import.meta.env.DEV) return undefined;
  const raw = new URLSearchParams(globalThis.location?.search ?? "").get("variant") ?? "A";
  return VARIANTS.find(({ key }) => key === raw)?.key;
}

/** The real history, padded with stub trips so the figures have something to show. */
export function prototypeHistory(): History {
  const real = readHistory(browserStorage());
  const numbers = Object.keys(real).map(Number);
  const today = numbers.length ? Math.max(...numbers) : 300;
  return { ...stubHistory(today), ...real };
}

export type You = { tripNumber: number; row: PoolRowLabel };

export function youOf(tripNumber: number, history: History, away: number): You | undefined {
  const entry = history[tripNumber];
  return entry && { tripNumber, row: poolRowOf(entry, away) };
}

const pct = (value: number | undefined) => (value === undefined ? "–" : `topp ${value} %`);

// ————————————————————————————————————————— shared pieces

/** The pool as bars, in the personal chart's style, with the player's row marked Du. */
export function PoolChart({
  pool,
  youRow,
  compact = false,
}: {
  pool: Pool;
  youRow?: PoolRowLabel;
  compact?: boolean;
}) {
  const most = Math.max(1, ...pool.rows.map((row) => row.players));
  return (
    <div className={compact ? "stats proto-pool proto-pool--compact" : "stats proto-pool"}>
      <ol className="stats-distribution" aria-label="Alla spelares fördelning">
        {pool.rows.map((row) => {
          const share = pool.players === 0 ? 0 : Math.round((row.players / pool.players) * 100);
          const rowClass =
            row.label === "Perfekt"
              ? "row-perfect"
              : row.label.includes("ifrån")
                ? "row-loss"
                : "row-win";
          return (
            <li
              key={row.label}
              className={rowClass}
              aria-current={row.label === youRow ? "true" : undefined}
            >
              <span className="row-label">{row.label}</span>
              <span className="row-track">
                <span
                  className={row.players === 0 ? "row-bar row-empty" : "row-bar"}
                  data-hints={
                    row.withHints === 0 ? undefined : row.withHints === row.players ? "all" : "some"
                  }
                  style={
                    {
                      "--share": row.players / most,
                      "--hinted": row.players === 0 ? 0 : row.withHints / row.players,
                    } as CSSProperties
                  }
                >
                  {compact ? "" : `${share} %`}
                </span>
                {row.label === youRow && <span className="proto-you">Du</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PoolFigures({ pool, you }: { pool: Pool; you?: PoolRowLabel }) {
  const top = you && percentile(pool, you);
  return (
    <dl className="stats-figures proto-figures-3">
      <div>
        <dt>Spelare</dt>
        <dd>{pool.players.toLocaleString("sv-SE")}</dd>
      </div>
      <div>
        <dt>Vinst %</dt>
        <dd>{pool.winPercent}</dd>
      </div>
      <div>
        <dt>Du</dt>
        <dd>{top !== undefined ? `${top} %` : "–"}</dd>
      </div>
    </dl>
  );
}

function SmallPoolNote({ pool }: { pool: Pool }) {
  return pool.players < MIN_PLAYERS_FOR_PERCENTILE ? (
    <p className="proto-note">
      Procentilen visas när minst {MIN_PLAYERS_FOR_PERCENTILE} har spelat.
    </p>
  ) : null;
}

function Stepper({
  tripNumber,
  today,
  onChange,
}: {
  tripNumber: number;
  today: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="proto-stepper">
      <button type="button" onClick={() => onChange(tripNumber - 1)} disabled={tripNumber <= 1}>
        ‹
      </button>
      <span>
        Resa #{tripNumber}
        {tripNumber === today && " (i dag)"}
      </span>
      <button type="button" onClick={() => onChange(tripNumber + 1)} disabled={tripNumber >= today}>
        ›
      </button>
    </div>
  );
}

// ————————————————————————————————————————— header slot

/** What the variant puts in the result header, under the emoji line. */
export function HeaderExtra({ variant, you }: { variant: VariantKey; you?: You }) {
  if (!you) return null;
  const pool = stubPool(you.tripNumber);
  const top = percentile(pool, you.row);
  if (variant === "A") {
    return top !== undefined ? <span className="proto-chip">{pct(top)}</span> : null;
  }
  if (variant === "C") {
    return (
      <div className="proto-header-pool">
        <div className="proto-header-pool-text">
          <strong>
            {top !== undefined ? pct(top) : you.row.includes("ifrån") ? you.row : "–"}
          </strong>
          <span>
            {pool.players.toLocaleString("sv-SE")} spelare · {pool.winPercent} % vann
          </span>
        </div>
        <PoolChart pool={pool} youRow={you.row} compact />
      </div>
    );
  }
  return null;
}

/** B's sentence between the header and the tabs. */
export function BetweenExtra({ variant, you }: { variant: VariantKey; you?: You }) {
  if (variant !== "B" || !you) return null;
  const pool = stubPool(you.tripNumber);
  const top = percentile(pool, you.row);
  return (
    <p className="proto-sentence">
      {top !== undefined ? (
        <>
          Du är <strong>topp {top} %</strong> av {pool.players.toLocaleString("sv-SE")} spelare i
          dag.
        </>
      ) : (
        <>
          {pool.players.toLocaleString("sv-SE")} spelare i dag, {pool.winPercent} % vann.
        </>
      )}
    </p>
  );
}

// ————————————————————————————————————————— tabs

/** A's extra tab. */
export function GlobalTab({ you, today }: { you?: You; today: number }) {
  const [tripNumber, setTripNumber] = useState(today);
  const history = prototypeHistory();
  const entry = history[tripNumber];
  const youRow = tripNumber === today ? you?.row : entry && poolRowOf(entry);
  const pool = stubPool(tripNumber);
  return (
    <section className="stats">
      <Stepper tripNumber={tripNumber} today={today} onChange={setTripNumber} />
      <PoolFigures pool={pool} you={youRow} />
      <PoolChart pool={pool} youRow={youRow} />
      <SmallPoolNote pool={pool} />
      {!entry && tripNumber !== today && (
        <p className="proto-note">Du spelade inte den här resan.</p>
      )}
    </section>
  );
}

/** The Statistik tab, per variant. */
export function StatsTab({
  variant,
  stats,
  you,
  today,
}: {
  variant: VariantKey;
  stats: Stats;
  you?: You;
  today: number;
}) {
  const history = prototypeHistory();
  const extras = extraFigures(history);
  if (variant === "A") {
    return (
      <>
        <ExtraGrid extras={extras} />
        <StatsPanel stats={stats} hideHeading />
      </>
    );
  }
  if (variant === "B") return <SwitchStats stats={stats} extras={extras} you={you} today={today} />;
  return <GroupedStats stats={stats} extras={extras} />;
}

function ExtraGrid({ extras }: { extras: [string, string][] }) {
  return (
    <dl className="stats-figures proto-extra-grid">
      {extras.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SwitchStats({
  stats,
  extras,
  you,
  today,
}: {
  stats: Stats;
  extras: [string, string][];
  you?: You;
  today: number;
}) {
  const [who, setWho] = useState<"du" | "alla">("alla");
  const [openTrip, setOpenTrip] = useState<number>();
  const history = prototypeHistory();
  const pool = stubPool(today);
  return (
    <div className="proto-switch-stats">
      <div className="proto-segmented" role="group" aria-label="Visa">
        <button type="button" aria-pressed={who === "du"} onClick={() => setWho("du")}>
          Du
        </button>
        <button type="button" aria-pressed={who === "alla"} onClick={() => setWho("alla")}>
          Alla spelare
        </button>
      </div>
      {who === "du" ? (
        <>
          <StatsPanel stats={stats} hideHeading />
          <dl className="proto-secondary">
            {extras.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <section className="stats">
          <PoolFigures pool={pool} you={you?.row} />
          <PoolChart pool={pool} youRow={you?.row} />
          <SmallPoolNote pool={pool} />
        </section>
      )}
      <h4 className="proto-subheading">Dina tidigare resor</h4>
      <ul className="proto-trip-list">
        {Object.entries(history)
          .map(([n, entry]) => [Number(n), entry] as const)
          .filter(([n]) => n !== today)
          .sort(([a], [b]) => b - a)
          .slice(0, 8)
          .map(([n, entry]) => {
            const row = poolRowOf(entry);
            const tripPool = stubPool(n);
            return (
              <li key={n}>
                <button type="button" onClick={() => setOpenTrip(openTrip === n ? undefined : n)}>
                  <span>#{n}</span>
                  <span>{row}</span>
                  <span>{pct(percentile(tripPool, row))}</span>
                  <span aria-hidden="true">{openTrip === n ? "▾" : "▸"}</span>
                </button>
                {openTrip === n && <PoolChart pool={tripPool} youRow={row} />}
              </li>
            );
          })}
      </ul>
    </div>
  );
}

function GroupedStats({ stats, extras }: { stats: Stats; extras: [string, string][] }) {
  const [perfect, hintFree, hints, lastTen] = extras;
  const groups: [string, [string, string | number][]][] = [
    ["Resor", [["Spelade", stats.played], ["Vinst %", stats.winPercent], lastTen!]],
    [
      "Sviter",
      [
        ["Nuvarande", stats.currentStreak],
        ["Längsta", stats.longestStreak],
      ],
    ],
    ["Precision", [perfect!, hintFree!, hints!]],
  ];
  return (
    <section className="stats">
      <div className="proto-groups">
        {groups.map(([title, figures]) => (
          <div key={title} className="proto-group">
            <h4 className="proto-subheading">{title}</h4>
            <dl>
              {figures.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <div className="proto-hide-figures">
        <StatsPanel stats={stats} hideHeading />
      </div>
    </section>
  );
}

// ————————————————————————————————————————— C: past trips from the header's Statistik

/** C's archive, under the personal stats in the header's Statistik modal. */
export function ArchiveGrid({ today }: { today: number }) {
  const history = prototypeHistory();
  const [open, setOpen] = useState<number>();
  const numbers = Array.from({ length: 35 }, (_, i) => today - 34 + i).filter((n) => n >= 1);
  const pool = open !== undefined ? stubPool(open) : undefined;
  const entry = open !== undefined ? history[open] : undefined;
  return (
    <section className="stats proto-archive">
      <h3>Tidigare resor</h3>
      <div className="proto-archive-grid">
        {numbers.map((n) => {
          const e = history[n];
          const kind = !e ? "none" : e.perfect ? "perfect" : e.won ? "won" : "lost";
          return (
            <button
              key={n}
              type="button"
              data-kind={kind}
              aria-pressed={open === n}
              onClick={() => setOpen(open === n ? undefined : n)}
            >
              {n}
            </button>
          );
        })}
      </div>
      {pool && (
        <>
          <p className="proto-sentence">
            Resa #{open}: {pool.players.toLocaleString("sv-SE")} spelare, {pool.winPercent} % vann
            {entry && percentile(pool, poolRowOf(entry)) !== undefined
              ? `, du var ${pct(percentile(pool, poolRowOf(entry)))}`
              : entry
                ? ""
                : ", du spelade inte"}
          </p>
          <PoolChart pool={pool} youRow={entry && poolRowOf(entry)} />
        </>
      )}
    </section>
  );
}

/**
 * PROTOTYPE (throwaway): stub data for "Where global stats and the percentile show" (#192).
 * No server exists yet, so each daily trip's pool is invented from its trip number.
 */
import type { History, HistoryEntry } from "../../../progress/history";

export const POOL_ROW_LABELS = [
  "Perfekt",
  "+0",
  "+1",
  "+2",
  "+3",
  "+4",
  "+5",
  "+6",
  "+7",
  "+8",
  "1 ifrån",
  "2 ifrån",
  "3+ ifrån",
] as const;

export type PoolRowLabel = (typeof POOL_ROW_LABELS)[number];

export type PoolRow = { label: PoolRowLabel; players: number; withHints: number };

export type Pool = {
  tripNumber: number;
  players: number;
  winPercent: number;
  rows: PoolRow[];
};

/** A pool with a bell-ish shape; a few trips (ending in 7) are too small for a percentile. */
export function stubPool(tripNumber: number): Pool {
  const seed = (n: number) => {
    const x = Math.sin(tripNumber * 97 + n * 13) * 10000;
    return x - Math.floor(x);
  };
  const small = tripNumber % 10 === 7;
  const scale = small ? 0.004 : 1 + seed(1) * 1.5;
  const shape = [120, 260, 410, 380, 250, 150, 80, 40, 20, 10, 70, 45, 60];
  const rows = POOL_ROW_LABELS.map((label, index) => {
    const players = Math.round(shape[index]! * scale * (0.7 + seed(index + 2) * 0.6));
    const withHints =
      label === "Perfekt" ? 0 : Math.round(players * (0.1 + seed(index + 30) * 0.3));
    return { label, players, withHints };
  });
  const players = rows.reduce((sum, row) => sum + row.players, 0);
  const wins = rows
    .filter((row) => !row.label.includes("ifrån"))
    .reduce((s, r) => s + r.players, 0);
  return {
    tripNumber,
    players,
    winPercent: players === 0 ? 0 : Math.round((wins / players) * 100),
    rows,
  };
}

export const MIN_PLAYERS_FOR_PERCENTILE = 10;

/** Topp X %: the share at least as good as the player, ties included, rounded up. None for a loss. */
export function percentile(pool: Pool, label: PoolRowLabel): number | undefined {
  if (label.includes("ifrån") || pool.players < MIN_PLAYERS_FOR_PERCENTILE) return undefined;
  const index = POOL_ROW_LABELS.indexOf(label);
  const atLeastAsGood = pool.rows.slice(0, index + 1).reduce((sum, row) => sum + row.players, 0);
  return Math.max(1, Math.ceil((atLeastAsGood / pool.players) * 100));
}

/** The player's pool row. Losses' away is stubbed to "1 ifrån" unless given. */
export function poolRowOf(entry: HistoryEntry, away?: number): PoolRowLabel {
  if (entry.perfect) return "Perfekt";
  if (entry.won) return `+${entry.extra ?? 0}` as PoolRowLabel;
  const distance = away ?? 1;
  return distance >= 3 ? "3+ ifrån" : distance === 2 ? "2 ifrån" : "1 ifrån";
}

/** The four new personal figures from "Which extra personal stats to add" (#190). */
export function extraFigures(history: History): [string, string][] {
  const entries = Object.entries(history)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, entry]) => entry);
  const played = entries.length;
  const pct = (count: number) => (played === 0 ? 0 : Math.round((count / played) * 100));
  const lastTen = entries.slice(-10);
  return [
    ["Perfekt %", String(pct(entries.filter((e) => e.perfect).length))],
    ["Utan ledtråd %", String(pct(entries.filter((e) => e.won && e.hintsUsed === 0).length))],
    ["Ledtrådar", String(entries.reduce((sum, e) => sum + e.hintsUsed, 0))],
    ["Senaste 10", `${lastTen.filter((e) => e.won).length}/${lastTen.length}`],
  ];
}

/** A plausible history so the personal stats aren't empty while judging the layout. */
export function stubHistory(today: number): History {
  const history: History = {};
  for (let n = today - 40; n < today; n += 1) {
    if (n < 1 || n % 9 === 4) continue;
    const r = Math.abs(Math.sin(n * 31)) * 10;
    const won = r > 1.5;
    const perfect = won && r > 8.2;
    const extra = won ? (perfect ? 0 : Math.floor(r % 4)) : null;
    history[n] = {
      won,
      perfect,
      extra,
      hintsUsed: r % 3 > 2 ? 1 : 0,
      emojiLine: won ? "✅🟩✅" : "🟧🟥🟧🟥🟧🟥",
    };
  }
  return history;
}

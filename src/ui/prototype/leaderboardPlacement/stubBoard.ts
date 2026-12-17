/**
 * PROTOTYPE (throwaway, #219): fake leaderboards for a free-play trip link and an itinerary link.
 * Nothing is fetched or stored; every number here is made up, seeded so it's stable per reload.
 */
import type { ModeKind } from "../../../freePlay/linkPayload";
import type { Outcome } from "../../../progress/outcome";

export type VariantKey = "A" | "B" | "C" | "D";

export const VARIANTS: readonly { key: VariantKey; name: string }[] = [
  { key: "A", name: "Topplista-flik" },
  { key: "B", name: "Sektion" },
  { key: "C", name: "Inline topp 3" },
  { key: "D", name: "Egen sida per länk" },
];

export const PROTOTYPE_KEYS = ["variant", "joined", "du", "smeknamn", "differs"] as const;
const STORE_KEY = "akle:prototype-leaderboard";

/**
 * The prototype's params: the address bar's, falling back to the ones last seen this session,
 * since the app tidies a trip link's address down to the link alone.
 */
export function params(): URLSearchParams {
  const stored = new URLSearchParams(globalThis.sessionStorage?.getItem(STORE_KEY) ?? "");
  const url = new URLSearchParams(globalThis.location?.search ?? "");
  for (const key of PROTOTYPE_KEYS) {
    const value = url.get(key);
    if (value !== null) stored.set(key, value);
  }
  globalThis.sessionStorage?.setItem(STORE_KEY, stored.toString());
  return stored;
}

/** The variant in the address bar, `?variant=`; A by default in dev, none in production. */
export function currentVariant(): VariantKey | undefined {
  if (!import.meta.env.DEV) return undefined;
  const key = params().get("variant");
  return VARIANTS.find((variant) => variant.key === key)?.key ?? "A";
}

/** The prototype's state toggles, kept in the address bar so a reload keeps them. */
export type Toggles = {
  /** Gått med (opted in); off shows the Gå med card in place of every board. */
  joined: boolean;
  /** Where the player's own row falls: outside the top 20 (rank 34) or inside it (rank 7). */
  du: "out" | "in";
  /** The player has a Smeknamn; off lists them as Anonym. */
  nickname: boolean;
  /** The server's first result differs from the game on this device. */
  differs: boolean;
};

export function toggles(): Toggles {
  const search = params();
  return {
    joined: search.get("joined") !== "0",
    du: search.get("du") === "in" ? "in" : "out",
    nickname: search.get("smeknamn") !== "0",
    differs: search.get("differs") === "1",
  };
}

export type TripRow = {
  kind: "trip";
  rank: number;
  name: string;
  you: boolean;
  outcome: Outcome;
  score: number;
  /** Tenths of a second; only on a Tidtagning board. */
  time?: number;
  hinted: boolean;
};

export type ItineraryRow = {
  kind: "itinerary";
  rank: number;
  name: string;
  you: boolean;
  won: number;
  of: number;
  score: number;
  /** Tenths of a second over the itinerary's Tidtagning trips, if it has any. */
  time?: number;
};

export type Row = TripRow | ItineraryRow;

export type Board = { players: number; rows: Row[] };

const NICKNAMES = [
  "Modig Lodjursunge 17",
  "Klok Kanelbulle 8",
  "Glad Rörmokare 63",
  "🦔 Igelkotten",
  "Sur Sill 5",
  "Lugn Fjällräv 91",
  "Ivrig Pendlare 12",
  "Kåsan",
  "Pigg Mås 77",
  "Envis Kommunalråd 3",
  "Yr Tjäder 28",
  "Busig Sjötroll 50",
  "Trött Tågvärd 19",
  "Nyfiken Älv 66",
  "Karin_B",
  "Stolt Bäver 4",
  "🚂 Tågnörden",
  "Blyg Hermelin 31",
  "Vild Västgöte 88",
];

/** A seeded random, so the fake board is the same on every reload. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function nameFor(index: number, random: () => number): string {
  // About a third of the pool never picked a Smeknamn.
  if (random() < 0.33) return "Anonym";
  return NICKNAMES[index % NICKNAMES.length]!;
}

/** Shares ranks among tied rows (1, 2, 2, 4), keeping the order the server received them. */
function rank<T extends { rank: number }>(rows: T[], same: (a: T, b: T) => boolean): T[] {
  rows.forEach((row, index) => {
    const previous = rows[index - 1];
    row.rank = previous && same(previous, row) ? previous.rank : index + 1;
  });
  return rows;
}

const YOUR_RANK = { out: 34, in: 7 } as const;

/** A free-play trip link's board, in its mode: wins, then score, then time (Tidtagning only). */
export function tripBoard(mode: ModeKind, { du, nickname }: Toggles): Board {
  const random = seeded(219);
  const players = 87;
  const timed = mode === "tie-breaker";
  const rows: TripRow[] = [];
  for (let index = 0; index < players; index++) {
    // A ladder of results: a few Perfekt, many +0…+3, then a tail of losses.
    const step = index / players;
    const hinted = random() < 0.25;
    let outcome: Outcome;
    let score: number;
    if (step < 0.08 && !hinted) {
      outcome = { kind: "perfect", extra: 0 };
      score = -1;
    } else if (step < 0.75) {
      const extra = Math.floor(step * 6);
      outcome = { kind: "won", extra, hintsUsed: hinted ? 1 : 0 };
      score = extra + (hinted ? 1 : 0);
    } else {
      const away = 1 + Math.floor((step - 0.75) * 10);
      outcome = { kind: "lost", hintsUsed: 0, away, givenUp: random() < 0.5 ? true : undefined };
      score = away * (outcome.givenUp ? 3 : 2) + 2;
    }
    rows.push({
      kind: "trip",
      rank: 0,
      name: nameFor(index, random),
      you: false,
      outcome,
      score,
      time: timed ? 300 + Math.floor(step * 1800 + random() * 120) : undefined,
      hinted,
    });
  }
  // Without tie-breaker times, a score ladder leaves long runs of ties; Tidtagning breaks them.
  rows.sort((a, b) => won(a) - won(b) || a.score - b.score || (a.time ?? 0) - (b.time ?? 0));
  const you = rows[YOUR_RANK[du] - 1]!;
  you.you = true;
  you.name = nickname ? "Snabb Älg 42" : "Anonym";
  return {
    players,
    rows: rank(rows, (a, b) => won(a) === won(b) && a.score === b.score && a.time === b.time),
  };
}

const won = (row: TripRow) => (row.outcome.kind === "lost" ? 1 : 0);

/** An itinerary link's board: by Standing (trips won, then score, then total tie-breaker time). */
export function itineraryBoard(
  tripCount: number,
  hasTieBreaker: boolean,
  { du, nickname }: Toggles,
): Board {
  const random = seeded(184);
  const players = 41;
  const rows: ItineraryRow[] = [];
  for (let index = 0; index < players; index++) {
    const step = index / players;
    const wonCount = Math.max(0, tripCount - Math.floor(step * (tripCount + 1)));
    rows.push({
      kind: "itinerary",
      rank: 0,
      name: nameFor(index + 5, random),
      you: false,
      won: wonCount,
      of: tripCount,
      score: Math.floor(step * 12) + (tripCount - wonCount) * 4 - 1,
      time: hasTieBreaker ? 600 + Math.floor(random() * 4) * 100 : undefined,
    });
  }
  rows.sort((a, b) => b.won - a.won || a.score - b.score || (a.time ?? 0) - (b.time ?? 0));
  const you = rows[Math.min(YOUR_RANK[du], players) - 1]!;
  you.you = true;
  you.name = nickname ? "Snabb Älg 42" : "Anonym";
  return {
    players,
    rows: rank(rows, (a, b) => a.won === b.won && a.score === b.score && a.time === b.time),
  };
}

/** A fresh SVT Duo-style name for the Smeknamn field, which never starts empty. */
export function randomNickname(): string {
  const adjectives = ["Modig", "Snabb", "Klok", "Glad", "Lugn", "Pigg", "Envis", "Nyfiken"];
  const nouns = ["Älg", "Lodjur", "Mås", "Bäver", "Tjäder", "Hermelin", "Pendlare", "Sill"];
  const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;
  return `${pick(adjectives)} ${pick(nouns)} ${1 + Math.floor(Math.random() * 99)}`;
}

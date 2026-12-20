import { RESULTS_FORMAT } from "../api/contract";
import type { SubmittedGame } from "./replay";

/** A submission item, decoded from whichever format it was sent in. */
export type DecodedItem =
  | { kind: "daily"; trip: number; game: SubmittedGame }
  | { kind: "daily-backfill"; trip: number; emojiLine: string; hints: number }
  | { kind: "trip"; link: string; game: SubmittedGame };

type Fields = Record<string, unknown>;

/**
 * One decoder per released item format, as link payloads have (ADR 0007). A shipped decoder
 * never changes: a new shape gets a new format number, and old clients keep being understood.
 * A decoder answers undefined for an item it can't read, which is then rejected.
 */
const DECODERS: Record<number, (item: Fields) => DecodedItem | undefined> = {
  [RESULTS_FORMAT]: (item) => {
    if (item.kind === "trip") return decodeTripItem(item);
    if (!Number.isSafeInteger(item.trip)) return undefined;
    if (item.kind === "daily-backfill") {
      if (!onlyFields(item, ["format", "kind", "trip", "emojiLine", "hints"])) return undefined;
      if (typeof item.emojiLine !== "string" || typeof item.hints !== "number") return undefined;
      return {
        kind: "daily-backfill",
        trip: item.trip as number,
        emojiLine: item.emojiLine,
        hints: item.hints,
      };
    }
    if (item.kind !== "daily") return undefined;
    if (!onlyFields(item, ["format", "kind", "trip", "guesses", "hints"])) return undefined;
    const guesses = codeList(item.guesses);
    if (!guesses || typeof item.hints !== "number") return undefined;
    return {
      kind: "daily",
      trip: item.trip as number,
      game: { guesses, hints: item.hints, givenUp: false },
    };
  },
};

export function decodeItem(item: unknown): DecodedItem | undefined {
  if (typeof item !== "object" || item === null || Array.isArray(item)) return undefined;
  const fields = item as Fields;
  const decode = typeof fields.format === "number" ? DECODERS[fields.format] : undefined;
  return decode?.(fields);
}

/** How many guesses an item holds, counted before anything is decoded or replayed. */
export function guessCount(item: unknown): number {
  const guesses = (item as Fields | null)?.guesses;
  return Array.isArray(guesses) ? guesses.length : 0;
}

const onlyFields = (item: Fields, allowed: string[]) =>
  Object.keys(item).every((key) => allowed.includes(key));

const codeList = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((code) => typeof code === "string") ? value : undefined;

const TRIP_ITEM_KEYS = [
  "format",
  "kind",
  "link",
  "guesses",
  "hints",
  "givenUp",
  "startedAt",
  "wonAt",
  "guessedAt",
  "endedAt",
];

/** A free-play trip item; which timestamps its mode keeps is checked once its link is read. */
function decodeTripItem(item: Fields): DecodedItem | undefined {
  if (!onlyFields(item, TRIP_ITEM_KEYS)) return undefined;
  const { link, hints, givenUp, startedAt, wonAt, guessedAt, endedAt } = item;
  const guesses = codeList(item.guesses);
  if (typeof link !== "string" || !guesses || typeof hints !== "number") return undefined;
  if (givenUp !== undefined && typeof givenUp !== "boolean") return undefined;
  if (![startedAt, wonAt, endedAt].every((stamp) => stamp === undefined || isStamp(stamp))) {
    return undefined;
  }
  if (guessedAt !== undefined && !(Array.isArray(guessedAt) && guessedAt.every(isStamp))) {
    return undefined;
  }
  return {
    kind: "trip",
    link,
    game: {
      guesses,
      hints,
      givenUp: givenUp === true,
      ...(startedAt !== undefined && { startedAt: startedAt as number }),
      ...(wonAt !== undefined && { wonAt: wonAt as number }),
      ...(guessedAt !== undefined && { guessedAt: guessedAt as number[] }),
      ...(endedAt !== undefined && { endedAt: endedAt as number }),
    },
  };
}

const isStamp = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

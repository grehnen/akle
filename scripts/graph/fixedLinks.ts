import Flatbush from "flatbush";
import type { KommunCode } from "../../src/graph/graphVersion";
import type { ConnectedLand } from "./connectedLand";
import { segmentIntersection } from "./landBorders";
import type { Line, Position, SharedBorder } from "./sharedBorders";

/** An OSM way that may carry a fixed link: a road, path or railway. */
export type LinkWay = {
  id: number;
  tags: Readonly<Record<string, string | number | undefined>>;
  line: Line;
};

/**
 * Why a way doesn't make its fixed link qualify: a tag that makes it not public, an end that
 * doesn't reach connected land, or land reached only off the main part of the kommun on that side,
 * as on an exclave.
 */
export type LinkFailure =
  | "access=private"
  | "access=no"
  | "service=driveway"
  | "no-land-end"
  | "exclave-end";

export const linkFailures: readonly LinkFailure[] = [
  "access=private",
  "access=no",
  "service=driveway",
  "no-land-end",
  "exclave-end",
];

export type WayFailure = { way: number; reasons: LinkFailure[] };

export type FixedLink = {
  between: readonly [KommunCode, KommunCode];
  /**
   * The OSM ids of the ways that cross the border, over land or water, ascending: only the passing
   * ways when the link qualifies, every way when it doesn't.
   */
  ways: number[];
  /** The crossing ways that fail, ascending, with why; see {@link qualifies}. */
  failures: WayFailure[];
};

/** A link qualifies, and makes its pair neighbors, when at least one of its ways passes. */
export function qualifies(link: Pick<FixedLink, "ways" | "failures">): boolean {
  return link.failures.length < link.ways.length;
}

type BorderSegment = { pair: number; from: Position; to: Position };
type Crossing = { way: LinkWay; step: number };

/** Whether a way is a road, path or railway. */
function isUsable({ tags }: LinkWay): boolean {
  return tags.highway !== undefined || tags.railway !== undefined;
}

type WayTags = LinkWay["tags"];

/** The tags that make a way not public. */
function notPublicReasons(tags: WayTags): LinkFailure[] {
  const reasons: LinkFailure[] = [];
  if (tags.access === "private") reasons.push("access=private");
  if (tags.access === "no") reasons.push("access=no");
  if (tags.highway === "service" && tags.service === "driveway") reasons.push("service=driveway");
  return reasons;
}

/** Whether a way is public: no tag makes it private. Only public ways join land or carry a link. */
export function isPublicWay(tags: WayTags): boolean {
  return notPublicReasons(tags).length === 0;
}

/** The usable ways' crossings of each border, by the border's index. */
function borderCrossings(
  borders: readonly SharedBorder[],
  ways: readonly LinkWay[],
): Map<number, Crossing[]> {
  const crossingsByPair = new Map<number, Crossing[]>();
  const segments = borderSegments(borders);
  if (segments.length === 0) return crossingsByPair;
  const index = segmentIndex(segments);
  for (const way of ways.filter(isUsable)) {
    for (let step = 0; step + 1 < way.line.length; step++) {
      const [from, to] = [way.line[step], way.line[step + 1]];
      for (const id of index.search(...segmentBounds(from, to))) {
        const segment = segments[id];
        if (segmentIntersection(from, to, segment.from, segment.to) === undefined) continue;
        const crossings = crossingsByPair.get(segment.pair) ?? [];
        crossings.push({ way, step });
        crossingsByPair.set(segment.pair, crossings);
      }
    }
  }
  return crossingsByPair;
}

/** The steps of the ways that cross a border (`"<way id>:<step>"`), which an end doesn't take. */
export function blockedSteps(
  borders: readonly SharedBorder[],
  ways: readonly LinkWay[],
): Set<string> {
  return new Set(
    [...borderCrossings(borders, ways).values()].flat().map(({ way, step }) => `${way.id}:${step}`),
  );
}

/**
 * The pairs of kommuner joined by a road, path or railway: a way that crosses their shared
 * border, over land or water. Each link lists the crossing ways that fail: a way that isn't
 * public, or one that doesn't reach connected land on both sides, in the main part of the kommun
 * on each side. An end follows the ways joined to it without crossing a border (see
 * `ConnectedLand.reach`).
 */
export function findFixedLinks(
  borders: readonly SharedBorder[],
  ways: readonly LinkWay[],
  land: Pick<ConnectedLand, "reach">,
  inMainPart: (code: KommunCode, point: Position) => boolean = () => true,
): FixedLink[] {
  const crossingsByPair = borderCrossings(borders, ways);
  const reachedLand = land.reach;

  return [...crossingsByPair]
    .sort(([a], [b]) => a - b)
    .flatMap(([pair, crossings]): FixedLink[] => {
      const [a, b] = borders[pair].between;
      // A crossing passes when its ends reach land in the main parts of the two kommuner, one on
      // each side. Ends that reach the same kommun's main part only touch the border.
      const outcome = ({ way, step }: Crossing): "pass" | "touch" | LinkFailure => {
        const from = reachedLand(way.line[step]);
        const to = reachedLand(way.line[step + 1]);
        if (from === undefined || to === undefined) return "no-land-end";
        const [fromA, fromB, toA, toB] = [
          inMainPart(a, from),
          inMainPart(b, from),
          inMainPart(a, to),
          inMainPart(b, to),
        ];
        if ((fromA && toB) || (fromB && toA)) return "pass";
        if ((fromA && toA) || (fromB && toB)) return "touch";
        return "exclave-end";
      };
      const byWay = new Map<number, { way: LinkWay; outcomes: ReturnType<typeof outcome>[] }>();
      for (const crossing of crossings) {
        const entry = byWay.get(crossing.way.id) ?? { way: crossing.way, outcomes: [] };
        entry.outcomes.push(outcome(crossing));
        byWay.set(crossing.way.id, entry);
      }
      const crossingWays = [...byWay.values()]
        .filter(({ outcomes }) => outcomes.some((result) => result !== "touch"))
        .sort((x, y) => x.way.id - y.way.id);
      if (crossingWays.length === 0) return [];
      const failures = crossingWays.flatMap(({ way, outcomes }): WayFailure[] => {
        const reasons = notPublicReasons(way.tags);
        if (!outcomes.includes("pass")) {
          reasons.push(outcomes.includes("exclave-end") ? "exclave-end" : "no-land-end");
        }
        return reasons.length > 0 ? [{ way: way.id, reasons }] : [];
      });
      const failing = new Set(failures.map(({ way }) => way));
      const passing = crossingWays.filter(({ way }) => !failing.has(way.id));
      // A link that qualifies lists only its passing ways; most failing ways are tracks.
      return passing.length > 0
        ? [{ between: borders[pair].between, ways: passing.map(({ way }) => way.id), failures: [] }]
        : [
            {
              between: borders[pair].between,
              ways: crossingWays.map(({ way }) => way.id),
              failures,
            },
          ];
    });
}

/** Whether a way crosses any of the borders, to pick the candidates out of every road. */
export function crossesABorder(borders: readonly SharedBorder[]): (way: LinkWay) => boolean {
  const segments = borderSegments(borders);
  if (segments.length === 0) return () => false;
  const index = segmentIndex(segments);
  return ({ line }) => {
    if (line.length < 2) return false;
    const xs = line.map((point) => point[0]);
    const ys = line.map((point) => point[1]);
    if (
      index.search(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)).length === 0
    ) {
      return false;
    }
    for (let step = 0; step + 1 < line.length; step++) {
      const [from, to] = [line[step], line[step + 1]];
      for (const id of index.search(...segmentBounds(from, to))) {
        const segment = segments[id];
        if (segmentIntersection(from, to, segment.from, segment.to) !== undefined) return true;
      }
    }
    return false;
  };
}

function borderSegments(borders: readonly SharedBorder[]): BorderSegment[] {
  return borders.flatMap((border, pair) =>
    border.lines.flatMap((line) =>
      line.slice(1).map((to, index) => ({ pair, from: line[index], to })),
    ),
  );
}

function segmentIndex(segments: readonly BorderSegment[]): Flatbush {
  const index = new Flatbush(segments.length);
  for (const { from, to } of segments) index.add(...segmentBounds(from, to));
  index.finish();
  return index;
}

function segmentBounds(from: Position, to: Position): [number, number, number, number] {
  return [
    Math.min(from[0], to[0]),
    Math.min(from[1], to[1]),
    Math.max(from[0], to[0]),
    Math.max(from[1], to[1]),
  ];
}

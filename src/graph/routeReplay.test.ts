import { describe, expect, test } from "bun:test";
import { committedDataSource } from "../data/committedDataSource";
import type { GraphVersion, KommunCode } from "./graphVersion";
import { parseGraphVersionFiles } from "./graphVersionFiles";
import { cheapestRoute, routeCost, shortestRoute, shortestRouteLengthsFrom } from "./routes";

/*
 * The route search as the engine did it before the 0-1 breadth-first search and indexed
 * kommuner: a Dijkstra outward from `to` over kommun codes, now with a sorted queue. Kept here,
 * frozen, as the reference every replayed game is checked against.
 */

function dijkstraTowards(
  graph: GraphVersion,
  from: KommunCode,
  to: KommunCode,
  enterWeight: (code: KommunCode) => number,
) {
  const canPassThrough = (code: KommunCode) => code === to || !graph.deadEnds.has(code);
  const weightToEnd = new Map<KommunCode, number>([[to, 0]]);
  const settled = new Set<KommunCode>();
  // In order of weight. A kommun is in it again for each lower weight found; the first one counts.
  const queue = [{ code: to, weight: 0 }];
  for (let index = 0; index < queue.length && !settled.has(from); index++) {
    const { code: current, weight: currentWeight } = queue[index]!;
    if (settled.has(current)) continue;
    settled.add(current);
    if (!canPassThrough(current)) continue;
    const weight = currentWeight + enterWeight(current);
    for (const previous of graph.neighbors.get(current) ?? []) {
      if (settled.has(previous) || weight >= (weightToEnd.get(previous) ?? Infinity)) continue;
      weightToEnd.set(previous, weight);
      let position = queue.length;
      while (queue[position - 1]!.weight > weight) position--;
      queue.splice(position, 0, { code: previous, weight });
    }
  }
  return { weightToEnd, canPassThrough, enterWeight };
}

function routeAlong(
  graph: GraphVersion,
  from: KommunCode,
  to: KommunCode,
  { weightToEnd, canPassThrough, enterWeight }: ReturnType<typeof dijkstraTowards>,
): KommunCode[] | undefined {
  if (!weightToEnd.has(from)) return undefined;
  const route = [from];
  let cursor = from;
  while (cursor !== to) {
    const remaining = weightToEnd.get(cursor) as number;
    cursor = [...(graph.neighbors.get(cursor) ?? [])]
      .sort()
      .find(
        (next) =>
          canPassThrough(next) &&
          (weightToEnd.get(next) ?? Infinity) + enterWeight(next) === remaining,
      ) as KommunCode;
    route.push(cursor);
  }
  return route;
}

function cheapestSearch(
  graph: GraphVersion,
  from: KommunCode,
  to: KommunCode,
  known: ReadonlySet<KommunCode>,
) {
  const stepsPerCost = graph.kommuner.size + 1;
  const enterWeight = (code: KommunCode) => (code === to || known.has(code) ? 0 : stepsPerCost) + 1;
  return { ...dijkstraTowards(graph, from, to, enterWeight), stepsPerCost };
}

const reference = {
  routeCost(graph: GraphVersion, from: KommunCode, to: KommunCode, known: ReadonlySet<KommunCode>) {
    const search = cheapestSearch(graph, from, to, known);
    const totalWeight = search.weightToEnd.get(from);
    return totalWeight === undefined ? Infinity : Math.floor(totalWeight / search.stepsPerCost);
  },
  cheapestRoute(
    graph: GraphVersion,
    from: KommunCode,
    to: KommunCode,
    known: ReadonlySet<KommunCode>,
  ) {
    return routeAlong(graph, from, to, cheapestSearch(graph, from, to, known));
  },
  shortestRoute(
    graph: GraphVersion,
    from: KommunCode,
    to: KommunCode,
    guesses: ReadonlySet<KommunCode>,
  ) {
    const stepWeight = graph.kommuner.size + 1;
    const enterWeight = (code: KommunCode) =>
      stepWeight + (code === to || guesses.has(code) ? 0 : 1);
    return routeAlong(graph, from, to, dijkstraTowards(graph, from, to, enterWeight));
  },
};

/** A seeded pseudo-random generator (mulberry32), so every run replays the same games. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type ReplayedGame = { start: KommunCode; destination: KommunCode; guesses: KommunCode[] };

/**
 * Games as players play them: most guesses lie near the trip (within its distance plus two of
 * the start), the rest anywhere, dead ends included.
 */
function playedGames(graph: GraphVersion, count: number, seed: number): ReplayedGame[] {
  const random = seededRandom(seed);
  const codes = [...graph.kommuner.keys()];
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)] as T;
  const games: ReplayedGame[] = [];
  while (games.length < count) {
    const start = pick(codes);
    const destination = pick(codes);
    if (start === destination) continue;
    const lengths = shortestRouteLengthsFrom(graph, start);
    const distance = lengths.get(destination) ?? Infinity;
    const nearby = codes.filter(
      (code) => code !== destination && (lengths.get(code) ?? Infinity) <= distance + 2,
    );
    const guessCount = 1 + Math.floor(random() * 20);
    const guesses = new Set<KommunCode>();
    for (let attempt = 0; guesses.size < guessCount && attempt < guessCount * 4; attempt++) {
      const guess = random() < 0.8 && nearby.length > 0 ? pick(nearby) : pick(codes);
      if (guess !== start && guess !== destination) guesses.add(guess);
    }
    games.push({ start, destination, guesses: [...guesses] });
  }
  return games;
}

type RouteSearch = Pick<typeof reference, "routeCost" | "cheapestRoute" | "shortestRoute">;

/**
 * Everything a game's review asks the route search for, in order: its distance, then for each
 * guess the away before it and the detour costs its feedback is rated by, then the cheapest and
 * shortest routes the result view shows.
 */
function replay(graph: GraphVersion, game: ReplayedGame, search: RouteSearch) {
  const { start, destination } = game;
  const known = new Set([start, destination]);
  const costs = [
    search.routeCost(graph, start, destination, new Set()),
    search.routeCost(graph, start, destination, known),
  ];
  for (const guess of game.guesses) {
    known.add(guess);
    costs.push(
      search.routeCost(graph, start, destination, known),
      search.routeCost(graph, start, guess, known),
      search.routeCost(graph, guess, destination, known),
    );
  }
  return {
    costs,
    cheapestRoute: search.cheapestRoute(graph, start, destination, known),
    shortestRoute: search.shortestRoute(graph, start, destination, new Set(game.guesses)),
  };
}

const versionIds = [
  ...new Bun.Glob("*/version.json").scanSync(
    new URL("../../data/graphs", import.meta.url).pathname,
  ),
]
  .map((path) => path.split("/")[0] as string)
  .sort();
const graphVersions = await Promise.all(
  versionIds.map(async (id) =>
    parseGraphVersionFiles(await committedDataSource.graphVersionFiles(id)),
  ),
);

describe("route search on replayed games", () => {
  for (const [index, graph] of graphVersions.entries()) {
    test(`matches the Dijkstra search on 820 games on ${graph.id}`, () => {
      for (const game of playedGames(graph, 820, index + 1)) {
        expect({
          game,
          ...replay(graph, game, { routeCost, cheapestRoute, shortestRoute }),
        }).toEqual({ game, ...replay(graph, game, reference) });
      }
    });
  }
});

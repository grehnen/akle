import type { GraphVersion, KommunCode } from "./graphVersion";

/**
 * The fewest kommuner outside `known` that a route from `from` to `to` must pass through.
 * Known kommuner are free; dead ends other than the endpoints are never passed through.
 * Returns Infinity when no route exists.
 *
 * Entering a kommun costs 0 or 1, so this is a 0-1 breadth-first search outward from `to` over
 * the graph's kommuner as indices: fast enough to replay a whole itinerary on the Worker.
 */
export function routeCost(
  graph: GraphVersion,
  from: KommunCode,
  to: KommunCode,
  known: ReadonlySet<KommunCode>,
): number {
  const indexed = indexedGraph(graph);
  const fromIndex = indexed.indexOf.get(from);
  const toIndex = indexed.indexOf.get(to);
  if (fromIndex === undefined || toIndex === undefined) return from === to ? 0 : Infinity;

  const knownIndices: number[] = [];
  for (const code of known) {
    const index = indexed.indexOf.get(code);
    if (index !== undefined) knownIndices.push(index);
  }
  // `known` is the graph's shared scratch: it must be all clear again whatever the search does.
  for (const index of knownIndices) indexed.known[index] = 1;
  try {
    return zeroOneSearch(indexed, fromIndex, toIndex);
  } finally {
    for (const index of knownIndices) indexed.known[index] = 0;
  }
}

/**
 * A graph version's kommuner as indices, with flat (CSR) neighbor arrays: the neighbors of
 * kommun `i` are `neighbors[neighborStart[i]]` up to `neighbors[neighborStart[i + 1]]`, in code
 * order, so a route walk takes the first by code at a fork. The typed arrays the searches work in
 * (`known`, `costTo` and the queues) are scratch, allocated once per graph version and shared by
 * every search on it: a search runs to its end synchronously and never starts another, and
 * `known` is left all clear after each.
 */
type IndexedGraph = {
  codes: readonly KommunCode[];
  indexOf: ReadonlyMap<KommunCode, number>;
  neighborStart: Int32Array;
  neighbors: Int32Array;
  deadEnd: Uint8Array;
  known: Uint8Array;
  costTo: Int32Array;
  currentQueue: Int32Array;
  nextQueue: Int32Array;
};

const indexedGraphs = new WeakMap<GraphVersion, IndexedGraph>();

function indexedGraph(graph: GraphVersion): IndexedGraph {
  const cached = indexedGraphs.get(graph);
  if (cached) return cached;

  const codes = [...graph.kommuner.keys()];
  const indexOf = new Map(codes.map((code, index) => [code, index]));
  const neighborStart = new Int32Array(codes.length + 1);
  const neighborIndices: number[] = [];
  const deadEnd = new Uint8Array(codes.length);
  for (const [index, code] of codes.entries()) {
    neighborStart[index] = neighborIndices.length;
    for (const neighbor of [...(graph.neighbors.get(code) ?? [])].sort()) {
      neighborIndices.push(indexOf.get(neighbor) as number);
    }
    deadEnd[index] = graph.deadEnds.has(code) ? 1 : 0;
  }
  neighborStart[codes.length] = neighborIndices.length;

  // A kommun is queued at most once per cost it improves to, which is at most once per
  // incoming neighbor link, so a queue never holds more than the links plus the start.
  const queueLength = neighborIndices.length + 1;
  const indexed: IndexedGraph = {
    codes,
    indexOf,
    neighborStart,
    neighbors: Int32Array.from(neighborIndices),
    deadEnd,
    known: new Uint8Array(codes.length),
    costTo: new Int32Array(codes.length),
    currentQueue: new Int32Array(queueLength),
    nextQueue: new Int32Array(queueLength),
  };
  indexedGraphs.set(graph, indexed);
  return indexed;
}

const UNREACHED = 0x7fffffff;

/**
 * Breadth-first outward from `to`, one cost level at a time: entering a known kommun (or
 * leaving `to`) costs 0 and stays in this level's queue, entering any other costs 1 and goes
 * to the next level's. Returns the cost once `from` is taken off a queue.
 */
function zeroOneSearch(indexed: IndexedGraph, from: number, to: number): number {
  const { neighborStart, neighbors, deadEnd, known, costTo } = indexed;
  costTo.fill(UNREACHED);
  let current = indexed.currentQueue;
  let next = indexed.nextQueue;
  let currentLength = 1;
  let nextLength = 0;
  current[0] = to;
  costTo[to] = 0;
  for (let cost = 0; currentLength > 0; cost++) {
    for (let position = 0; position < currentLength; position++) {
      const kommun = current[position] as number;
      if (costTo[kommun] !== cost) continue;
      if (kommun === from) return cost;
      if (kommun !== to && deadEnd[kommun]) continue;
      const enterCost = kommun === to || known[kommun] ? 0 : 1;
      const costThrough = cost + enterCost;
      for (
        let link = neighborStart[kommun] as number;
        link < (neighborStart[kommun + 1] as number);
        link++
      ) {
        const previous = neighbors[link] as number;
        if (costThrough >= (costTo[previous] as number)) continue;
        costTo[previous] = costThrough;
        if (enterCost === 0) current[currentLength++] = previous;
        else next[nextLength++] = previous;
      }
    }
    [current, next] = [next, current];
    currentLength = nextLength;
    nextLength = 0;
  }
  return Infinity;
}

/** The number of intermediate kommuner on a shortest route (N). */
export function shortestRouteLength(graph: GraphVersion, from: KommunCode, to: KommunCode): number {
  return routeCost(graph, from, to, new Set());
}

/** N from `from` to every other kommun it can reach, as one breadth-first search. */
export function shortestRouteLengthsFrom(
  graph: GraphVersion,
  from: KommunCode,
): Map<KommunCode, number> {
  const steps = new Map<KommunCode, number>([[from, 0]]);
  const queue: KommunCode[] = [from];
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index];
    if (current !== from && graph.deadEnds.has(current)) continue;
    for (const next of graph.neighbors.get(current) ?? []) {
      if (steps.has(next)) continue;
      steps.set(next, (steps.get(current) as number) + 1);
      queue.push(next);
    }
  }
  steps.delete(from);
  return new Map([...steps].map(([code, step]) => [code, step - 1]));
}

/**
 * One cheapest route under `routeCost`, as the list of kommuner from `from` to `to`. Among
 * equally cheap routes it takes the one with the fewest kommuner, then the one whose kommun
 * codes come first, compared in route order from `from`.
 */
export function cheapestRoute(
  graph: GraphVersion,
  from: KommunCode,
  to: KommunCode,
  known: ReadonlySet<KommunCode>,
): KommunCode[] | undefined {
  // A route's weight orders by cost, then by length: cost × stepsPerCost + steps.
  const stepsPerCost = graph.kommuner.size + 1;
  return weightedRoute(graph, from, to, known, (isFree) => (isFree ? 0 : stepsPerCost) + 1);
}

/**
 * One shortest route, as the list of kommuner from `from` to `to`. Among shortest routes it
 * takes the one with the most `guesses` on it, then the one whose kommun codes come first,
 * compared in route order from `from`.
 */
export function shortestRoute(
  graph: GraphVersion,
  from: KommunCode,
  to: KommunCode,
  guesses: ReadonlySet<KommunCode>,
): KommunCode[] | undefined {
  // A route's weight orders by length, then by unguessed kommuner: steps × stepWeight + cost.
  const stepWeight = graph.kommuner.size + 1;
  return weightedRoute(graph, from, to, guesses, (isFree) => stepWeight + (isFree ? 0 : 1));
}

/**
 * The best route from `from` to `to` where entering a kommun weighs `enterWeight(isFree)`, free
 * meaning `to` itself or one of `free`. Walks a finished Dijkstra search from `from`, taking the
 * first neighbor by code at each fork. Dead ends other than the endpoints are never passed through.
 */
function weightedRoute(
  graph: GraphVersion,
  from: KommunCode,
  to: KommunCode,
  free: ReadonlySet<KommunCode>,
  enterWeight: (isFree: boolean) => number,
): KommunCode[] | undefined {
  const indexed = indexedGraph(graph);
  const fromIndex = indexed.indexOf.get(from);
  const toIndex = indexed.indexOf.get(to);
  if (fromIndex === undefined || toIndex === undefined) return from === to ? [from] : undefined;

  const freeWeight = enterWeight(true);
  const paidWeight = enterWeight(false);
  const enterWeights = new Int32Array(indexed.codes.length).fill(paidWeight);
  enterWeights[toIndex] = freeWeight;
  for (const code of free) {
    const index = indexed.indexOf.get(code);
    if (index !== undefined) enterWeights[index] = freeWeight;
  }

  const weightToEnd = dijkstraTowards(indexed, fromIndex, toIndex, enterWeights);
  if (weightToEnd[fromIndex] === UNREACHED) return undefined;
  const { neighborStart, neighbors, deadEnd, codes } = indexed;
  const route = [from];
  let cursor = fromIndex;
  while (cursor !== toIndex) {
    const remaining = weightToEnd[cursor] as number;
    for (
      let link = neighborStart[cursor] as number;
      link < (neighborStart[cursor + 1] as number);
      link++
    ) {
      const next = neighbors[link] as number;
      if (next !== toIndex && deadEnd[next]) continue;
      if ((weightToEnd[next] as number) === UNREACHED) continue;
      if ((weightToEnd[next] as number) + (enterWeights[next] as number) !== remaining) continue;
      cursor = next;
      break;
    }
    route.push(codes[cursor] as KommunCode);
  }
  return route;
}

/**
 * Dijkstra outward from `to`, stopping once `from` is settled: the weight of the best route
 * from each settled kommun to `to`, where entering kommun `i` weighs `enterWeights[i]`. Dead ends
 * other than the endpoints are never passed through. Kommuner it never reached are `UNREACHED`.
 */
function dijkstraTowards(
  indexed: IndexedGraph,
  from: number,
  to: number,
  enterWeights: Int32Array,
): Int32Array {
  const { neighborStart, neighbors, deadEnd, codes } = indexed;
  const weightToEnd = new Int32Array(codes.length).fill(UNREACHED);
  const settled = new Uint8Array(codes.length);
  const frontier = new MinHeap(neighbors.length + 1);
  weightToEnd[to] = 0;
  frontier.push(0, to);
  while (frontier.size > 0 && !settled[from]) {
    const current = frontier.pop();
    if (settled[current]) continue;
    settled[current] = 1;
    if (current !== to && deadEnd[current]) continue;
    const weight = (weightToEnd[current] as number) + (enterWeights[current] as number);
    for (
      let link = neighborStart[current] as number;
      link < (neighborStart[current + 1] as number);
      link++
    ) {
      const previous = neighbors[link] as number;
      if (settled[previous] || weight >= (weightToEnd[previous] as number)) continue;
      weightToEnd[previous] = weight;
      frontier.push(weight, previous);
    }
  }
  return weightToEnd;
}

/** A binary min-heap of kommun indices by weight; a kommun may be pushed again at a lower weight. */
class MinHeap {
  private readonly weights: Int32Array;
  private readonly items: Int32Array;
  size = 0;

  constructor(capacity: number) {
    this.weights = new Int32Array(capacity);
    this.items = new Int32Array(capacity);
  }

  push(weight: number, item: number): void {
    let position = this.size++;
    while (position > 0) {
      const parent = (position - 1) >> 1;
      if ((this.weights[parent] as number) <= weight) break;
      this.weights[position] = this.weights[parent] as number;
      this.items[position] = this.items[parent] as number;
      position = parent;
    }
    this.weights[position] = weight;
    this.items[position] = item;
  }

  /** Takes off the item with the lowest weight. */
  pop(): number {
    const top = this.items[0] as number;
    const lastWeight = this.weights[--this.size] as number;
    const lastItem = this.items[this.size] as number;
    let position = 0;
    for (;;) {
      let child = 2 * position + 1;
      if (child >= this.size) break;
      if (
        child + 1 < this.size &&
        (this.weights[child + 1] as number) < (this.weights[child] as number)
      )
        child++;
      if ((this.weights[child] as number) >= lastWeight) break;
      this.weights[position] = this.weights[child] as number;
      this.items[position] = this.items[child] as number;
      position = child;
    }
    this.weights[position] = lastWeight;
    this.items[position] = lastItem;
    return top;
  }
}

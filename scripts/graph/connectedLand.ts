import { PolygonIndex, polygonsOf, sphericalArea } from "./landBorders";
import type { AreaGeometry, Line, Position } from "./sharedBorders";

/**
 * Where land is: land polygons (everything outside them is sea) and the lakes to leave out. River
 * areas are part of the land. Each land polygon must be a whole landmass; an island in a lake is a
 * hole of that lake.
 */
export type LandWaterMask = {
  land: readonly AreaGeometry[];
  lakes: readonly AreaGeometry[];
};

/** A way an end can walk; only a public one joins landmasses. */
export type LandWay = { id: number; line: Line; isPublic: boolean };

export type ConnectedLand = {
  /** Whether a point inside a landmass, away from its edge, is on connected land. */
  contains: (point: Position) => boolean;
  /** Whether a point on the edge of a landmass, within 0.1 m, is on connected land. */
  touches: (point: Position) => boolean;
  /** Where along a segment (0–1) it crosses the edge of a landmass or lake. */
  crossings: (from: Position, to: Position) => number[];
  /**
   * The nearest point on connected land that `start` reaches along public ways without taking a
   * blocked step, or undefined.
   */
  reach: (start: Position) => Position | undefined;
};

/** How close (degrees, about 0.1 m) an edge must pass to a point that touches land. */
const touchTolerance = 1e-6;
const sampledLakeVertices = 8;

/**
 * Connected land: the largest landmass plus every landmass joined to it by public ways, directly or
 * through other landmasses. A landmass is a land polygon or an island in a lake. A public way joins
 * the landmasses of all the points it and the public ways joined to it pass through, so a bridge
 * whose end lies in the water still joins. `blocked` lists the steps (`"<way id>:<step>"`) that
 * cross a border; a way joins land across them, but `reach` doesn't take them.
 */
export function connectLand(
  mask: LandWaterMask,
  ways: readonly LandWay[],
  blocked: ReadonlySet<string> = new Set(),
): ConnectedLand {
  const asPolygon = (coordinates: Position[][]): AreaGeometry => ({ type: "Polygon", coordinates });
  const landPolygons = mask.land.flatMap(polygonsOf).map(asPolygon);
  const islandPolygons = mask.lakes
    .flatMap(polygonsOf)
    .flatMap(([, ...holes]) => holes)
    .map((ring) => asPolygon([ring]));
  const landmassCount = landPolygons.length + islandPolygons.length;
  const landIndex = new PolygonIndex(landPolygons);
  const islandIndex = new PolygonIndex(islandPolygons);
  const lakeIndex = new PolygonIndex(mask.lakes);
  const islandAreas = islandPolygons.map(sphericalArea);
  const islandLandmass = (island: number) => landPolygons.length + island;

  const hostLandmass = (point: Position): number | undefined => {
    const island = smallest(islandIndex.containing(point), islandAreas);
    if (island !== undefined) return islandLandmass(island);
    return landIndex.containing(point)[0];
  };
  const landmassAt = (point: Position): number | undefined =>
    lakeIndex.contains(point) ? undefined : hostLandmass(point);

  const hostsOfLake = new Map<number, number[]>();
  const lakeHosts = (lake: number): number[] => {
    let hosts = hostsOfLake.get(lake);
    if (!hosts) {
      const ring = polygonsOf(mask.lakes[lake]).map(([outer]) => outer);
      const vertices = ring.flatMap((outer) =>
        Array.from({ length: sampledLakeVertices }, (_, sample) => {
          return outer[Math.floor((sample * (outer.length - 1)) / sampledLakeVertices)];
        }),
      );
      hosts = [...new Set(vertices.map(hostLandmass).filter((host) => host !== undefined))];
      hostsOfLake.set(lake, hosts);
    }
    return hosts;
  };
  const landmassesTouching = (point: Position): number[] => {
    const touched = new Set<number>();
    const own = landmassAt(point);
    if (own !== undefined) touched.add(own);
    for (const { polygon } of landIndex.edgesNear(point, touchTolerance)) touched.add(polygon);
    for (const { polygon } of islandIndex.edgesNear(point, touchTolerance)) {
      touched.add(islandLandmass(polygon));
    }
    for (const { polygon, outer } of lakeIndex.edgesNear(point, touchTolerance)) {
      if (outer) lakeHosts(polygon).forEach((host) => touched.add(host));
    }
    return [...touched];
  };

  const mainland = largestIndex(landPolygons.map(sphericalArea));
  const crossesEdge = (from: Position, to: Position) =>
    landIndex.crossings(from, to).length > 0 || lakeIndex.crossings(from, to).length > 0;

  const vertexIds = new Map<number, number>();
  const points: Position[] = [];
  const idOf = (point: Position) => {
    const key = vertexKey(point);
    let id = vertexIds.get(key);
    if (id === undefined) {
      id = points.length;
      vertexIds.set(key, id);
      points.push(point);
    }
    return id;
  };
  const steps: { from: number; to: number; blocked: boolean; isPublic: boolean }[] = [];
  for (const way of ways) {
    for (let step = 0; step + 1 < way.line.length; step++) {
      steps.push({
        from: idOf(way.line[step]),
        to: idOf(way.line[step + 1]),
        blocked: blocked.has(`${way.id}:${step}`),
        isPublic: way.isPublic,
      });
    }
  }

  // A region is joined by unblocked steps that stay clear of every landmass edge, so it lies on
  // one landmass or in the water. `reachable` also takes steps over the edges; `joined` takes the
  // blocked ones too.
  const region = new UnionFind(points.length);
  const reachable = new UnionFind(points.length);
  const joined = new UnionFind(points.length);
  for (const { from, to, blocked: isBlocked, isPublic } of steps) {
    if (isPublic) joined.union(from, to);
    if (isBlocked) continue;
    reachable.union(from, to);
    if (!crossesEdge(points[from], points[to])) region.union(from, to);
  }

  const landmassOfRegion = new Map<number, number | undefined>();
  const landmassOf = (vertex: number) => {
    const root = region.find(vertex);
    if (!landmassOfRegion.has(root)) landmassOfRegion.set(root, landmassAt(points[root]));
    return landmassOfRegion.get(root);
  };

  const regionsBy = (groups: UnionFind) => {
    const regions = new Map<number, number[]>();
    for (let vertex = 0; vertex < points.length; vertex++) {
      if (region.find(vertex) !== vertex) continue;
      const group = groups.find(vertex);
      const list = regions.get(group);
      if (list) list.push(vertex);
      else regions.set(group, [vertex]);
    }
    return regions;
  };
  const connection = new UnionFind(landmassCount);
  for (const regions of regionsBy(joined).values()) {
    const landmasses = regions
      .map(landmassOf)
      .filter((landmass): landmass is number => landmass !== undefined);
    for (const landmass of landmasses) connection.union(landmasses[0], landmass);
  }
  const isConnected = (landmass: number | undefined): landmass is number =>
    landmass !== undefined &&
    mainland !== undefined &&
    connection.find(landmass) === connection.find(mainland);

  let regionsByReachable: Map<number, number[]> | undefined;
  return {
    contains: (point) => isConnected(landmassAt(point)),
    touches: (point) => landmassesTouching(point).some(isConnected),
    crossings: (from, to) =>
      [...new Set([...landIndex.crossings(from, to), ...lakeIndex.crossings(from, to)])].sort(
        (a, b) => a - b,
      ),
    reach: (start) => {
      const vertex = vertexIds.get(vertexKey(start));
      if (vertex === undefined) return isConnected(landmassAt(start)) ? start : undefined;
      if (isConnected(landmassOf(vertex))) return start;
      regionsByReachable ??= regionsBy(reachable);
      let nearest: Position | undefined;
      let nearestDistance = Infinity;
      for (const regionRoot of regionsByReachable.get(reachable.find(vertex)) ?? []) {
        if (!isConnected(landmassOf(regionRoot))) continue;
        const point = points[regionRoot];
        const distance = (point[0] - start[0]) ** 2 + (point[1] - start[1]) ** 2;
        if (distance < nearestDistance) {
          nearest = point;
          nearestDistance = distance;
        }
      }
      return nearest;
    },
  };
}

function smallest(items: readonly number[], areas: readonly number[]): number | undefined {
  return items.reduce<number | undefined>(
    (best, item) => (best === undefined || areas[item] < areas[best] ? item : best),
    undefined,
  );
}

function largestIndex(areas: readonly number[]): number | undefined {
  return areas.reduce<number | undefined>(
    (best, area, index) => (best === undefined || area > areas[best] ? index : best),
    undefined,
  );
}

/** A point rounded to 0.1 m, so a vertex shared by two ways is one vertex. */
function vertexKey(point: Position): number {
  return Math.round(point[0] * 1e6) * 2 ** 27 + Math.round(point[1] * 1e6);
}

class UnionFind {
  private readonly parent: Int32Array;

  constructor(size: number) {
    this.parent = Int32Array.from({ length: size }, (_, index) => index);
  }

  find(item: number): number {
    while (this.parent[item] !== item) {
      this.parent[item] = this.parent[this.parent[item]];
      item = this.parent[item];
    }
    return item;
  }

  union(a: number, b: number): void {
    this.parent[this.find(a)] = this.find(b);
  }
}

import { describe, expect, test } from "bun:test";
import { connectLand } from "./connectedLand";
import type { AreaGeometry } from "./sharedBorders";

const box = (west: number, south: number, east: number, north: number): AreaGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});

const way = (id: number, ...line: number[][]) => ({ id, line, isPublic: true });
const privateWay = (id: number, ...line: number[][]) => ({ id, line, isPublic: false });

// A mainland, and two islands in the sea east of it, one beyond the other.
const mainland = box(0, 0, 10, 10);
const nearIsland = box(12, 4, 13, 5);
const farIsland = box(15, 4, 16, 5);
const seaMask = { land: [farIsland, mainland, nearIsland], lakes: [] };

describe("connectLand", () => {
  test("the largest landmass is connected and an island with no public way to it isn't", () => {
    const land = connectLand(seaMask, []);
    expect(land.contains([5, 5])).toBe(true);
    expect(land.contains([12.5, 4.5])).toBe(false);
  });

  test("a public way across the water connects an island, and through it the next island", () => {
    const land = connectLand(seaMask, [
      way(1, [9, 4.5], [11, 4.5], [12.5, 4.5]),
      way(2, [12.5, 4.5], [14, 4.5], [15.5, 4.5]),
    ]);
    expect(land.contains([12.5, 4.5])).toBe(true);
    expect(land.contains([15.5, 4.5])).toBe(true);
  });

  test("a way between two islands doesn't connect them to the mainland", () => {
    const land = connectLand(seaMask, [way(1, [12.5, 4.5], [14, 4.5], [15.5, 4.5])]);
    expect(land.contains([12.5, 4.5])).toBe(false);
    expect(land.contains([15.5, 4.5])).toBe(false);
  });

  test("a way that isn't public doesn't connect an island", () => {
    const land = connectLand(seaMask, [privateWay(1, [9, 4.5], [11, 4.5], [12.5, 4.5])]);
    expect(land.contains([12.5, 4.5])).toBe(false);
  });

  test("a way that crosses a border still connects, as the blocked steps only keep an end on its side", () => {
    const land = connectLand(seaMask, [way(1, [9, 4.5], [11, 4.5], [12.5, 4.5])], new Set(["1:1"]));
    expect(land.contains([12.5, 4.5])).toBe(true);
  });

  test("water isn't land, and neither is the sea", () => {
    const land = connectLand({ land: [mainland], lakes: [box(2, 2, 4, 4)] }, []);
    expect(land.contains([3, 3])).toBe(false);
    expect(land.contains([11, 5])).toBe(false);
    expect(land.contains([1, 1])).toBe(true);
  });

  describe("islands in a lake", () => {
    const lakeWithIsland: AreaGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [2, 2],
          [8, 2],
          [8, 8],
          [2, 8],
          [2, 2],
        ],
        [
          [4, 4],
          [4, 6],
          [6, 6],
          [6, 4],
          [4, 4],
        ],
      ],
    };
    const lakeMask = { land: [mainland], lakes: [lakeWithIsland] };

    test("an island in a lake is land of its own, connected only by a public way", () => {
      expect(connectLand(lakeMask, []).contains([5, 5])).toBe(false);
      const joined = connectLand(lakeMask, [way(1, [1, 5], [3, 5], [5, 5])]);
      expect(joined.contains([5, 5])).toBe(true);
      expect(joined.contains([3, 5])).toBe(false);
    });

    test("a way along the shore doesn't connect the island", () => {
      const land = connectLand(lakeMask, [way(1, [1, 1], [9, 1], [9, 9])]);
      expect(land.contains([5, 5])).toBe(false);
    });
  });

  describe("touches", () => {
    test("a point on the shore of connected land touches it, within 0.1 m", () => {
      const land = connectLand(seaMask, []);
      expect(land.touches([10, 5])).toBe(true);
      expect(land.touches([10.0000005, 5])).toBe(true);
      expect(land.touches([10.001, 5])).toBe(false);
    });

    test("a point on the shore of an island touches it only when the island is connected", () => {
      expect(connectLand(seaMask, []).touches([12, 4.5])).toBe(false);
      const joined = connectLand(seaMask, [way(1, [9, 4.5], [11, 4.5], [12.5, 4.5])]);
      expect(joined.touches([12, 4.5])).toBe(true);
    });

    test("a point on the edge of a lake touches the land around it", () => {
      const land = connectLand({ land: [mainland], lakes: [box(2, 2, 4, 4)] }, []);
      expect(land.touches([2, 3])).toBe(true);
    });
  });

  describe("crossings", () => {
    test("a segment crosses the edges of land and lakes", () => {
      const land = connectLand({ land: [mainland], lakes: [box(2, 2, 4, 4)] }, []);
      expect(land.crossings([1, 3], [5, 3])).toEqual([0.25, 0.75]);
    });
  });

  describe("reach", () => {
    test("a point on connected land reaches itself", () => {
      const land = connectLand(seaMask, [way(1, [8, 5], [9, 5])]);
      expect(land.reach([9, 5])).toEqual([9, 5]);
    });

    test("an end in the water reaches the nearest connected land along the ways joined to it", () => {
      const land = connectLand(seaMask, [
        way(1, [9, 4.5], [11, 4.5]),
        way(2, [11, 4.5], [11.5, 3]),
      ]);
      expect(land.reach([11.5, 3])).toEqual([9, 4.5]);
    });

    test("an end walks a way that isn't public, though it joins nothing", () => {
      const land = connectLand(seaMask, [privateWay(1, [9, 4.5], [11, 4.5])]);
      expect(land.reach([11, 4.5])).toEqual([9, 4.5]);
    });

    test("an end that reaches only an unconnected island reaches no land", () => {
      const land = connectLand(seaMask, [way(1, [11, 4.5], [12.5, 4.5])]);
      expect(land.reach([11, 4.5])).toBeUndefined();
    });

    test("a way to an island connects it, so an end on it reaches land", () => {
      const land = connectLand(seaMask, [way(1, [9, 4.5], [10.5, 4.5], [12.5, 4.5])]);
      expect(land.reach([10.5, 4.5])).toEqual([9, 4.5]);
      expect(land.reach([12.5, 4.5])).toEqual([12.5, 4.5]);
    });

    test("an end doesn't take a step that crosses a border, so it reaches the land on its own side", () => {
      const ways = [way(1, [9, 4.5], [11, 4.5], [12.5, 4.5])];
      expect(connectLand(seaMask, ways, new Set(["1:0"])).reach([11, 4.5])).toEqual([12.5, 4.5]);
      expect(connectLand(seaMask, ways, new Set(["1:1"])).reach([11, 4.5])).toEqual([9, 4.5]);
    });
  });
});

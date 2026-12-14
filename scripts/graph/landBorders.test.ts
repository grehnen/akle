import { describe, expect, test } from "bun:test";
import { connectLand, type LandWaterMask, type LandWay } from "./connectedLand";
import { measureLandBorders } from "./landBorders";
import type { Feature } from "./osmTools";
import { isInlandWater } from "./shapes";
import type { AreaGeometry, SharedBorder } from "./sharedBorders";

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

const measure = (
  borders: SharedBorder[],
  mask: LandWaterMask,
  onExclave?: (code: string, from: number[], to: number[]) => boolean,
  ways: LandWay[] = [],
) => measureLandBorders(borders, connectLand(mask, ways), onExclave);

// Along the equator one degree of longitude is 111,195 m on a sphere of radius 6,371,008.8 m.
const border: SharedBorder = {
  between: ["0001", "0002"],
  lines: [
    [
      [0, 0],
      [1, 0],
    ],
  ],
};

describe("measureLandBorders", () => {
  test("counts only the parts of a border on land and outside lakes, and points at the longest", () => {
    const measured = measure([border], {
      land: [box(-1, -1, 0.6, 1)],
      lakes: [box(0.25, -1, 0.5, 1)],
    });
    expect(measured).toEqual([
      {
        between: ["0001", "0002"],
        landLength: 38918,
        exclaveOf: [],
        at: [0.125, 0],
      },
    ]);
  });

  test("a border running only through a lake or the sea has no length on land; it points at its longest segment", () => {
    const measured = measure([border], {
      land: [box(-1, -1, 0.5, 1), box(0.7, -1, 2, 1)],
      lakes: [
        {
          type: "Polygon",
          coordinates: [
            [
              [-0.5, -0.5],
              [0.6, -0.5],
              [0.6, 0.5],
              [-0.5, 0.5],
              [-0.5, -0.5],
            ],
          ],
        },
        box(0.65, -1, 1.5, 1),
      ],
    });
    expect(measured).toEqual([
      {
        between: ["0001", "0002"],
        landLength: 0,
        exclaveOf: [],
        at: [0.5, 0],
      },
    ]);
  });

  describe("landmasses", () => {
    const lakeWithIsland: AreaGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [0.2, -1],
          [0.8, -1],
          [0.8, 1],
          [0.2, 1],
          [0.2, -1],
        ],
        [
          [0.4, -0.5],
          [0.4, 0.5],
          [0.5, 0.5],
          [0.5, -0.5],
          [0.4, -0.5],
        ],
      ],
    };
    const lakeMask = { land: [box(-1, -1, 2, 1)], lakes: [lakeWithIsland] };
    const bridgeToIsland = {
      id: 1,
      isPublic: true,
      line: [
        [0.1, 0.8],
        [0.3, 0.8],
        [0.45, 0.2],
        [0.45, 0],
      ],
    };

    test("an island in a lake with no public way to it isn't on land", () => {
      const [measured] = measure([border], lakeMask);
      expect(measured).toMatchObject({ landLength: 44478, at: [0.1, 0] });
    });

    test("an island in a lake joined by a public way is on land", () => {
      const [measured] = measure([border], lakeMask, undefined, [bridgeToIsland]);
      expect(measured.landLength).toBe(55598);
    });

    test("an island in the sea counts once a public way joins it to the mainland", () => {
      const sea = { land: [box(-1, -1, 0.5, 1), box(0.6, -0.1, 0.9, 0.1)], lakes: [] };
      expect(measure([border], sea)[0].landLength).toBe(55598);
      const way = {
        id: 1,
        isPublic: true,
        line: [
          [0.4, 0],
          [0.7, 0],
        ],
      };
      expect(measure([border], sea, undefined, [way])[0].landLength).toBe(88956);
    });
  });

  describe("exclaves", () => {
    const exclaveBorder: SharedBorder = {
      between: ["0001", "0002"],
      lines: [
        [
          [0, 0],
          [0.5, 0],
          [1, 0],
        ],
      ],
    };
    const firstHalfOn =
      (code: string) =>
      (kommun: string, from: number[]): boolean =>
        kommun === code && from[0] === 0;

    test("names the kommun whose exclave holds the whole land border, whatever lies in water", () => {
      const [measured] = measure(
        [exclaveBorder],
        { land: [box(-1, -1, 0.5, 1)], lakes: [] },
        firstHalfOn("0002"),
      );
      expect(measured).toMatchObject({ landLength: 55598, exclaveOf: ["0002"] });
    });

    test("names none when part of the land border lies off the exclave", () => {
      const [measured] = measure(
        [exclaveBorder],
        { land: [box(-1, -1, 0.6, 1)], lakes: [] },
        firstHalfOn("0001"),
      );
      expect(measured).toMatchObject({ exclaveOf: [] });
    });

    test("names both kommuner when the land border joins two exclaves, and none without land", () => {
      const onAnyExclave = () => true;
      const [joined] = measure(
        [exclaveBorder],
        { land: [box(-1, -1, 2, 1)], lakes: [] },
        onAnyExclave,
      );
      expect(joined.exclaveOf).toEqual(["0001", "0002"]);
      const [inWater] = measure([exclaveBorder], { land: [], lakes: [] }, onAnyExclave);
      expect(inWater.exclaveOf).toEqual([]);
    });
  });

  test("a river area is land and a lake is water in the mask the build makes", () => {
    const waterFeature = (kind: string, geometry: AreaGeometry): Feature => ({
      type: "Feature",
      properties: { natural: "water", water: kind },
      geometry,
    });
    const lakes = [
      waterFeature("river", box(0.2, -1, 0.3, 1)),
      waterFeature("lake", box(0.5, -1, 0.6, 1)),
    ]
      .filter(isInlandWater)
      .map((feature) => feature.geometry);
    const [measured] = measure([border], { land: [box(-1, -1, 2, 1)], lakes });
    // The lake takes 0.1° of the 1° border; the river takes nothing.
    expect(measured.landLength).toBe(Math.round(111195 * 0.9));
    expect(lakes).toHaveLength(1);
  });
});

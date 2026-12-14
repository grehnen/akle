import { describe, expect, test } from "bun:test";
import { connectLand, type LandWaterMask } from "./connectedLand";
import {
  blockedSteps,
  crossesABorder,
  findFixedLinks,
  isPublicWay,
  qualifies,
  type LinkFailure,
  type LinkWay,
} from "./fixedLinks";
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

// Two kommuner either side of the line x = 0, from y = 0 to y = 10. A strait runs across the
// border between y = 4 and y = 6; elsewhere the border is on land.
const border: SharedBorder = {
  between: ["0001", "0002"],
  lines: [
    [
      [0, 0],
      [0, 10],
    ],
  ],
};
const mask = { land: [box(-5, 0, 5, 4), box(-5, 6, 5, 10)], lakes: [] };

// A way from the land south of the strait across the border at height y to the land north of it.
const way = (id: number, y: number, tags: LinkWay["tags"] = {}): LinkWay => ({
  id,
  tags: { highway: "primary", bridge: "yes", ...tags },
  line: [
    [-1, 3],
    [-1, y],
    [1, y],
    [1, 7],
  ],
});

const road = (id: number, line: LinkWay["line"], tags: LinkWay["tags"] = {}): LinkWay => ({
  id,
  tags: { highway: "residential", bridge: "yes", ...tags },
  line,
});

// A bridge over the strait away from the border, which joins the land north of it to the land
// south of it, the larger.
const connector = road(100, [
  [3, 3],
  [3, 7],
]);

// An island of about 0.4 km² in the strait, just east of the border.
const eastIslet = box(0.001, 4.998, 0.009, 5.002);

/** The fixed links of `ways`, which join land with `network` and the connector: the public ones. */
function linksOf(
  ways: LinkWay[],
  {
    land = mask,
    network = [],
    inMainPart,
    borders = [border],
  }: {
    land?: LandWaterMask;
    network?: LinkWay[];
    inMainPart?: (code: string, point: number[]) => boolean;
    borders?: SharedBorder[];
  } = {},
) {
  const landWays = [...ways, ...network, connector].map(({ id, line, tags }) => ({
    id,
    line,
    isPublic: isPublicWay(tags),
  }));
  const connected = connectLand(land, landWays, blockedSteps(borders, ways));
  return findFixedLinks(borders, ways, connected, inMainPart);
}

describe("findFixedLinks", () => {
  test("a way crossing a border over water links the two kommuner", () => {
    expect(linksOf([way(7, 5)])).toEqual([{ between: ["0001", "0002"], ways: [7], failures: [] }]);
  });

  test("a road crossing the border on land links the two kommuner too", () => {
    expect(linksOf([way(7, 2, { bridge: undefined })])).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [] },
    ]);
  });

  test("a way whose end reaches land only on an exclave fails", () => {
    // 0002's main part is the strip 0 < x < 0.5; the land the way reaches at x = 1 is an exclave.
    const offMainPart = (code: string, [x]: number[]) =>
      code === "0001" ? x < 0 : x > 0 && x < 0.5;
    expect(linksOf([way(7, 2)], { inMainPart: offMainPart })).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [{ way: 7, reasons: ["exclave-end"] }] },
    ]);
  });

  test("a way must reach each kommun's main part on its own side", () => {
    const onlyFirst = (code: string, [x]: number[]) => code === "0001" && x < 0;
    expect(linksOf([way(7, 2)], { inMainPart: onlyFirst })).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [{ way: 7, reasons: ["exclave-end"] }] },
    ]);
  });

  test("a way that touches the border and turns back crosses nothing", () => {
    const sides = (code: string, [x]: number[]) => (code === "0001" ? x <= 0 : x > 0);
    const touching = road(3, [
      [-1, 2],
      [0, 2],
      [-1, 2.5],
    ]);
    expect(linksOf([touching], { inMainPart: sides })).toEqual([]);
    const through = road(4, [
      [-1, 2],
      [0, 2],
      [1, 2],
    ]);
    expect(linksOf([touching, through], { inMainPart: sides })).toEqual([
      { between: ["0001", "0002"], ways: [4], failures: [] },
    ]);
  });

  test("an end doesn't reach land by crossing another border on land", () => {
    // 0002 is split by a second border at x = 0.5, south of the strait.
    const second: SharedBorder = {
      between: ["0002", "0003"],
      lines: [
        [
          [0.5, 0],
          [0.5, 4.5],
        ],
      ],
    };
    const pier = road(3, [
      [-1, 3],
      [-1, 4.5],
      [0.3, 4.5],
    ]);
    const toLand = road(4, [
      [0.3, 4.5],
      [0.3, 4.6],
      [1, 3],
    ]);
    const links = linksOf([pier, toLand], { borders: [border, second] });
    expect(links.find((link) => link.between.join() === "0001,0002")).toEqual({
      between: ["0001", "0002"],
      ways: [3],
      failures: [{ way: 3, reasons: ["no-land-end"] }],
    });
  });

  test("a way crossing the border over an island that nothing joins crosses water", () => {
    const islet = box(-0.004, 4.998, 0.004, 5.002);
    expect(linksOf([way(7, 5)], { land: { ...mask, land: [...mask.land, islet] } })).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [] },
    ]);
  });

  test.each([
    { highway: "construction" },
    { highway: "proposed" },
    { railway: "abandoned", highway: undefined },
    { railway: "disused", highway: undefined },
    { tunnel: "building_passage" },
    { ice_road: "yes" },
    { winter_road: "yes" },
    { ford: "yes" },
    { highway: "track" },
  ])("a way tagged %o is a fixed link", (tags) => {
    expect(linksOf([way(7, 5, tags)])).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [] },
    ]);
  });

  test("a way with neither highway nor railway is no fixed link", () => {
    expect(linksOf([way(7, 5, { highway: undefined, route: "ferry" })])).toEqual([]);
  });

  test("records every crossing way of a pair once, ascending", () => {
    const railway = { highway: undefined, railway: "rail" };
    const links = linksOf([
      way(9, 5.5, railway),
      way(3, 4.5, { highway: "cycleway" }),
      way(9, 5.2, railway),
    ]);
    expect(links).toEqual([{ between: ["0001", "0002"], ways: [3, 9], failures: [] }]);
  });

  test.each<[LinkWay["tags"], LinkFailure[]]>([
    [{ access: "private" }, ["access=private"]],
    [{ access: "no" }, ["access=no"]],
    [{ highway: "service", service: "driveway" }, ["service=driveway"]],
  ])("a way tagged %o is a fixed link that isn't public", (tags, reasons) => {
    expect(linksOf([way(7, 5, tags)])).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [{ way: 7, reasons }] },
    ]);
  });

  test("a link that qualifies lists only its passing ways", () => {
    const links = linksOf([way(3, 4.5), way(9, 5.5, { access: "no" })]);
    expect(links).toEqual([{ between: ["0001", "0002"], ways: [3], failures: [] }]);
  });

  test("a link that doesn't qualify lists every way and why it fails", () => {
    const links = linksOf([
      way(3, 4.5, { access: "private" }),
      way(9, 5.5, { highway: "service", service: "driveway", access: "no" }),
    ]);
    expect(links).toEqual([
      {
        between: ["0001", "0002"],
        ways: [3, 9],
        failures: [
          { way: 3, reasons: ["access=private"] },
          { way: 9, reasons: ["access=no", "service=driveway"] },
        ],
      },
    ]);
  });

  test("a public way to an island joins it to the land, so its end reaches land", () => {
    const toIslet = road(7, [
      [-1, 3],
      [-1, 5],
      [0.005, 5],
    ]);
    expect(linksOf([toIslet], { land: { ...mask, land: [...mask.land, eastIslet] } })).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [] },
    ]);
  });

  test("a way that isn't public doesn't join an island, so its end doesn't reach land", () => {
    const toIslet = road(
      7,
      [
        [-1, 3],
        [-1, 5],
        [0.005, 5],
      ],
      {
        highway: "service",
        service: "driveway",
      },
    );
    expect(linksOf([toIslet], { land: { ...mask, land: [...mask.land, eastIslet] } })).toEqual([
      {
        between: ["0001", "0002"],
        ways: [7],
        failures: [{ way: 7, reasons: ["service=driveway", "no-land-end"] }],
      },
    ]);
  });

  test("a way that ends in the water doesn't reach land at that end", () => {
    const pier = road(7, [
      [-1, 3],
      [-1, 5],
      [0.5, 5],
    ]);
    expect(linksOf([pier])).toEqual([
      { between: ["0001", "0002"], ways: [7], failures: [{ way: 7, reasons: ["no-land-end"] }] },
    ]);
  });

  test("an end reaches land through the ways joined to it", () => {
    const bridgeStart = road(3, [
      [-1, 3],
      [-1, 5],
      [0.5, 5],
    ]);
    const bridgeEnd = road(4, [
      [0.5, 5],
      [1, 5],
      [1, 7],
    ]);
    expect(linksOf([bridgeStart], { network: [bridgeEnd] })).toEqual([
      { between: ["0001", "0002"], ways: [3], failures: [] },
    ]);
  });
});

describe("crossesABorder", () => {
  test("tells the ways that cross a shared border from those that don't", () => {
    const crosses = crossesABorder([border]);
    expect(crosses(way(7, 2))).toBe(true);
    expect(
      crosses(
        road(8, [
          [1, 1],
          [2, 2],
        ]),
      ),
    ).toBe(false);
  });
});

describe("qualifies", () => {
  test("a link qualifies when at least one of its ways passes", () => {
    expect(qualifies({ ways: [3, 7], failures: [] })).toBe(true);
    expect(
      qualifies({
        ways: [3, 7],
        failures: [{ way: 7, reasons: ["service=driveway"] }],
      }),
    ).toBe(true);
    expect(
      qualifies({
        ways: [3, 7],
        failures: [
          { way: 3, reasons: ["access=no"] },
          { way: 7, reasons: ["no-land-end"] },
        ],
      }),
    ).toBe(false);
  });
});

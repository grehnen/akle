import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { countGraphemes } from "./nickname";
import { NICKNAME_ADJECTIVES, NICKNAME_NOUNS, randomNickname } from "./randomNickname";

const GRAPHS = join(import.meta.dir, "../../data/graphs");

/** Every kommun name of every graph version, lower-cased. */
const KOMMUN_NAMES = new Set(
  readdirSync(GRAPHS).flatMap((version) =>
    readFileSync(join(GRAPHS, version, "kommuner.csv"), "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((line) => line.slice(line.indexOf(",") + 1).toLocaleLowerCase("sv")),
  ),
);

/** Ett-nouns that would fit the themes, so the list can't take one by mistake. */
const ETT_NOUNS = [
  "Fjäll",
  "Berg",
  "Hav",
  "Träsk",
  "Kärr",
  "Skär",
  "Land",
  "Moln",
  "Tåg",
  "Lok",
  "Plan",
  "Flyg",
  "Skepp",
  "Torp",
  "Lamm",
  "Bi",
  "Får",
  "Rådjur",
  "Lodjur",
  "Lejon",
  "Sto",
  "Föl",
];

/** A random source that returns `values` in turn. */
const sequence = (...values: number[]) => {
  let next = 0;
  return () => values[next++ % values.length]!;
};

describe("the suggestion lists", () => {
  test("have about 100 words each, with no duplicates", () => {
    for (const list of [NICKNAME_ADJECTIVES, NICKNAME_NOUNS]) {
      expect(list.length).toBeGreaterThanOrEqual(90);
      expect(list.length).toBeLessThanOrEqual(120);
      expect(new Set(list.map((word) => word.toLocaleLowerCase("sv"))).size).toBe(list.length);
    }
  });

  test("are single capitalised words", () => {
    for (const word of [...NICKNAME_ADJECTIVES, ...NICKNAME_NOUNS]) {
      expect(word).toMatch(/^\p{Lu}\p{Ll}+$/u);
    }
  });

  test("have no ett-nouns and no kommun names", () => {
    expect(KOMMUN_NAMES.has("stockholm")).toBe(true);
    for (const noun of NICKNAME_NOUNS) {
      expect(ETT_NOUNS).not.toContain(noun);
      expect(KOMMUN_NAMES.has(noun.toLocaleLowerCase("sv"))).toBe(false);
    }
  });

  test("make every adjective and noun pair at most 22 graphemes", () => {
    const longest = (list: readonly string[]) => Math.max(...list.map(countGraphemes));
    expect(longest(NICKNAME_ADJECTIVES) + longest(NICKNAME_NOUNS)).toBeLessThanOrEqual(22);
  });
});

describe("randomNickname", () => {
  test("runs an adjective, a noun and a number from 1 to 99 together, without padding", () => {
    expect(randomNickname(sequence(0, 0, 0))).toBe(
      `${NICKNAME_ADJECTIVES[0]}${NICKNAME_NOUNS[0]}1`,
    );
    const last = randomNickname(sequence(0.999999, 0.999999, 0.999999));
    expect(last).toBe(`${NICKNAME_ADJECTIVES.at(-1)}${NICKNAME_NOUNS.at(-1)}99`);
  });

  test("picks from the whole lists", () => {
    const names = new Set(Array.from({ length: 200 }, () => randomNickname()));
    expect(names.size).toBeGreaterThan(150);
    for (const name of names) expect(name).toMatch(/^\p{Lu}\p{Ll}+\p{Lu}\p{Ll}*[1-9]\d?$/u);
  });
});

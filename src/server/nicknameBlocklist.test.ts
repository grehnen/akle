import { describe, expect, test } from "bun:test";
import { cleanNickname, countGraphemes } from "../engine/nickname";
import { NICKNAME_ADJECTIVES, NICKNAME_NOUNS } from "../engine/randomNickname";
import { BLOCKED_TERMS, isBlockedNickname } from "./nicknameBlocklist";

describe("isBlockedNickname", () => {
  test("blocks every term on its own, capitalised as a name would be", () => {
    for (const term of [...BLOCKED_TERMS.anywhere, ...BLOCKED_TERMS.wholeWord]) {
      expect(term).toMatch(/^[a-zåäö]+$/);
      expect(isBlockedNickname(term)).toBe(true);
      expect(isBlockedNickname(term[0]!.toUpperCase() + term.slice(1))).toBe(true);
    }
  });

  test("finds an anywhere term inside a longer name", () => {
    for (const name of ["SnabbFitta", "FuckingÄlg", "megajävlarna", "XxNiggerxX"]) {
      expect(isBlockedNickname(name)).toBe(true);
    }
  });

  test("sees through case, separators, repeats and emoji", () => {
    for (const name of ["FUCK", "f u c k", "f-u-c-k", "f_u_c_k", "fuuuuck", "fu🦆ck", "K u K"]) {
      expect(isBlockedNickname(name)).toBe(true);
    }
  });

  test("sees through leetspeak, and a number after a word", () => {
    for (const name of ["F1tta", "sh1t", "5hit", "b1tch", "p0rr", "N4z1", "Kuk7", "4n4l"]) {
      expect(isBlockedNickname(name)).toBe(true);
    }
    expect(isBlockedNickname("w4nk3r_99")).toBe(true);
    expect(isBlockedNickname("Kuk 42")).toBe(true);
  });

  test("sees through accents and styled letters", () => {
    for (const name of ["Fïtta", "fúck", "𝐟𝐮𝐜𝐤", "ｆｕｃｋ"]) {
      expect(isBlockedNickname(name)).toBe(true);
    }
  });

  test("finds a whole-word term as a word of its own or a CamelCase part", () => {
    for (const name of ["Snabb Kuk", "SnabbKuk", "kuk-älg", "Hora_99", "Big Ass", "BigAss"]) {
      expect(isBlockedNickname(name)).toBe(true);
    }
  });

  test("passes innocent words that hold a blocked term", () => {
    for (const name of [
      "Kassandra",
      "Klassisk",
      "Kanal",
      "Analys",
      "Sexton",
      "Essex",
      "Brunkulla",
      "Therapist",
      "Torpedo",
      "Montenegro",
      "Ignazio",
      "Spick och span",
      "Fagott",
      "Profitabel",
      "Slutstation",
      "Slutsats",
      "Cockpit",
      "Dickens",
      "Grapefrukt",
      "Kukkonen",
      "Horisont",
      "Rovdjur",
      "Bogserbåt",
      "Fittja",
      "Sporre",
      "Raccoon",
      "Titta",
      "Thorny",
      "Swank",
      "Snabbkassa",
    ]) {
      expect([name, isBlockedNickname(name)]).toEqual([name, false]);
    }
  });

  test("keeps å, ä and ö apart from a, a and o", () => {
    expect(isBlockedNickname("Röv")).toBe(true);
    expect(isBlockedNickname("Rov")).toBe(false);
    expect(isBlockedNickname("Bög")).toBe(true);
    expect(isBlockedNickname("Bog")).toBe(false);
  });
});

describe("every suggestion", () => {
  test("passes the rules unchanged, fits 2–24 graphemes and passes the blocklist", () => {
    const refused: string[] = [];
    for (const adjective of NICKNAME_ADJECTIVES) {
      for (const noun of NICKNAME_NOUNS) {
        for (let number = 1; number <= 99; number++) {
          const name = `${adjective}${noun}${number}`;
          const cleaned = cleanNickname(name);
          const graphemes = countGraphemes(name);
          if (
            cleaned.kind !== "ok" ||
            cleaned.nickname !== name ||
            graphemes < 2 ||
            graphemes > 24 ||
            isBlockedNickname(name)
          ) {
            refused.push(name);
          }
        }
      }
    }
    expect(refused).toEqual([]);
    // About a million names: a few seconds, over bun's 5-second default on a slow runner.
  }, 30_000);
});

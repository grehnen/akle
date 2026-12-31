import { describe, expect, test } from "bun:test";
import { foldedCharacters, usernameKey } from "./usernameKey";

describe("usernameKey", () => {
  test.each([
    ["Snabb Älg7", "snabbälg7"],
    ["snabbälg7", "snabbälg7"],
    ["SnabbÄlg-7", "snabbälg7"],
    ["SNABB_ÄLG_7", "snabbälg7"],
    ["Ａｄａ", "ada"],
    ["Zoé", "zoe"],
    ["Åsa", "åsa"],
    ["A\u030Asa", "åsa"],
    ["Ærø", "ärö"],
    ["Groß", "gross"],
    ["Łukasz", "lukasz"],
    ["Đorđe", "dorde"],
    ["Işık", "isik"],
    ["İda", "ida"],
    ["Älg ❤️", "älg❤"],
    ["Älg ❤", "älg❤"],
    ["Ada 😀\u200D", "ada😀"],
    ["Ada 😀\u{E0061}", "ada😀"],
    ["A\u200D\u030Asa", "åsa"],
  ])("folds %p to %p", (name, key) => {
    expect(usernameKey(name)).toBe(key);
  });

  test("ignores every character that renders as nothing", () => {
    for (const invisible of [
      "\u00AD",
      "\u034F",
      "\u115F",
      "\u200B",
      "\u2060",
      "\u3164",
      "\uFFA0",
    ]) {
      expect(usernameKey(`A${invisible}da`)).toBe("ada");
    }
  });

  test("keeps names apart that Swedish keeps apart", () => {
    expect(new Set(["Alg", "Älg", "Ålg", "Ölg"].map(usernameKey)).size).toBe(4);
  });

  test("remembers a limited number of characters, however many it is given", () => {
    for (let codePoint = 0; codePoint <= 0x10ffff; codePoint++) {
      usernameKey(String.fromCodePoint(codePoint));
    }

    expect(foldedCharacters.has("é")).toBe(true);
    expect(foldedCharacters.size).toBeLessThan(0x250);
  });

  test("folds a character the same way every time, remembered or not", () => {
    for (const [name, key] of [
      ["É", "e"],
      ["Ế", "e"],
      ["Й", "и"],
      ["😀", "😀"],
    ] as const) {
      expect([usernameKey(name), usernameKey(name)]).toEqual([key, key]);
    }
  });

  test("is empty for a name of separators only, which can't be a username", () => {
    expect(usernameKey("- _")).toBe("");
  });
});

import { describe, expect, test } from "bun:test";
import { usernameKey } from "./usernameKey";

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
  ])("folds %p to %p", (name, key) => {
    expect(usernameKey(name)).toBe(key);
  });

  test("keeps names apart that Swedish keeps apart", () => {
    expect(new Set(["Alg", "Älg", "Ålg", "Ölg"].map(usernameKey)).size).toBe(4);
  });

  test("is empty for a name of separators only, which can't be a username", () => {
    expect(usernameKey("- _")).toBe("");
  });
});

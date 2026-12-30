import { describe, expect, test } from "bun:test";
import {
  cleanNickname,
  countGraphemes,
  NICKNAME_MAX_CODE_UNITS,
  NICKNAME_MAX_GRAPHEMES,
  NICKNAME_MIN_GRAPHEMES,
} from "./nickname";

const FAMILY = "👨‍👩‍👧‍👦";
const SWEDISH_FLAG = "🇸🇪";
const ENGLAND_FLAG = "🏴󠁧󠁢󠁥󠁮󠁧󠁿";
const WAVING_DARK = "👋🏿";
const RAINBOW_FLAG = "🏳️‍🌈";
const KEYCAP_SEVEN = "7️⃣";

const cleaned = (raw: string) => {
  const result = cleanNickname(raw);
  if (result.kind !== "ok") throw new Error(`"${raw}" was refused: ${result.reason}`);
  return result.nickname;
};
const reasonFor = (raw: string) => {
  const result = cleanNickname(raw);
  return result.kind === "invalid" ? result.reason : undefined;
};

describe("cleanNickname: stripping and normalising", () => {
  test("trims and collapses runs of whitespace, NBSP and tabs included, to one space", () => {
    expect(cleaned("  Snabb   Älg  ")).toBe("Snabb Älg");
    expect(cleaned("Snabb\u00A0\u00A0Älg")).toBe("Snabb Älg");
    expect(cleaned("Snabb\t\nÄlg\u2003")).toBe("Snabb Älg");
  });

  test("strips control characters", () => {
    expect(cleaned("Snabb\u0000Älg\u0007\u007F\u009B")).toBe("SnabbÄlg");
  });

  test("strips zero-width, bidi and other invisible characters", () => {
    expect(cleaned("Sn\u200Babb\u200C\u2060Älg\uFEFF")).toBe("SnabbÄlg");
    expect(cleaned("\u202EgläÄbbanS\u202C")).toBe("gläÄbbanS");
    expect(cleaned("\u2066Snabb\u2069 \u200EÄlg\u200F")).toBe("Snabb Älg");
    expect(cleaned("Sn\u00ADabb\u034FÄlg\u3164")).toBe("SnabbÄlg");
  });

  test("an invisible character between spaces leaves one space", () => {
    expect(cleaned("Snabb \u200B Älg")).toBe("Snabb Älg");
  });

  test("strips a joiner or variation selector outside an emoji", () => {
    expect(cleaned("Snabb\u200DÄlg\uFE0F")).toBe("SnabbÄlg");
  });

  test("keeps emoji sequences whole, each one grapheme", () => {
    for (const emoji of [
      FAMILY,
      SWEDISH_FLAG,
      ENGLAND_FLAG,
      WAVING_DARK,
      RAINBOW_FLAG,
      KEYCAP_SEVEN,
    ]) {
      expect(cleaned(`Älg${emoji}`)).toBe(`Älg${emoji}`);
      expect(countGraphemes(`Älg${emoji}`)).toBe(4);
    }
  });

  test("composes letters and their accents (NFC)", () => {
    expect(cleaned("A\u030Asa")).toBe("Åsa");
    expect(cleaned("Ame\u0301lie")).toBe("Amélie");
  });

  test("leaves a name that follows the rules unchanged", () => {
    for (const name of ["SnabbÄlg7", "Nyfiken Fjällräv-42", "lo_99", "Zoë Ørsted"]) {
      expect(cleaned(name)).toBe(name);
    }
  });
});

describe("cleanNickname: rules", () => {
  test(`needs ${NICKNAME_MIN_GRAPHEMES}–${NICKNAME_MAX_GRAPHEMES} graphemes after cleaning`, () => {
    expect(reasonFor("")).toBe("too-short");
    expect(reasonFor("Å")).toBe("too-short");
    expect(reasonFor("  Å \u200B ")).toBe("too-short");
    expect(cleaned("Lo")).toBe("Lo");
    expect(cleaned("a".repeat(NICKNAME_MAX_GRAPHEMES))).toHaveLength(NICKNAME_MAX_GRAPHEMES);
    expect(reasonFor("a".repeat(NICKNAME_MAX_GRAPHEMES + 1))).toBe("too-long");
  });

  test("counts an emoji sequence or a letter with combining marks as one grapheme", () => {
    expect(cleaned(`${FAMILY}${SWEDISH_FLAG}`)).toBe(`${FAMILY}${SWEDISH_FLAG}`);
    expect(reasonFor(FAMILY)).toBe("too-short");
    // q has no precomposed form with these marks, so NFC leaves a base letter with two marks.
    const marked = "q\u0323\u0300";
    expect(countGraphemes(marked.repeat(NICKNAME_MAX_GRAPHEMES))).toBe(NICKNAME_MAX_GRAPHEMES);
    expect(cleaned(marked.repeat(2))).toBe(marked.repeat(2));
  });

  test(`allows at most ${NICKNAME_MAX_CODE_UNITS} UTF-16 code units, however few graphemes`, () => {
    // 11 code units per family, 6 families: 66 units in 6 graphemes.
    expect(reasonFor(FAMILY.repeat(6))).toBe("too-long");
    expect(cleaned(FAMILY.repeat(5))).toBe(FAMILY.repeat(5));
    const zalgo = `a${"\u0301\u0302\u0303\u0304".repeat(16)}b`;
    expect(countGraphemes(zalgo)).toBe(2);
    expect(reasonFor(zalgo)).toBe("too-long");
  });

  test("allows Latin letters, accented ones included, ASCII digits, space, - and _", () => {
    for (const name of [
      "Åsa-Märta_3",
      "åäöéüñ",
      "Zoë Ørsted",
      "Łukasz",
      "Ame\u0301lie",
      "q\u0323\u0300x",
    ]) {
      expect(cleanNickname(name).kind).toBe("ok");
    }
  });

  test("refuses letters of other scripts and non-ASCII digits, naming the first one", () => {
    expect(cleanNickname("Älg Дмитрий")).toEqual({
      kind: "invalid",
      reason: "disallowed-character",
      character: "Д",
    });
    expect(cleanNickname("李小龍")).toEqual({
      kind: "invalid",
      reason: "disallowed-character",
      character: "李",
    });
    expect(cleanNickname("مرحبا")).toEqual({
      kind: "invalid",
      reason: "disallowed-character",
      character: "م",
    });
    for (const name of ["Ωμέγα", "नमस्ते", "ab١٢٣", "𝐟𝐮𝐜𝐤", "abⅫ"]) {
      expect(reasonFor(name)).toBe("disallowed-character");
    }
  });

  test("refuses letters with a line below, which could pass for an account's underlined name", () => {
    for (const line of ["\u0332", "\u0331", "\u0333", "\u0320", "\u0347", "\u035F", "\uFE2D"]) {
      expect(reasonFor(`Å${line}d${line}a${line}`)).toBe("disallowed-character");
    }
    // One code point, but the same letter.
    expect(cleanNickname("A\u1E0Fa")).toEqual({
      kind: "invalid",
      reason: "disallowed-character",
      character: "\u1E0F",
    });
    expect(cleaned("Ţuţu Ąçę")).toBe("Ţuţu Ąçę");
  });

  test("refuses punctuation and symbols, naming the first character it refuses", () => {
    for (const name of ["O'Brien", "<script>", "Hej!", "a.b", "a@b", "a$b", "a/b", "a\\b"]) {
      expect(reasonFor(name)).toBe("disallowed-character");
    }
    expect(cleanNickname("Hej! Då?")).toEqual({
      kind: "invalid",
      reason: "disallowed-character",
      character: "!",
    });
  });

  test("refuses symbols that only look like emoji parts or blanks", () => {
    for (const name of ["ab#", "ab*", "ab\u{1F1F8}", "ab\u2800", "ab‼", "ab\uE000", "😀\u0301b"]) {
      expect(reasonFor(name)).toBe("disallowed-character");
    }
  });
});

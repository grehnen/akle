/**
 * The rules for a Smeknamn, shared by the app, which checks a name before sending it, and the
 * Worker, which enforces them on save. The blocklist is the Worker's alone
 * (`src/server/nicknameBlocklist.ts`).
 */

export const NICKNAME_MIN_GRAPHEMES = 2;
export const NICKNAME_MAX_GRAPHEMES = 24;
/** However few graphemes, a name is at most this long in UTF-16 code units. */
export const NICKNAME_MAX_CODE_UNITS = 64;

/**
 * What came of cleaning a typed name: the name as it would be saved, or why it can't be.
 * `too-long` covers both the grapheme and the code-unit cap; `disallowed-character` names the
 * first grapheme that isn't a Latin letter, ASCII digit, space, `-`, `_` or emoji, or that has a
 * line below it.
 */
export type CleanedNickname =
  | { kind: "ok"; nickname: string }
  | { kind: "invalid"; reason: "too-short" | "too-long" }
  | { kind: "invalid"; reason: "disallowed-character"; character: string };

const segmenter = new Intl.Segmenter("sv", { granularity: "grapheme" });

/** How many graphemes (user-perceived characters) `text` has: an emoji sequence counts as one. */
export function countGraphemes(text: string): number {
  return graphemes(text).length;
}

/**
 * Latin, Greek and Cyrillic letters without combining marks, digits and separators: text where
 * every code point is a grapheme of its own, so the segmenter, which is slow, can be skipped.
 */
const ONE_CODE_POINT_PER_GRAPHEME =
  /^(?:(?!\p{M})[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}0-9 _-])*$/u;

const graphemes = (text: string): string[] =>
  ONE_CODE_POINT_PER_GRAPHEME.test(text)
    ? Array.from(text)
    : Array.from(segmenter.segment(text), ({ segment }) => segment);

/** Any space or line break, the no-break and typographic spaces included. */
const WHITESPACE = /[\p{Z}\t\n\v\f\r\u0085]/gu;
/**
 * The joiner, the text/emoji variation selectors and the tag characters, which are invisible but
 * hold emoji sequences together: a family (👨‍👩‍👧), 🏳️‍🌈, a subdivision flag (🏴󠁧󠁢󠁳󠁣󠁴󠁿).
 */
const EMOJI_GLUE = /\u200D|\uFE0E|\uFE0F|[\u{E0020}-\u{E007F}]/gu;
/**
 * Controls, formatting characters (zero-width, bidi marks) and the rest of the characters that
 * render as nothing, such as the soft hyphen and the Hangul filler, but not `EMOJI_GLUE`.
 */
const INVISIBLE =
  /(?!\u200D|\uFE0E|\uFE0F|[\u{E0020}-\u{E007F}])[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu;
/** A grapheme that is (part of) an emoji: a pictograph, a regional indicator or a keycap. */
const EMOJI_CONTENT = /[\p{Extended_Pictographic}\p{Regional_Indicator}]|\u20E3/u;

/**
 * Cleans a typed name as it is saved: NFC, every whitespace a space, invisible characters gone
 * (emoji glue kept only inside an emoji), trimmed, runs of spaces made one. Never fails.
 */
function normalizeNickname(raw: string): string {
  const visible = raw.normalize("NFC").replace(WHITESPACE, " ").replace(INVISIBLE, "");
  return graphemes(visible)
    .map((grapheme) => (EMOJI_CONTENT.test(grapheme) ? grapheme : grapheme.replace(EMOJI_GLUE, "")))
    .join("")
    .trim()
    .replace(/ {2,}/g, " ");
}

/**
 * A Latin-script letter with any combining marks (å, é, ñ, typed whole or decomposed), or an
 * ASCII digit 0–9. Other scripts are refused: every allowed name must be one the Swedish and
 * English blocklist can check.
 */
const LATIN_LETTER_OR_DIGIT = /^(?:(?=\p{L})\p{Script=Latin}\p{M}*|[0-9])$/u;
const SEPARATOR = /^[ _-]$/;
/**
 * A letter with a line drawn below it, as on ḏ. A row of them looks underlined, which is how a
 * Topplista marks an account's name.
 */
const LINE_BELOW = /[\u0320\u0331-\u0333\u0347\u035F\uFE2B-\uFE2D]/u;
const hasLineBelow = (grapheme: string) => LINE_BELOW.test(grapheme.normalize("NFD"));
/**
 * Only code points an emoji sequence is made of. The components include the joiner, the emoji
 * variation selector, the keycap, skin tones, regional indicators and tags.
 */
const EMOJI_PARTS = /^(?:[\p{Extended_Pictographic}\p{Emoji_Component}]|\uFE0E)+$/u;
/** A pictograph that isn't punctuation (‼ and ⁉ are both). */
const PICTOGRAPH = /(?!\p{P})\p{Extended_Pictographic}/u;
const FLAG = /^\p{Regional_Indicator}{2}$/u;
const KEYCAP = /^[0-9#*]\uFE0F?\u20E3$/u;

/**
 * Whether one grapheme of a cleaned name is allowed: a Latin letter without a line below it, ASCII
 * digit, space, `-`, `_` or emoji.
 */
function isAllowedGrapheme(grapheme: string): boolean {
  if (hasLineBelow(grapheme)) return false;
  if (LATIN_LETTER_OR_DIGIT.test(grapheme) || SEPARATOR.test(grapheme)) return true;
  return (
    EMOJI_PARTS.test(grapheme) &&
    (PICTOGRAPH.test(grapheme) || FLAG.test(grapheme) || KEYCAP.test(grapheme))
  );
}

/**
 * Cleans a typed name and checks it against the Smeknamn rules: 2–24 graphemes, at most 64
 * UTF-16 code units, and only Latin-script letters (accents included), ASCII digits, space, `-`,
 * `_` and emoji. A letter with a line below it is refused, as it could pass for an account's
 * underlined name on a Topplista. Letters of other scripts (Cyrillic, Greek, Arabic, CJK…) are
 * refused, as the Swedish and English blocklist couldn't check them. The app shows the reason; the
 * Worker saves `nickname` exactly as returned.
 */
export function cleanNickname(raw: string): CleanedNickname {
  const nickname = normalizeNickname(raw);
  const parts = graphemes(nickname);
  if (parts.length < NICKNAME_MIN_GRAPHEMES) return { kind: "invalid", reason: "too-short" };
  if (parts.length > NICKNAME_MAX_GRAPHEMES || nickname.length > NICKNAME_MAX_CODE_UNITS) {
    return { kind: "invalid", reason: "too-long" };
  }
  const disallowed = parts.find((grapheme) => !isAllowedGrapheme(grapheme));
  if (disallowed !== undefined) {
    return { kind: "invalid", reason: "disallowed-character", character: disallowed };
  }
  return { kind: "ok", nickname };
}

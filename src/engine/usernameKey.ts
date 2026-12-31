/** Letters folded as Swedish spells them; every other accent is simply dropped. */
const LETTER_FOLDS: Record<string, string> = {
  æ: "ä",
  ø: "ö",
  ß: "ss",
};

/**
 * Only characters before this one, which end with Latin Extended-B, have their folding remembered.
 * Anyone can ask for a profile by any name, so remembering every character would fill the memory.
 */
const FIRST_NOT_REMEMBERED = "\u0250";

/** Foldings already worked out; exported for its test. */
export const foldedCharacters = new Map<string, string>();

/** One lower-case character folded: æ, ø and ß spelled out, accents but å, ä, ö dropped. */
function foldCharacter(character: string): string {
  let folded = foldedCharacters.get(character);
  if (folded === undefined) {
    const latin = LETTER_FOLDS[character] ?? character;
    folded = "åäö".includes(latin) ? latin : latin.normalize("NFD").replace(/\p{M}/gu, "");
    if (character < FIRST_NOT_REMEMBERED) foldedCharacters.set(character, folded);
  }
  return folded;
}

/**
 * Lower case, æ, ø and ß spelled out, accents dropped but for å, ä and ö. Takes NFKC text.
 * Only Turkish, Azeri and Lithuanian lower-case differently, so the default is Swedish's.
 */
export const foldLetters = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9 _\-åäö]/gu, foldCharacter);

/** Letters `foldLetters` keeps, as no accent makes them, that a username still folds. */
const USERNAME_FOLDS: Record<string, string> = { ı: "i", ł: "l", đ: "d" };

/** Every character that renders as nothing, such as what glues an emoji sequence together. */
const RENDERS_AS_NOTHING = /\p{Default_Ignorable_Code_Point}/gu;

/**
 * The folded form of a username, which is what must be unique: _Snabb Älg7_, _snabbälg7_ and
 * _SnabbÄlg-7_ are one name, _Alg_ and _Älg_ two. Characters that render as nothing go first, then
 * NFKC, folded as `foldLetters` does, without spaces, `-` and `_`. Takes a name `cleanNickname` let
 * through; an empty key (a name such as `--`) can't be a username.
 */
export const usernameKey = (name: string): string =>
  foldLetters(name.replace(RENDERS_AS_NOTHING, "").normalize("NFKC"))
    .replace(/[ıłđ]/g, (letter) => USERNAME_FOLDS[letter]!)
    .replace(/[ _-]/g, "");

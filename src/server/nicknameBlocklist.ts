/**
 * The words no Smeknamn may contain, Swedish and English: slurs, sexual terms and the worst
 * swearing. The Worker checks a name against it on save, after `cleanNickname`; the app never
 * sees the list.
 *
 * Both a name and the terms are folded before matching: NFKC (so ｆｕｃｋ is fuck), lower case,
 * æ as ä, ø as ö and ß as ss, and every other accent dropped. Look-alikes from other scripts
 * need no folding: `cleanNickname` lets only Latin letters through. Å, ä and ö stay letters of their own: folding them would block innocent words such as
 * _rov_ (from _röv_) and _bog_ (from _bög_). Then leetspeak becomes letters (0 o, 1 i or l, 3 e,
 * 4 a, 5 s, 7 t, 8 b, 9 g, @ a, $ s), the digits left over are dropped, and so is everything
 * that isn't a letter: spaces, `-`, `_`, emoji. A term matches however often each of its letters
 * repeats (_fuuuck_), but never with fewer (_fitta_ needs both t's, so _profitabel_ passes).
 */

/**
 * Terms matched anywhere in the folded name, separators removed: rare enough that no innocent
 * word holds them. The one known exception is _Scunthorpe_.
 */
const ANYWHERE = [
  // English
  "fuck",
  "cunt",
  "bullshit",
  "shithead",
  "nigger",
  "nigga",
  "faggot",
  "retard",
  "whore",
  "bitch",
  "bastard",
  "asshole",
  "arsehole",
  "cocksucker",
  "dickhead",
  "motherfucker",
  "penis",
  "vagina",
  "pussy",
  "dildo",
  "blowjob",
  "handjob",
  "cumshot",
  "jizz",
  "twat",
  "milf",
  "porn",
  "molest",
  "incest",
  "pedophile",
  "paedophile",
  "tranny",
  "wetback",
  "hitler",
  "siegheil",
  "whitepower",
  // Swedish
  "fitta",
  "fittor",
  "knull",
  "kukhuvud",
  "kuksugare",
  "horunge",
  "rövhål",
  "jävla",
  "jävel",
  "jävlar",
  "slampa",
  "neger",
  "blatte",
  "blattar",
  "svartskalle",
  "zigenare",
  "tattare",
  "efterbliven",
  "cpskadad",
  "mongoloid",
  "pedofil",
  "våldtäkt",
  "våldta",
  "porrfilm",
  "nazist",
  "vitmakt",
];

/**
 * Terms matched only as a whole word of the name, because innocent words hold them: _kassa_ holds
 * ass, _kanal_ anal, _sexton_ sex, _therapist_ rapist, _torpedo_ pedo, _Montenegro_ negro,
 * _Brunkulla_ runk, _sporre_ porr, _swank_ wank, _thorny_ horny. A word is a run of letters and
 * digits between separators, a CamelCase part of one (_Snabb_, _Kuk_ in _SnabbKuk_), single
 * letters spaced out (_k u k_), or the whole name with separators removed. Inflected forms are
 * listed.
 */
const WHOLE_WORD = [
  // English
  "shit",
  "shits",
  "shitty",
  "ass",
  "arse",
  "anal",
  "anus",
  "cock",
  "cocks",
  "dick",
  "dicks",
  "prick",
  "tits",
  "titties",
  "boob",
  "boobs",
  "boobies",
  "cum",
  "sex",
  "horny",
  "wank",
  "wanker",
  "wankers",
  "rape",
  "raped",
  "rapist",
  "fag",
  "fags",
  "dyke",
  "kike",
  "spic",
  "chink",
  "gook",
  "coon",
  "paki",
  "negro",
  "nonce",
  "pedo",
  "paedo",
  "nazi",
  "nazis",
  "heil",
  "kkk",
  // Swedish
  "kuk",
  "kuken",
  "kukar",
  "kukarna",
  "hora",
  "horan",
  "horor",
  "hororna",
  "runk",
  "runka",
  "runkar",
  "runkare",
  "runkade",
  "bög",
  "bögen",
  "bögar",
  "bögarna",
  "fikus",
  "flata",
  "flatan",
  "flator",
  "mongo",
  "mongon",
  "mongot",
  "subba",
  "slyna",
  "pitt",
  "pitten",
  "kåt",
  "röv",
  "röven",
  "porr",
  "porren",
];

/** Letters folded as Swedish spells them; every other accent is simply dropped. */
const LETTER_FOLDS: Record<string, string> = {
  æ: "ä",
  ø: "ö",
  ß: "ss",
};

const foldedCharacters = new Map<string, string>();

/** One lower-case character folded: æ, ø and ß spelled out, accents but å, ä, ö dropped. */
function foldCharacter(character: string): string {
  let folded = foldedCharacters.get(character);
  if (folded === undefined) {
    const latin = LETTER_FOLDS[character] ?? character;
    folded = "åäö".includes(latin) ? latin : latin.normalize("NFD").replace(/\p{M}/gu, "");
    foldedCharacters.set(character, folded);
  }
  return folded;
}

/**
 * Lower case, æ, ø and ß spelled out, accents dropped but for å, ä and ö. Takes NFKC text.
 * Only Turkish, Azeri and Lithuanian lower-case differently, so the default is Swedish's.
 */
const foldLetters = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9 _\-åäö]/gu, foldCharacter);

/** Leetspeak and the letters it stands for; 1 is both i and l. */
const LEET: Record<string, string> = {
  "0": "o",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "9": "g",
  "@": "a",
  $: "s",
};
const readLeet = (character: string) => LEET[character] ?? "";
const lettersOnly = (text: string) => text.replace(/\P{L}/gu, "");

/**
 * The letters-only forms a folded text is matched in: with leetspeak read as letters, 1 as i and
 * as l, and with every digit dropped (so the number after _Kuk7_ doesn't hide the word).
 */
function matchingForms(folded: string): string[] {
  if (!/[0-9@$]/.test(folded)) return [lettersOnly(folded)];
  const leet = folded.replace(/[02-9@$]/g, readLeet);
  const forms = [lettersOnly(leet.replace(/1/g, "i")), lettersOnly(folded.replace(/\d/g, ""))];
  if (leet.includes("1")) forms.push(lettersOnly(leet.replace(/1/g, "l")));
  return forms;
}

/** A term as a pattern in which each letter may repeat, but appears at least as often as in it. */
function termPattern(term: string): string {
  return (foldLetters(term.normalize("NFKC")).match(/(.)\1*/gu) ?? [])
    .map((run) => `${run[0]}{${Array.from(run).length},}`)
    .join("");
}

const ANYWHERE_PATTERN = new RegExp(ANYWHERE.map(termPattern).join("|"), "u");
const WHOLE_WORD_PATTERN = new RegExp(`^(?:${WHOLE_WORD.map(termPattern).join("|")})$`, "u");

/** Joins runs of one-letter words, so _k u k_ is read as _kuk_. */
function joinSpacedLetters(words: string[]): string[] {
  const joined: string[] = [];
  let spaced = "";
  for (const word of words) {
    if (word.length === 1 || (word.length === 2 && word.codePointAt(0)! > 0xffff)) {
      spaced += word;
      continue;
    }
    if (spaced) joined.push(spaced);
    spaced = "";
    joined.push(word);
  }
  if (spaced) joined.push(spaced);
  return joined;
}

/** The words of an NFKC name, as `WHOLE_WORD` describes them, before folding. */
function wordsOf(name: string): string[] {
  const separated = name.split(/[^\p{L}\p{M}\p{N}@$]+/u).filter(Boolean);
  const camelParts = separated.flatMap((word) => word.split(/(?<=\p{Ll})(?=\p{Lu})/u));
  return [...new Set([...joinSpacedLetters(separated), ...joinSpacedLetters(camelParts)])];
}

/**
 * Whether a cleaned Smeknamn holds a blocked term, read as the module comment describes. The
 * Worker refuses such a name with 422.
 */
export function isBlockedNickname(name: string): boolean {
  const compatible = name.normalize("NFKC");
  const wholeName = matchingForms(foldLetters(compatible));
  if (wholeName.some((form) => ANYWHERE_PATTERN.test(form))) return true;
  const words = [
    ...wholeName,
    ...wordsOf(compatible).flatMap((word) => matchingForms(foldLetters(word))),
  ];
  return words.some((word) => WHOLE_WORD_PATTERN.test(word));
}

/** Every term, for tests: each must be blocked on its own. */
export const BLOCKED_TERMS = { anywhere: ANYWHERE, wholeWord: WHOLE_WORD } as const;

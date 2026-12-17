# How SVT-style random nicknames are built

Research for [How SVT-style random nicknames are built](https://github.com/grehnen/akle/issues/220), a child of the map [Global stats spec](https://github.com/grehnen/akle/issues/184). Question: how do SVT's apps (Duo, Melodifestivalen and possibly others) generate the random nicknames they offer, and what would Åkle need to do the same? The field starts filled with such a name, as settled in [What leaderboards rank, for which plays, and under what name](https://github.com/grehnen/akle/issues/191) (Smeknamn: 2-20 graphemes, emoji allowed, not unique, server-side blocklist only).

Researched 2026-12-17. Sources are SVT's own help and terms pages (fetched raw from svt.se), Språkbanken Text and GBIF dataset pages, SVT's GitHub organisation, and Docker's published name generator. Anything not confirmed from such a source is marked **unverified**.

## Summary

- **SVT documents the recipe only in prose; it publishes no word lists, no code and no examples.** The help page for the SVT account says the name is "ett slumpat adjektiv och substantiv". The Melodifestivalen help page says "Två separata ord slumpas ihop tillsammans med en sifferkombination". Read together, the guess (adjective + noun + digits) fits, but SVT never states the digit count, capitalisation, joining, or gender agreement.
- **It is one account system, not one generator per app.** Duo, the Melodifestivalen app and SVT Play share the SVT account, and a rename in one app updates the others. So Duo and Melodifestivalen almost certainly share one generator (inference).
- **No real example names turned up** in SVT pages, in the Flashback thread on SVT Play login, in the ESC Insight community article, or in search. Capitalisation, joining and the "up to three digits" detail are therefore **unverified**.
- **No open-source SVT generator exists.** SVT's GitHub organisation (`svt`, 33 public repos per the GitHub API; I read the names and descriptions of the 28 that repo search returned) has nothing for usernames.
- **Offence avoidance is undocumented by SVT.** SVT's terms only describe reactive moderation of user-chosen names. The standard technique, visible in Docker's generator, is hand-curated word lists plus a build-time check.
- **Åkle needs about 3 KB of data and a few lines of client code.** Hand-curate roughly 100-150 short adjectives and 100-150 short en-gender nouns, add a 0-999 suffix, and test every pair against the same normaliser and blocklist the server uses. That yields 10-22 million names; uniqueness is irrelevant.

## What SVT says

**SVT account help ("Hur använder jag ett SVT Konto?")**, <https://www.svt.se/kontakt/svt-konto> (also served at `/kontakt/hur-anvander-jag-ett-svt-konto`). Under "Varför får jag ett namn på mitt konto?":

> När du skapar ditt konto slumpas det fram ett användarnamn. Detta består av ett slumpat adjektiv och substantiv. Läs mer om hur du ändrar det nedan.

The same page says how to change it: in Duo, "profil" in the bottom row, then tap the current username; in the Melodifestivalen app, "mer", "mina inställningar", "användaruppgifter". It adds that if the account is signed in on other SVT services, the username is updated there too. It also says "Användarnamn och kontonamn är inte samma sak": on SVT Play the account name is private to the user, and the username is the public one.

**Melodifestivalen app help ("Melodifestivalen: Appen")**, <https://www.svt.se/kontakt/melodifestivalen-appen>. Under "Varför har jag ett konstigt användarnamn när jag loggar in?":

> När du först skapar ditt konto tilldelas du ett slumpmässigt användarnamn. Två separata ord slumpas ihop tillsammans med en sifferkombination.

It adds that the name can be changed under "Mer", "Mina inställningar", "Användaruppgifter". The question's wording, "konstigt användarnamn", shows SVT knows users find the names odd, which fits a playful word pair.

**Duo help ("duo appen")**, <https://www.svt.se/kontakt/duo-appen>, says nothing about usernames; it only mentions avatars, trophies and leaderboards as community features.

**Terms ("Duo-appens användarvillkor och sekretesspolicy")**, <https://www.svt.se/duo/anvandarvillkor>: the name and username "kan vara synliga för andra användare av samma digitala tjänster", and SVT may restrict login access if the name or other visible data "är kränkande eller av andra skäl olämpligt". The page does not describe how this is reviewed, and nothing about how generated names are vetted.

**Other apps.** I found no username text for Barnkanalen: `svt.se/kontakt/barnkanalen` returns 404, and nothing in search ties it to the SVT account. Whether it has logins at all is **unverified**.

### What is and isn't established about the pattern

| Question                          | Answer                                                                    | Basis                             |
| --------------------------------- | ------------------------------------------------------------------------- | --------------------------------- |
| Adjective + noun                  | Yes (SVT account page)                                                    | SVT help                          |
| Two separate words + digits       | Yes (Melodifestivalen page)                                               | SVT help                          |
| Number of digits ("up to three")  | **Unverified**                                                            | SVT says only "sifferkombination" |
| Capitalised / joined / spaced     | **Unverified.** "Separata ord" could mean two distinct words, not a space | no example found                  |
| en/ett agreement of the adjective | **Unverified**                                                            | not described                     |
| Word-list source and size         | **Unverified**; no list is published                                      | none                              |

The adjective + noun + digits pattern is the same one used widely (see Docker below), so it is a reasonable target, but Åkle would be copying the idea, not a specification.

## Word lists

SVT's list is not public. The Åkle options:

**Hand-curate a short list (recommended).** The nickname is shown on a leaderboard and must fit 20 graphemes, so short, friendly, unambiguous words matter more than coverage. About 100-150 each is enough (see the yield table).

**Open lexicons to mine from, not to ship raw.** None has an offensiveness flag as far as I found (**unverified** for each); all contain many rare, compound and vulgar entries, so the output needs hand review.

| Resource                 | Size              | Licence (as stated on its page)                                                                                                                       | Useful fields                                                                                                                              | Source                                      |
| ------------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| SALDO (Språkbanken Text) | 131,020 entries   | CC BY ("Alla delar är tillgängliga med en Creative Commons Erkännande-licens"); the page links CC BY 3.0 in a badge and lists CC BY 4.0 in the tables | word class and inflection patterns for all entries (the page doesn't mention noun gender explicitly, but the inflection patterns carry it) | <https://sprakbanken.se/resurser/saldo>     |
| Kelly list (Swedish)     | 8,425 headwords   | The page text says CC-BY-SA 3.0 / LGPL 3.0; its download table says CC BY 4.0. **Inconsistent**, so treat as the stricter share-alike until checked   | frequency, CEFR level A1-C2, lemma, word class                                                                                             | <https://sprakbanken.se/en/resources/kelly> |
| Flex (Språkbanken Text)  | 4,446,456 entries | CC BY 4.0                                                                                                                                             | per-million frequency in novels, newspapers, forums; no part of speech                                                                     | <https://sprakbanken.se/en/resources/flex>  |

Kelly is the best fit for "common, easy words": 8,425 headwords with CEFR levels and word class, so filtering to A1-A2 adjectives and nouns gives a pool of a few hundred familiar words to hand-select from. The licence inconsistency means copying many of its words into the repo should be checked first; a short hand-picked list of ordinary words is hardly a creative work either way, but that is a legal judgment, not something this research settled.

**Geography and travel theme.**

- **Kommun names as the noun.** Åkle already holds all 290 names in `data/graphs/osm-2026-10-01/kommuner.csv`, so no new data is needed. Length is the catch: 234 names are at most 9 characters, 194 at most 8, and 270 at most 10; the longest are "Skinnskatteberg", "Upplands Väsby" and "Hallstahammar". Six contain a space or hyphen. Fixing a name cap (for example, kommun names of 9 characters or fewer) leaves about 230 usable nouns. Caveat: a random kommun as a nickname could be read as the player's home kommun. Whether that matters for privacy is for the product decision, not settled here.
- **Animals.** Artdatabanken's Dyntaxa taxonomy, published through GBIF, is CC0 1.0 (checked with the GBIF API: `license` = CC0 1.0; dataset "Dyntaxa - Swedish taxonomic database", modified 2026-12-14), <https://api.gbif.org/v1/dataset/de8934f4-a136-481c-a87a-b0b202b80a31>, and includes Swedish vernacular names. It is a taxonomy, though: filtering it down to well-known, short, inoffensive animals is a manual task, and I did not confirm a ready-made vernacular-name download (**unverified**). A hand-picked list of 100 familiar animals (älg, räv, uggla, gädda, ...) is quicker.
- **Landscape and travel words** (berg, sjö, fjäll, färja, tåg, väg, bro, kust) have no ready source; hand-pick them.
- Kommun names, animals and landscape words can be mixed in one noun list, since adjective agreement only needs the noun's gender (below).

**Wiktionary extracts** (kaikki.org) also carry Swedish word classes. I could not confirm a Swedish-wide download or its licence from the site itself, so I did not rely on it (**unverified**).

## Capitalisation, joining and gender

SVT's format is unknown, so these are design choices for Åkle. The 20-grapheme cap forces a length budget either way.

- **Gender agreement.** Swedish adjectives agree with the noun: _en glad räv_ but _ett glatt får_, _en snabb älg_ but _ett snabbt lamm_. A pair generator that ignores gender yields errors such as "Glad Får". Three simple ways out: (a) only use en-nouns, so the base adjective form is always right; (b) tag each noun with its gender and keep the base and t-forms of each adjective; (c) use only adjectives with the same form for both genders (for example _lila_, _rosa_), which is too small a set to be useful. Option (a) is simplest and loses nothing, because en-nouns are the majority. No primary source for the t-form rule was fetched (the Språkbanken material I reached was dated and indirect), so this is basic Swedish grammar stated from knowledge, not a cited claim.
- **Capitalisation and joining.** Joined CamelCase ("GladRäv417") reads as a username and has no space to count; separate capitalised words ("Glad Räv 417") read as a name. The server rules already allow space, `-` and `_`. Pick one and keep it consistent. Joined wins on length by 1-2 graphemes.
- **Length budget.** With the 20-grapheme cap, `adjective + noun + 3 digits` (joined) leaves 17 graphemes for the two words; with two spaces, 15. Roughly: adjectives up to 7-8 letters and nouns up to 8-9 letters, or tighter if separators are used. A unit test should assert that the longest adjective + longest noun + longest suffix fits the cap, computed with `Intl.Segmenter`, the same way the server counts. This applies to å, ä and ö too: composed (NFC) forms count as one grapheme, so the data files should be NFC.
- **Digits.** SVT says "sifferkombination" only. Åkle can choose 1-3 digits (0-999: 1,000 values).

## Avoiding offensive combinations

**What SVT says:** nothing about generation. Its terms deal only with reactive moderation of names a user chooses (see above).

**What a reference generator does.** Docker's `namesgenerator` (adjective_surname), <https://github.com/moby/moby/blob/master/internal/namesgenerator/legacy/names-generator.go>, has 108 adjectives and 245 surnames (counted from the file), all hand-written, and one explicit exclusion in code: `if name == "boring_wozniak" /* Steve Wozniak is not boring */ { goto begin }`. So the proven practice is: small curated lists, human-chosen, and a deny-list of specific bad pairs, not a runtime profanity filter.

**How that fits Åkle's server-side blocklist** (Swedish and English, normalised for case, leetspeak and separators, rejecting on set, no report button, no manual clearing, as settled in the leaderboards decision):

1. **The random name must never be rejected.** Because the field starts filled, a name the server rejects would be a bug the user did not cause. So the generator's data must pass the same check the server runs.
2. **Test the whole space at build or test time.** Run every adjective + noun pair, and the pair with each suffix, through the _same_ normalise-and-match function the server imports. Normalisation that strips separators and maps leetspeak is exactly what creates accidental hits across the word boundary (the "Scunthorpe problem"): digits normalise to letters (for example 0 to o, 1 to i or l, 3 to e, 4 to a, 5 to s, 7 to t), so a suffix like "69" or "1337" can combine with the letters before it. All 1,000 suffixes times 22,500 pairs is 22.5 million checks, which is feasible once, in a test; testing all pairs without suffix plus all suffixes against the last letters of each word is a cheaper approximation.
3. **Use a deny-list for the few unwanted pairs** that pass the blocklist but still read badly (the Docker approach), and remove words with double meanings from the lists outright instead of listing pairs.
4. **Keep the blocklist applied on set**, as decided. A user who edits the generated name is then covered by the same rule as anyone else.
5. **A generated name is only a suggestion until saved**: per the leaderboards decision, picking a nickname is a separate consent, so the pre-filled name is stored only when the player confirms it, and the check on set is the backstop.

## How many names the pattern yields

Names do not need to be unique, so this only matters for how "varied" the offer feels and for the odd collision on a leaderboard. The yield is adjectives x nouns x suffix:

| Adjectives | Nouns              | Suffix                    | Distinct names |
| ---------- | ------------------ | ------------------------- | -------------- |
| 50         | 50                 | none                      | 2,500          |
| 50         | 50                 | 0-999                     | 2,500,000      |
| 100        | 100                | none                      | 10,000         |
| 100        | 100                | 0-999                     | 10,000,000     |
| 100        | 100                | 100-999 (always 3 digits) | 9,000,000      |
| 150        | 150                | 0-999                     | 22,500,000     |
| 100        | 290 (all kommuner) | 0-999                     | 29,000,000     |
| 200        | 200                | 0-999                     | 40,000,000     |

Collisions: with M possible names and n players, the expected number of colliding pairs is about n^2 / (2M). At 22.5 million names that is about 0.02 pairs for 1,000 players, about 2 for 10,000, and about 220 for 100,000. Since names are not unique, none of this matters; and a leaderboard shows 20 rows at a time, so two equal names there are rare enough to ignore. Even 50 x 50 with a three-digit suffix is enough variety.

**Data size.** About 300 words of 8 characters is about 3 KB uncompressed, so shipping the lists in the client bundle is negligible. The generator is a pair of random picks and a number, with no server call and no storage: with a pure client-side generator, the server never learns a name was auto-generated and just applies its normal rules when the player confirms.

## Open points

- **SVT's real format** (digits, case, spacing, gender agreement) can only be learned from the apps themselves, for example by creating an account or from a screenshot; no public page shows it. Åkle doesn't need an exact match.
- **Kelly's licence** is stated inconsistently on its own page (CC-BY-SA 3.0 + LGPL 3.0 vs CC BY 4.0); check before copying words from it, or hand-write the list from general vocabulary.
- **Kommun names as nicknames** can look like a home-kommun claim; a product decision.

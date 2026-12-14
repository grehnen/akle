# Privacy rules for an anonymous player ID and leaderboard nicknames

Research for issue [#186](https://github.com/grehnen/akle/issues/186), a child of the wayfinder map [#184 Global stats spec](https://github.com/grehnen/akle/issues/184). Researched 2026-12-14.

**This is research, not legal advice.** It reads primary sources and says where they are silent or where I am inferring. Where the law is uncertain, the text says so.

## The question

Åkle today keeps all game state in the player's `localStorage` (`akle:game`, `akle:history`, `akle:free-play-trips`, `akle:itineraries`, and so on) and has no server-side data, no cookies, no consent banner and no privacy notice. The planned global stats feature would:

- keep a random anonymous player ID in `localStorage`
- send it with every finished trip's result, plus a one-off backfill of past results, to a Cloudflare Worker API
- store results per player server-side to dedupe them and compute pooled stats
- possibly log IP addresses at the Worker or Cloudflare level
- show player-chosen nicknames on leaderboards for free-play trip links and itinerary links (links that players share)

What do Swedish and EU rules require: is consent needed for the ID, is a privacy notice needed, and which rights requests must Åkle be able to honour?

## Short answers

1. **Two separate regimes apply.** The Swedish Electronic Communications Act (LEK) 9 kap. 28 § governs _touching the device_ (storing the ID, reading it and sending it). The GDPR governs _the personal data_ once it reaches the server. Passing one does not satisfy the other.
2. **Consent under LEK 9:28 is probably needed for the passive design** (ID created on first load, sent automatically with every result, backfill uploaded automatically). The only exemption that could fit is "necessary for a service the user explicitly requested", and the authorities read it narrowly. Statistics are the standard example of something that is _not_ covered. The game works fully without the ID, which is the test regulators use. Confidence: fairly high on the direction, but no PTS or IMY decision covers a game like this.
3. **Consent is probably not needed for an opt-in feature the player explicitly chose**, such as "join the leaderboard under this nickname", but only for the data that feature strictly needs. This is arguable, not settled. The cheap, safe route is to make the opt-in itself the consent: a clear one-time choice at the point of use, not a cookie banner.
4. **The existing local-only state is outside LEK 9:28 for now**, because it never leaves the device (EDPB para 44). Sending it (the backfill) puts it inside the rule.
5. **A random ID plus results, nicknames and IPs is personal data under the GDPR.** An identifier that singles out one device's player is "identifiable", even if Åkle never learns a name. Only genuinely aggregated pooled stats are anonymous.
6. **A privacy notice is required** the moment the server stores per-player data (GDPR art 13), in Swedish, available before the first submission. Section "Privacy notice" lists what it must say.
7. **Rights Åkle must be able to honour:** access, rectification (nickname), erasure, restriction and objection (plus withdrawal of consent and portability if consent is the basis), within one month and free of charge. Because Åkle has no accounts, the requester can only be identified by the player ID. The design should therefore let a player see their ID and delete or export their data by that ID in the app itself.
8. **Cloudflare's IP handling:** Cloudflare processes IP addresses when serving any request, as a processor under its DPA. Workers Logs can retain client IPs for up to 7 days and are on by default for newly created Workers. Whether the existing assets-only Worker has this on is not visible in the repo and should be checked.

## Source quality and gaps

Primary sources read in full or in the relevant parts:

- LEK text from the Riksdag's data service: [lag (2022:482)](https://data.riksdagen.se/dokument/sfs-2022-482.text) (current consolidated text, includes changes up to SFS 2026:1302)
- [EDPB Guidelines 2/2023 v2.0](https://edpb.europa.eu/system/files/2024-10/edpb_guidelines_202302_technical_scope_art_53_eprivacydirective_v2_en_0.pdf), adopted 7 October 2024
- [WP29 Opinion 04/2012 (WP194)](https://ec.europa.eu/justice/article-29/documentation/opinion-recommendation/files/2012/wp194_en.pdf) on the cookie consent exemption
- [PTS notice of suspected non-compliance to Tele2, 2023-06-26](https://www.pts.se/contentassets/7b02c828f0984bfba1d1614dc666ab1a/underrattelse-tele2-kaktillsyn.pdf) and [PTS's cookie page](https://pts.se/internet-och-telefoni/kakor-cookies/)
- IMY pages: [Personuppgifter](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/introduktion-till-gdpr/personuppgifter/), [De registrerades rättigheter](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/de-registrerades-rattigheter/), [Identifiering](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/de-registrerades-rattigheter/identifiering/)
- [Förordning (2022:511) om elektronisk kommunikation](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/forordning-2022511-om-elektronisk-kommunikation_sfs-2022-511/) (who supervises)
- [Lag (2018:218)](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2018218-med-kompletterande-bestammelser-till_sfs-2018-218/) (Swedish GDPR supplement)
- Cloudflare: [GDPR page](https://www.cloudflare.com/gdpr/introduction/), [Customer DPA](https://www.cloudflare.com/cloudflare-customer-dpa/), [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/), [Durable Objects data location](https://developers.cloudflare.com/durable-objects/reference/data-location/), [D1 data location](https://developers.cloudflare.com/d1/configuration/data-location/)

Gaps, stated plainly:

- **EUR-Lex was unreachable** (it served an anti-bot challenge and I did not work around it). The GDPR articles were read on [gdpr-info.eu](https://gdpr-info.eu/), an unofficial but widely used republication of the official text. ePrivacy art 5(3) is quoted from the EDPB guidelines (footnote 4) and recital 66 of Directive 2009/136/EC from WP194, not from EUR-Lex directly. Re-check any article before relying on exact wording.
- **IMY has no dedicated cookie or "similar technologies" guidance page** that I could find (its cookie page covers only IMY's own site). PTS is the supervisory authority for the cookie rule. The PTS pages and the Tele2 notice are the closest Swedish authority guidance, and neither discusses `localStorage` identifiers or games.
- **CJEU case law** (Planet49 C-673/17 and others) is cited only as quoted in the EDPB and PTS documents. I did not read the judgments.
- **I found no Swedish decision** on a player-ID, leaderboard or stats feature in a small game. The analysis of the exemption below is an application of general guidance, not a precedent.

## 1. Does LEK 9 kap. 28 § apply?

### The rule

Lag (2022:482) om elektronisk kommunikation, 9 kap. 28 § (text as of the consolidated version, quoted exactly):

> Uppgifter får lagras i eller hämtas från en abonnents eller användares terminalutrustning endast om abonnenten eller användaren får tillgång till information om ändamålet med behandlingen och samtycker till den.
>
> Trots att samtycke inte har lämnats är sådan lagring eller åtkomst tillåten som
>
> 1. behövs för överföring av ett elektroniskt meddelande via ett elektroniskt kommunikationsnät, eller
> 2. är nödvändig för tillhandahållande av en tjänst på uttrycklig begäran av användaren eller abonnenten.

It implements art 5(3) of the ePrivacy Directive 2002/58/EC. The directive's exemptions are worded "for the sole purpose of carrying out the transmission of a communication over an electronic communications network, or as strictly necessary in order for the provider of an information society service explicitly requested by the subscriber or user to provide the service" (as quoted in EDPB 2/2023 footnote 4).

Two details matter here:

- **"Samtycke" means the GDPR kind.** LEK 1 kap. 8 § says the words behandling and samtycke in chapters 8 and 9 have the same meaning as in the GDPR. So consent must be freely given, specific, informed and unambiguous (GDPR art 4(11)), by a clear affirmative act.
- **The rule is about the act of storing or reading, not about whether the data is personal.** PTS: "det är själva handlingen att lagra eller hämta information som omfattas. Detta innebär att även andra tekniker än kakor ... omfattas av 9 kap. 28 § LEK" (Tele2 notice, p. 3). EDPB 2/2023 para 6 and 10 say the same: art 5(3) covers "information", not just "personal data".

### Which Åkle operations are in scope

EDPB Guidelines 2/2023 break art 5(3) into "storage" and "gaining of access", and treat them independently (paras 30, 35-39):

| Operation                                                                      | In scope?                                                                                                                                                                                                                                                                                                                       | Source                                                                                                              |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Writing a random ID to `localStorage`                                          | Yes. Storage has no minimum duration or size and does not depend on the medium (paras 36-38).                                                                                                                                                                                                                                   | EDPB paras 35-39                                                                                                    |
| Existing game state in `localStorage` read only by Åkle's own client code      | No, "as long as the information does not leave the device". Browsers using local storage inside the device are expressly mentioned.                                                                                                                                                                                             | EDPB para 44                                                                                                        |
| Client code reading the ID and sending it to the Worker                        | Yes. It is a "gaining of access": the operator's JavaScript instructs the browser to send stored information.                                                                                                                                                                                                                   | EDPB paras 33, 53, 63 ("In the context of 'unique identifier' collection on websites ... Article 5(3) ePD applies") |
| The backfill: reading `akle:history` and saved games and uploading them        | Yes, by the same reasoning. Info that was stored locally, once sent to a server, is accessed.                                                                                                                                                                                                                                   | EDPB paras 44, 53                                                                                                   |
| Each result submission (when its content is derived from locally stored state) | Likely yes, same reasoning. A submission the player triggers explicitly is arguably a user-requested transmission, but the guidelines do not discuss that.                                                                                                                                                                      | EDPB paras 53, 62; inference                                                                                        |
| The server receiving the requester's IP address                                | Only where the IP is used beyond transmission. The guidelines say IP access is in scope where it "originates from the terminal equipment" and is used (para 54-55), and that exemptions are assessed separately (para 56). Ordinary receipt of an IP to answer a request falls under the "transmission" exemption (my reading). | EDPB paras 54-56                                                                                                    |

The consequence worth noting: **today Åkle is outside the rule**, because nothing leaves the device. The global stats feature is what brings Åkle inside it.

Note that the EDPB guidelines "do not address the circumstances under which a processing operation may fall within the exemptions" (para 4). That analysis is left to national guidance, and the Swedish guidance is thin (see gaps above).

## 2. Is the exemption "necessary for a service the user explicitly requested" available?

### The test

WP29 Opinion 04/2012 (still the main interpretive source; PTS's Tele2 notice relies on the same two limbs) says an item must pass two tests at once (section 2.2):

1. The service was explicitly requested: "the user (or subscriber) did a positive action to request a service with a clearly defined perimeter."
2. The storage is strictly needed: "if cookies are disabled, the service will not work." Recital 66 of Directive 2009/136/EC adds that the exemption is limited to "strictly necessary for the legitimate purpose of enabling the use of a specific service explicitly requested". The opinion also says a service can be viewed as "the sum of several functionalities", so the test is applied per functionality.

PTS's own wording: the exemption covers what is needed "för att en tjänst som användaren begär ska fungera", and "Det handlar inte om vilka kakor du tycker är nödvändiga, till exempel samla in statistik" ([PTS cookie page](https://pts.se/internet-och-telefoni/kakor-cookies/)). WP29 section 4.3 says first-party analytics are often considered strictly necessary by site owners "they are not strictly necessary to provide a functionality explicitly requested by the user" because "the user can access all the functionalities provided by the website when such cookies are disabled". The PTS Tele2 notice treats a statistics cookie placed before consent as the suspected violation (the "ADRUM" cookie, notice p. 5-6).

WP29 sections 3.6 and 5 give an example closer to a game: UI customisation choices the user explicitly asked the site to remember (a language flag) can be exempt, but only for the session or a short time unless the user is told clearly that the choice is remembered longer.

### Applying it to each Åkle design choice

| Design choice                                                                                                               | Exemption likely?                            | Reasoning                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ID created on first load, sent automatically with every finished trip so pooled stats can be computed                       | **Probably not**                             | The player asked to play a trip, not to feed pooled statistics. The game and the results screen work without the ID. This resembles analytics (WP29 4.3), the clearest "not exempt" example.                                                                                                                                                                    |
| Same, framed as "the player requested to see global stats / their percentile"                                               | **Weak**                                     | The feature may be requested, but the _persistent ID_ is not strictly needed to show a percentile. A stateless request (send the score, get a percentile) would do. Strict necessity is judged against the ID, not the feature.                                                                                                                                 |
| Backfill of past results, uploaded automatically on first load                                                              | **Probably not**                             | Not requested by the player in any specific sense, and not needed for any functionality the player is using at that moment.                                                                                                                                                                                                                                     |
| Player explicitly chooses a nickname and joins a leaderboard; the ID keeps the entry theirs (rename, delete, no duplicates) | **Arguably yes, for that ID and that entry** | A positive action, a clearly defined service, and an identifier genuinely needed to keep a persistent leaderboard entry. This is an inference. It does not extend to automatically submitting _other_ results, and no authority has ruled on a case like it.                                                                                                    |
| Deduping so a player cannot submit one trip twice                                                                           | **Probably not**                             | Dedupe protects the integrity of the operator's statistics. It is not a functionality the player requested. WP29 4.2 says operator-side purposes such as "click fraud detection, research and market analysis, product improvement and debugging" are not related to a service explicitly requested (said in the advertising context, applied here by analogy). |

Counter-consideration: a small, user-initiated, clearly labelled feature is the best case for the exemption, and the practical enforcement risk for a small hobby game is probably low (my guess; nothing in the sources quantifies it). But the statute makes violation a criminal offence (see section 8) and the opt-in design costs little, so I would not rely on the exemption for the passive design.

### What counts as consent that works

Because LEK 1:8 imports the GDPR meaning, and PTS's page spells out the practice, valid consent needs to be:

- **Informed before the storing or reading:** the purposes must be explained first. PTS lists what to tell: purposes, that consent can be withdrawn at any time, what is stored, whether third parties are involved, how long it is kept, and what type of information is collected ([PTS cookie page](https://pts.se/internet-och-telefoni/kakor-cookies/)). The Tele2 notice (p. 8-9) says that without clear and complete information beforehand, the consent is not valid. It cites Planet49 (C-673/17) para 74.
- **Active and freely given:** "frivilligt, specifikt, informerat och ges aktivt"; no pre-ticked boxes, no consent by inaction, no cookie wall (PTS page). Refusing must be as easy as accepting.
- **Withdrawable at any time**, and as easy to withdraw as to give (PTS page).

This is why a one-time, in-context opt-in screen works well and a site-wide banner is not needed: consent is only needed for the feature that needs it, and declining must leave the game fully playable (which it is today).

Note: the ID must not be created before the player opts in. In particular, generating the ID on first load "in case they opt in later" is storage without consent.

## 3. GDPR: is it personal data?

**Yes, in practice, for the per-player records.** Sources:

- GDPR art 4(1): "any information relating to an identified or identifiable natural person".
- Recital 26: identifiability is judged by "all the means reasonably likely to be used, such as singling out". Pseudonymised data stays personal data "if it could be attributed to a natural person by the use of additional information". Truly anonymous information is outside the GDPR.
- Recital 30: natural persons may be associated with online identifiers provided by their devices, which can leave traces that, combined with unique identifiers and other server information, may be used to create profiles and identify them.
- IMY: "elektroniska identiteter som IP-adresser och cookies, om de kan kopplas till en fysisk person" are personal data, and "information som har kodats, krypterats eller pseudonymiserats" is still personal data if it can be linked to a person with additional information ([IMY: Personuppgifter](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/introduktion-till-gdpr/personuppgifter/)).

Per data item:

| Data                                                                                       | Personal data?                             | Notes                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Random player ID                                                                           | Yes, once stored with a history of results | It singles out one player's activity across sessions. It is pseudonymous at best: the controller holds the ID, so it can attribute everything to it. A name is not needed.                                            |
| Results per ID (guesses, scores, timestamps)                                               | Yes, because linked to the ID              |                                                                                                                                                                                                                       |
| Nickname, shown on a leaderboard                                                           | Yes                                        | Free text. Players may type a real name. Visible to anyone with the shared link, so it is also a disclosure to third parties.                                                                                         |
| IP address                                                                                 | Yes (IMY)                                  | Even when logged only briefly.                                                                                                                                                                                        |
| Pooled aggregates (counts, distributions, percentile buckets) with no way back to a player | Generally not, if truly aggregated         | Anonymous information is outside the GDPR (recital 26). Small pools (a free-play link played by two friends) are a re-identification risk, especially next to a nickname leaderboard. This was not analysed in depth. |

**Uncertainty:** whether an ID that is _only_ in the controller's database, never linked to a name or email, is "identifiable" is argued both ways in the literature. The recital 26 "singling out" language and IMY's cookie example point to yes. The conservative position, and the one used below, is to treat it as personal data.

**Who is the controller?** Åkle's operator. The household exemption, GDPR art 2(2)(c) ("by a natural person in the course of a purely personal or household activity"), is aimed at private use, not a public service run for strangers. I did not read the case law on this, but I see no basis in the text for treating a public hobby site as exempt. Being non-commercial does not matter for applicability.

**Children.** Åkle is a general geography game, so children will likely play it. Two consequences:

- If consent is the GDPR basis, GDPR art 8(1) and Sweden's [lag (2018:218) 2 kap. 4 §](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2018218-med-kompletterande-bestammelser-till_sfs-2018-218/) put the age at 13: below that, consent must come from a holder of parental responsibility. Åkle cannot verify age. Whether art 8 applies to a free game "offered directly to a child" depends on whether the service targets children, and I did not find guidance on that. This is a real uncertainty.
- If legitimate interests is the basis, art 6(1)(f) says the controller's interest does not prevail "where the data subject is a child". The balancing test needs to consider this.
- Either way, free-text nicknames visible to others are the highest-risk element for minors. A fixed nickname generator or a short profanity filter plus a "don't use your real name" hint lowers the risk (a design suggestion, not a legal requirement).

## 4. Lawful basis (GDPR art 6)

The LEK consent requirement and the GDPR lawful basis are separate questions. A site can need consent to touch the device (9:28) and still rely on a different basis for later processing, or the reverse.

Options for each purpose:

| Purpose                                                       | Candidate basis                                              | Comment                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pooled stats, percentile, "top X%"                            | Consent (art 6(1)(a)), or legitimate interests (art 6(1)(f)) | If 9:28 needs consent anyway, using consent for the GDPR too keeps one opt-in and one withdrawal path. Legitimate interests would add an art 21 right to object and an art 13(1)(d) disclosure and still would not remove the 9:28 consent.              |
| Leaderboard with public nicknames                             | Consent, or contract (6(1)(b)), or legitimate interests      | The player explicitly chooses to appear. Consent is the cleanest because the visibility to others is the point and can be withdrawn. Whether "contract" fits a free game's optional feature is debatable. I did not read the EDPB's guidance on 6(1)(b). |
| IP address in transient infrastructure logs and rate limiting | Legitimate interests (security, abuse)                       | Standard for short-lived operational logs. See section 6.                                                                                                                                                                                                |

**Recommendation:** one explicit opt-in covers 9:28 and the GDPR basis for stats and leaderboard. Withdrawing consent also means erasure under GDPR art 17(1)(b), which fits the "delete by ID" design.

## 5. Privacy notice: required, and what it must say

A notice is required as soon as Åkle stores per-player data on a server. GDPR art 13 applies "at the time when personal data are obtained", the information must be concise, transparent and in plain language (art 12(1)), and for 9:28 the player must be told the purpose before consenting.

Art 13(1) and (2) content, mapped to Åkle:

| Required item                                                                        | What Åkle would say                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (1)(a) controller identity and contact details                                       | The operator's name and a working contact address. This implies Åkle needs a real contact channel (a GitHub issue is probably not enough for privacy requests).                                                                                     |
| (1)(c) purposes and legal basis                                                      | Stats and leaderboards; consent (or legitimate interests)                                                                                                                                                                                           |
| (1)(d) legitimate interests, if relied on                                            | Only if (f) is used                                                                                                                                                                                                                                 |
| (1)(e) recipients or categories                                                      | Cloudflare as processor (hosting, Workers, storage). Other players who open a shared link see nicknames and results on its leaderboard.                                                                                                             |
| (1)(f) third-country transfers                                                       | Cloudflare's own statement: transfers from the EEA rely on EU SCCs and the EU-US Data Privacy Framework ([Cloudflare GDPR page](https://www.cloudflare.com/gdpr/introduction/)). The notice should mention this because Cloudflare is a US company. |
| (2)(a) storage period or the criteria for it                                         | A concrete retention rule (see map #184 "Data retention", still open)                                                                                                                                                                               |
| (2)(b) rights to access, rectification, erasure, restriction, objection, portability | Listed, with how to exercise them (see section 7)                                                                                                                                                                                                   |
| (2)(c) right to withdraw consent at any time                                         | If consent is used                                                                                                                                                                                                                                  |
| (2)(d) right to complain to a supervisory authority                                  | IMY (Integritetsskyddsmyndigheten)                                                                                                                                                                                                                  |
| (2)(e) whether providing the data is required                                        | No. It is optional, and the game works without it.                                                                                                                                                                                                  |
| (2)(f) automated decision-making or profiling                                        | None (percentile and ranking are not decisions with legal or similarly significant effects)                                                                                                                                                         |

Also for 9:28 (PTS page): that consent can be withdrawn, what is stored in the browser (a random ID), how long, and that no third party receives it for their own purposes. If art 21 applies (legitimate interests), the right to object must be "explicitly brought to the attention of the data subject" at the latest at first communication (art 21(4)).

Placement: a short "Integritet" page linked from the footer, plus a summary shown at the opt-in point. Language: Swedish, like the UI.

**Observation on the status quo (not part of the question):** Cloudflare already receives visitors' IP addresses when serving the static site, so a minimal notice arguably already applies. I did not analyse whether serving static files without Åkle-side logging triggers art 13 duties for the operator. Adding the notice for stats would cover this.

## 6. IP addresses and what Cloudflare logs mean

### Facts from Cloudflare's documentation

- **Role.** Cloudflare says log metadata is "processed on behalf of our customers" and contains "extremely limited personal data, most often in the form of IP addresses", and that "our customers are fully responsible for their own compliance with applicable law" ([GDPR page](https://www.cloudflare.com/gdpr/introduction/)).
- **DPA.** Under the [Customer DPA](https://www.cloudflare.com/cloudflare-customer-dpa/), Cloudflare is a processor and the customer the controller (clause 2.3). Customer Logs, including IP addresses of end users, are listed in Annex 1 as personal data processed by Cloudflare. The DPA takes effect "from the date on which Customer signed or the parties otherwise agreed to this DPA"; the page does not say whether it applies automatically to every plan. **Check the Åkle account's DPA status in the Cloudflare dashboard.**
- **Workers Logs.** "By default a Worker will emit invocation logs containing details about the request, response and related metadata", including URL, method, headers and `cf` properties. "Logs can retain client IP addresses in headers such as `cf-connecting-ip`." Redaction of cookie and auth/token/key headers is heuristic. Maximum retention is 7 days. Sampling defaults to 100%. "All newly created Workers will come with the observability setting enabled by default"; existing Workers must opt in ([Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)). The repo's [`cloudflare.config.ts`](../../cloudflare.config.ts) declares no observability setting, so whether it is on for the `akle` Worker is unknown from the repo.
- **Data location.** Durable Objects and D1 can be created with an `eu` jurisdiction, but only at creation (D1: "cannot be added or updated after the database exists"), and it "only controls where the database itself runs and persists data", not where Workers run. Cloudflare's docs do not claim this establishes compliance ([D1](https://developers.cloudflare.com/d1/configuration/data-location/), [Durable Objects](https://developers.cloudflare.com/durable-objects/reference/data-location/)).

### What follows

- IP addresses are personal data (IMY). Cloudflare processes them to serve every request regardless of what Åkle does, as the operator's processor. This needs a processor relationship (the DPA) and a mention in the notice.
- **Logging IPs inside Åkle's own storage is a separate processing activity** needing its own purpose, basis and retention. It is not needed for pooled stats, so the minimal design is: do not copy `cf-connecting-ip` into any table, and do not log the player ID.
- **Keep the player ID out of URLs and logged headers.** Workers Logs record the URL and most headers. A secret in a query string would sit in logs for up to 7 days. Send it in a request body or a header named so the redactor catches it (a header name containing `token`, `key` or `auth` is redacted, per the docs), and treat redaction as best-effort.
- Decide deliberately about Workers Logs: turn observability off, lower the sampling rate, or accept the 7-day IP retention and state it in the notice (7 days is the platform maximum and cannot be shortened per the doc).
- Rate limiting by IP is a legitimate-interests use (security and abuse). Using Cloudflare's built-in rate limiting avoids storing IPs yourself.
- For ePrivacy: the IP is received as a normal part of transmission. EDPB 2/2023 only treats IP access as in scope for 5(3) when used (e.g. for tracking) and says exemptions are assessed separately (paras 54-56), so IP-based rate limiting is not what triggers the consent question. The ID is.

## 7. Rights requests and design implications

### Which rights Åkle must honour

GDPR chapter III, as summarised by IMY and read on art 12, 15, 17, 21 ([IMY rights page](https://www.imy.se/verksamhet/dataskydd/det-har-galler-enligt-gdpr/de-registrerades-rattigheter/)):

| Right                  | Applies to Åkle?                         | Notes                                                                                                                                                                              |
| ---------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Information (art 13)   | Yes                                      | Section 5                                                                                                                                                                          |
| Access (art 15)        | Yes                                      | Confirmation, a copy of the data ("in a commonly used electronic form" if asked electronically), plus info on purposes, recipients, retention, rights                              |
| Rectification (art 16) | Yes                                      | At minimum the nickname                                                                                                                                                            |
| Erasure (art 17)       | Yes                                      | Grounds include consent withdrawn (17(1)(b)), objection (17(1)(c)), data no longer necessary (17(1)(a)), and children's data collected for information society services (17(1)(f)) |
| Restriction (art 18)   | Yes, rarely used                         | Not analysed in depth                                                                                                                                                              |
| Portability (art 20)   | Only if the basis is consent or contract | The same export covers it                                                                                                                                                          |
| Objection (art 21)     | Only if legitimate interests is a basis  |                                                                                                                                                                                    |
| Withdraw consent       | If consent is a basis                    | Must be as easy as giving it                                                                                                                                                       |

Procedure (art 12): respond "without undue delay and in any event within one month" (extendable by two months for complex or numerous requests, with notice), free of charge, electronically if requested electronically. The controller must "facilitate the exercise" of rights (art 12(2)).

### The identification problem (art 11)

Åkle has no accounts. The only handle on a player's data is the random ID, which the controller cannot connect to a real person. GDPR art 11 handles exactly this: if the controller's purposes do not require identifying the data subject, it is not obliged "to maintain, acquire or process additional information in order to identify the data subject for the sole purpose of complying with this Regulation". Where the controller can show it cannot identify the person, it must inform them "if possible", and arts 15 to 20 "shall not apply except where the data subject ... provides additional information enabling his or her identification" (art 11(2)). IMY's identification page adds that requiring more identifying data than needed is not allowed and that methods must make rights easy to exercise (art 12(2) and 12(6)).

For Åkle this resolves cleanly: **the player ID is the additional information.** Whoever presents the ID is, for these purposes, the data subject.

### Design implications

1. **Show the ID in the app** (for example a "Mitt spelar-ID" line in an Integritet or Inställningar view), so a player can quote it in a request or use it in a self-service action. If the ID only lives in `localStorage` with no way to see it, access requests cannot be honoured.
2. **Self-service erasure:** a "Radera mina data" action that calls the Worker with the ID and removes the player's rows (results, nickname, leaderboard entries), then removes the local ID. This is the easiest way to meet art 17 and art 12(2), and it doubles as consent withdrawal. It needs to cascade to everything keyed by the ID, including backfilled results and leaderboard rows.
3. **Self-service export:** an endpoint that returns a player's rows as JSON, covering access (art 15) and portability (art 20). It can sit behind the same ID.
4. **Treat the ID as a bearer secret.** Anyone holding it can export or delete that player's data, so it needs high entropy (a full random UUID, not a short code), and **it must never appear in shared links, leaderboard payloads or URLs.** Leaderboards should show a separate, non-secret public handle or just the nickname and result. This also keeps the ID out of Workers Logs.
5. **Nickname rectification:** a way to rename. Leaderboards read the current nickname, so a rename is retroactive.
6. **Document what cannot be honoured.** If the player cleared their browser storage or changed device, the ID is gone, and under art 11 Åkle can say it cannot identify the data. The notice should say so ("om du rensar webbläsaren kan vi inte längre hitta dina uppgifter"). This is also a reason for a retention rule that deletes orphaned player rows after a period of inactivity (storage limitation, art 5(1)(e); an open item on map #184).
7. **Pooled aggregates vs per-player rows.** If aggregates are computed on the fly from per-player rows, erasure is automatic. If aggregates are stored as counts, they are anonymous (recital 26) and can stay after erasure, but the stats drift unless recomputed. Pick one deliberately. Keeping per-player rows for dedupe and leaderboards means they exist anyway.
8. **A contact channel** for requests that cannot use the self-service path (and for the art 13(1)(a) controller contact).
9. **Lazy ID creation and opt-in** (section 2): no ID until the player opts in. Declining must leave the game fully usable. Withdrawal removes the ID locally and deletes server data.
10. **The backfill is its own opt-in step.** It sends data that has sat in `localStorage` for months, and it is the clearest case of access that no requested functionality needs. Offer it explicitly ("Ladda upp mina tidigare resultat"), not silently on first load.
11. **Records of processing (art 30).** The small-organisation exemption in art 30(5) does not apply where "the processing is not occasional", and a running service is not occasional. A short written record (purposes, categories, recipients, retention, security measures) is cheap insurance. I did not find guidance on whether a hobby project is expected to keep one, so this is cautious.
12. **Data minimisation** (art 5(1)(c)): collect only the result fields needed, do not store IPs, do not store user agents, keep nicknames short and plain text.

## 8. Enforcement, for scale

- **9:28 is supervised by PTS** (Post- och telestyrelsen), the tillsynsmyndighet under the electronic communications ordinance. From **1 January 2027** it becomes **Digitaliseringsmyndigheten** (förordning (2022:511) 5 §, new wording). PTS has been running cookie supervision since October 2022 and sent Tele2 a notice under 11 kap. 5 § LEK in 2023.
- **Penalty:** violating 9:28 is a crime: "Den som med uppsåt eller av oaktsamhet lagrar eller hämtar uppgifter i strid med 9 kap. 28 § ska dömas till böter ... Om det rör sig om ringa fall utgör gärningen dock inte brott" (13 kap. 2 § second paragraph). The sanction-fee provisions in 12 kap. 1 § do not list 9:28. Whether a given Åkle breach would be a "ringa fall" is a judgement I cannot make.
- **GDPR** is supervised by IMY (Integritetsskyddsmyndigheten), with powers in art 58 as referred to in dataskyddslagen 6 kap. 1 §. Players can complain to IMY (art 13(2)(d)).

## 9. Open questions that this research cannot settle

- Whether any authority would accept the "explicitly requested service" exemption for a leaderboard ID. No decision found either way. The opt-in-as-consent design sidesteps this.
- Whether children's use triggers the parental-consent rule (art 8, 13 years in Sweden), and what Åkle should do about it, given it cannot verify age.
- Whether the minimal Cloudflare-side IP processing of the existing static site already requires a notice.
- Whether the Åkle Cloudflare account is covered by the Customer DPA, and whether Workers observability is currently on. Both are checkable in the dashboard.
- Whether anonymised small pools (a free-play link with a handful of players) are truly anonymous.
- Exact art 6 basis for the leaderboard (consent vs contract vs legitimate interests). Consent is the recommendation, not a legal conclusion.

## Recommended shape (input to the PRD, not a decision)

A design that stays on the safe side of every point above:

1. No ID and no upload by default; the game works as it does today.
2. A clear one-time opt-in in the result view ("Delta i global statistik och topplistor"), with a short Swedish explanation and a link to the full notice. The opt-in is the 9:28 consent and the GDPR consent. Declining or ignoring it changes nothing in the game.
3. On opt-in: create the random ID, then offer the backfill as a separate explicit choice.
4. Settings entry to show the ID, change the nickname, export and delete, and withdraw (which does all of the deletion).
5. Server stores only ID, result fields and nickname. No IP, user agent or ID in logs. Retention rule for inactive IDs.
6. Public leaderboards show nickname and result only, never the secret ID.
7. An "Integritet" page in Swedish covering the art 13 list, with a contact address.
8. Check Cloudflare: DPA status, Workers observability setting, `eu` jurisdiction for storage at creation time.

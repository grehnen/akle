# Optional accounts own a player

Players want their stats and streak on more than one device, and leaderboards among friends. Both need an identity that outlives a browser's storage, which the per-device player ID of [ADR 0009](./0009-results-api-on-the-worker-with-d1.md) isn't. So a player can now create an account, with an email address and a username. Playing never needs one, and a device without one sends and stores what it did before.

- **An account owns one `players` row.** Its ID hash is random, so no player ID can stand for it. All its results hang on that row, so boards, pools, export and expiry work as for any player, and deleting the row deletes the account and everything it has.
- **A device is a player or an account, never both.** Signing in merges the device's player into the account's: where both have a result the account's own stays, a daily trip both have counts once, and the player ID is recorded as claimed so it can't be used again. From then on the device names the account in a header, which the session cookie must match. A mismatch is a 401, so a tab that still shows one account can't act on another.
- **A result finished as an account counts for that account or nobody.** Only _Slå ihop_ moves one to another account. So signing out waits until every result is sent. If something can't be sent, the player is told and may sign out all the same, so a failing server holds nobody. _Fortsätt utan konto_ after a lost session warns in the same way. What is then left is marked as never to be sent. Deleting an account with nothing set aside leaves the device's statistics as its own, free to be sent again, as withdrawing does; a marker without any name makes the next sign-in ask before merging them.
- **An unfinished daily trip follows the device, not the account.** That is a deliberate exception to the rule above. With nothing set aside it stays after _Logga ut_ and _Fortsätt utan konto_, as the statistics do, because the next to play is normally the same person, and it counts for whoever finishes it. Another account that signs in is always asked first, even when the trip is all there is on the device, unless its day was over before the page was opened, as it can't be finished then. Unfinished free-play trips and itineraries stay in the device's lists in the same way, without a question.
- **The first result counts, for an account as for everyone else,** and for an account that is the first to reach it. The same rule goes for the leaderboards and for the synced personal stats, so the two agree. An account's devices can each finish the same trip before they sync, and which one counts then depends on which came online first. We accept that: nothing else can order them, as synced history has no times and a device's clock can't be trusted. The gain is that replaying a trip whose answer is known, in another browser, improves nothing once a result is in. Playing it first somewhere that sends nothing still works, as it does without an account.
- **A username is unique among accounts only; a Smeknamn may equal it.** At first a new Smeknamn couldn't be someone's username. That didn't stop whoever had the name before the account did, and leaderboards showed the two alike. Now they underline usernames instead, except among friends, where everyone has an account. So that the underline can't be typed, no name may have a letter with a line below it.
- **Synced history is its own table.** Personal stats cover trips no pool ever accepted, and need the emoji line, which results don't keep. Only finished daily trips sync.
- **The history decides which game of a daily trip counts.** Results and history arrive in requests of their own, and either can fail. So a daily result an account sends is stored in its history in the same transaction, and counts only if the history then has that very game. A merge likewise drops a result when the history has another game of the trip, even one that counts for nobody or for another account it was merged from. A merged player's history comes just after the merge: until it does, another device's game of the same trip isn't taken in.
- **The email address is never stored,** only its SHA-256. Every address the server needs is one the player has just typed. The hash is still personal data: whoever can read the database and already knows an address can check for it. It also means Åkle can't warn anyone before an account expires, or show which address an account uses.
- **There are no secret keys.** Login codes, session tokens and passkey challenges are random and stored as hashes, so there is nothing to create, rotate or leak.
- **Own login code, with SimpleWebAuthn for passkeys.** Emailed codes and sessions are a few hundred lines on the D1 database already there. WebAuthn's parsing and signatures aren't worth writing by hand. The library loads only inside the passkey handlers, so a fault in it can't stop the game's requests.
- **Stand-ins for the login email are chosen at build time.** The dev server prints codes, and a PR preview keeps them in the preview database, where only the maintainer can read them. Neither is in a production bundle, which `bun run stand-ins:check` verifies. Production without a sender has accounts closed.

## What bounds abuse

Asking for a code sends an email, which costs money and can bother a stranger. **The bounds that hold are the caps in D1:** 5 codes an hour and 10 a day per address, 250 an hour and 1,000 a day for everyone. They are checked in the statement that stores the code, so parallel requests can't slip past. A code allows 5 attempts and works only in the browser that asked. The zone's WAF rule also limits all of `/api/*` per IP address in production.

On top, each running copy of the Worker counts login requests per IP address in memory. That stops a simple loop from one address and no more, but it stores nothing about IP addresses.

**There is deliberately no Cloudflare rate-limiting binding.** We had one, set to 60 requests a minute per player. Measured in production on 2026-12-21, about 200 requests from single player IDs in about a minute, all through one Cloudflare location, were all answered 200 and never 429, so [PR #248](https://github.com/grehnen/akle/pull/248) removed it. A limit that seems to exist but doesn't is worse than none. Measure it before bringing it back.

What remains: someone with many addresses can use up the day's 1,000 codes and stop everyone from logging in by email. Signed-in devices, passkeys and the game keep working.

## Considered Options

- **The better-auth library:** covers more than we need, and brings its own schema and a secret to look after.
- **Passwords or other login providers:** passwords need storing and resetting, and a provider learns who plays.
- **The best result for accounts:** doesn't depend on the order the devices come online, but lets an account holder replay a trip in another browser until the result is good.
- **The earliest received of two results at a merge:** fairer to a device that sent its results before the account existed, but the history has no times to go by, so stats and leaderboards could disagree.
- **Storing the address, encrypted or not:** would allow a warning before expiry, for a secret to look after or addresses to lose.
- **Turnstile, or a stored, keyed hash of the IP address:** stronger against floods. Turnstile means a third-party script and a secret, the hash means storing data about IP addresses. Reconsider if abuse ever reaches the cap for everyone.

## Consequences

- Whoever can read an address's mail can get into its account. The address can't be changed.
- Deleting an account needs a login from the last 10 minutes. While accounts are closed no code is sent, so an account without a passkey can then be deleted only by hand ([runbook](../runbook.md#closing-accounts)).
- Deleting an account empties its login codes' rows instead of deleting them, so they still count towards the caps for everyone. Otherwise signing up and deleting in a loop would send mail without end.
- Usernames are unique by a folded form, so a change to the folding needs every stored key worked out again.

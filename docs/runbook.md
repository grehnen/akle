# Maintainer runbook

Åkle has no admin API, so the maintainer opens and closes accounts, and handles data requests and abusive players, by hand, the last two with SQL run on the D1 databases through the [`cf` CLI](https://developers.cloudflare.com/cf/) (`wrangler` isn't installed; `cf d1 query` replaces `wrangler d1 execute`). The schema is in [`migrations/`](../migrations/), and [`src/server/runbook.test.ts`](../src/server/runbook.test.ts) runs every statement here against it, so keep the two in step: a change to the commands below needs a matching change to the test.

## Handling a request by email

A player can email the address in the privacy notice (`CONTACT_MAILBOX` and `CONTACT_DOMAIN_LABELS` in [`src/ui/PrivacyNotice.tsx`](../src/ui/PrivacyNotice.tsx), kept apart so scrapers can't find the address) and ask for an export, a deletion or both. They may have lost their device, be unable to log in, or not manage it themselves. Answer within one month of receiving it.

1. Find out what identifies them:
   - **A player ID in the email** is enough by itself, as only that player's device has it. [Work out its hash](#from-a-player-id).
   - **An account** goes by its email address, and [the sender must be confirmed first](#confirming-who-asks). Then [find it by the address](#from-an-email-address).
   - **Neither:** nothing can be found. The server has no names, and of an account's address only a hash. Tell the player what you need. A Smeknamn or username proves nothing, as everyone sees it on the leaderboards.
2. [Export](#export), [delete](#delete) or both, exporting first.
3. Reply, attaching the export if they asked for one, and say what was done.
4. Delete the whole email thread: their request, your messages and the export, from the inbox, sent mail and trash, plus `akle-export.json` on your machine. The privacy notice promises it.
5. Add one line to the request log, which has no ID, hash, name or email address in it: the date received, the request type and the date handled, such as `2027-02-03 export+delete 2027-02-05`. Keep the log privately, not in this repo, which is public.

### Confirming who asks

**The From address can be forged**, so a request from an account's address doesn't show that its owner sent it. Before looking anything up for an account:

1. Write a **new message** to the address the account is said to have. Don't press Reply, which may go to another address (Reply-To).
2. Say which request you got, that you will carry it out once they answer, and that they can ignore the message if it wasn't them. Don't say whether there is an account.
3. Wait for an answer that quotes your message. Without one, do nothing. A second email that only repeats the request isn't an answer.
4. Send an export to that address and no other.

Someone who can no longer read mail at the address can't be confirmed this way. If they are still signed in on a device they can export at `/konto` themselves, but deleting there, or changing the address, needs a new login, so a passkey if not the mail. Don't change the address for them: nothing shows that the account is theirs. Never ask for a login code, and never act on one.

## Before you start

Run the commands from the repo root, signed in to Cloudflare with `cf` on an account that can edit D1. Pick the database: production for players' requests and abuse, the preview database only to reset it.

```sh
database="$(bun --eval 'import { DATABASE_IDS } from "./src/server/databases.ts"; console.log(DATABASE_IDS.production)')"
```

When a `--sql` holds several statements, `cf d1 query` sends them as one batch, which D1 commits as one transaction: either all of them take effect or none does.

## Working out the hash

Every player is one row in `players`, and its `id_hash` is what the commands below call `$hash`.

### From a player ID

The database never holds a player ID, only its hash: the SHA-256 of the ID in lowercase, as lowercase hex. Work it out from the ID in the email:

```sh
id='<player ID from the email>'
hash=$(printf %s "$id" | tr 'A-F' 'a-f' | sha256sum | cut -d' ' -f1)
```

A player ID is a UUID (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`, hex digits). If the email's ID isn't one, ask the player to copy it again from _Din data_.

An ID that was merged into an account has no row of its own any more. Check whether this one was:

```sh
bunx cf d1 query "$database" --sql "SELECT COUNT(*) AS merged FROM claimed_players WHERE player_hash = '$hash';"
```

If it says 1, the results belong to an account now, and an old player ID gives no right to it. Tell the player so, and that the request must come from the account's address.

### From an email address

An account has a player of its own, with a random hash. The database holds only the SHA-256 of the account's address, in the form login uses (`normalizeEmailAddress`). Paste the address at the prompt, so that nothing in it is run by the shell:

```sh
IFS= read -r address
email_hash=$(address="$address" bun --eval 'import { normalizeEmailAddress } from "./src/server/accounts/emailAddress.ts"; import { sha256Hex } from "./src/server/crypto.ts"; const address = normalizeEmailAddress(process.env.address ?? ""); if (!address) throw new Error("Not an email address"); console.log(await sha256Hex(address));')
bunx cf d1 query "$database" --sql "SELECT player_hash, nickname AS username, last_seen
FROM accounts JOIN players ON id_hash = player_hash WHERE email_hash = '$email_hash';"
hash='<player_hash of the account>'
```

No row means no account has that address. The player may have changed it at `/konto`, and only the address the account has now finds it, so ask whether they have another. The address may still have asked for a login code in the last few days, whose row holds the same hash until the daily cleanup.

## Export

Everything stored under the hash. For a player without an account that is the `players` row (first and last seen, Smeknamn) and every result row, the same data _Exportera_ in _Din data_ downloads; the account queries then come back empty.

```sh
bunx cf d1 query "$database" --sql "SELECT * FROM players WHERE id_hash = '$hash';
SELECT * FROM daily_results WHERE player_hash = '$hash' ORDER BY trip_number, scoring_version;
SELECT * FROM trip_results WHERE player_hash = '$hash' ORDER BY received_at, pool_key;
SELECT * FROM itinerary_results WHERE player_hash = '$hash' ORDER BY received_at, pool_key;
SELECT * FROM accounts WHERE player_hash = '$hash';
SELECT * FROM history_entries WHERE account_id = (SELECT id FROM accounts WHERE player_hash = '$hash') ORDER BY trip_number;
SELECT * FROM passkeys WHERE account_id = (SELECT id FROM accounts WHERE player_hash = '$hash') ORDER BY created_at;
SELECT created_at, authenticated_at, renewed_on, expires_at FROM sessions WHERE account_id = (SELECT id FROM accounts WHERE player_hash = '$hash') ORDER BY created_at;
SELECT created_at, expires_at, attempts, verified_at, used_at FROM login_codes WHERE email_hash = (SELECT email_hash FROM accounts WHERE player_hash = '$hash') ORDER BY created_at;
SELECT player_hash FROM claimed_players WHERE account_id = (SELECT id FROM accounts WHERE player_hash = '$hash') ORDER BY player_hash;
SELECT created_at, (SELECT nickname FROM accounts JOIN players ON id_hash = player_hash WHERE accounts.id = friend_id) AS username FROM friendships WHERE account_id = (SELECT id FROM accounts WHERE player_hash = '$hash') ORDER BY created_at;
SELECT created_at, declined_at, (SELECT nickname FROM accounts JOIN players ON id_hash = player_hash WHERE accounts.id = from_id) AS username FROM friend_requests WHERE to_id = (SELECT id FROM accounts WHERE player_hash = '$hash') ORDER BY created_at;
SELECT created_at, (SELECT nickname FROM accounts JOIN players ON id_hash = player_hash WHERE accounts.id = to_id) AS username FROM friend_requests WHERE from_id = (SELECT id FROM accounts WHERE player_hash = '$hash') AND created_at > 0 ORDER BY created_at;
SELECT token, expires_at FROM friend_invites WHERE account_id = (SELECT id FROM accounts WHERE player_hash = '$hash');
SELECT * FROM profile_visibility WHERE account_id = (SELECT id FROM accounts WHERE player_hash = '$hash');" > akle-export.json
```

For an account this has the same data as its own export at `/konto`, plus the times and attempts of the login codes sent to its current address, which the notice says can be had by email. Both have the requests the player declined (`created_at` is `0` here, and `sentAt` is `null` there, once the sender has taken one back), and an invite link that has run out, until the daily cleanup.

Both leave out:

- The hashes of session cookies, login codes and login IDs.
- An attempt to add a passkey that is under way, which is a hash and a time and lasts five minutes.
- **That another player declined a request.** It reads as if it still waited, and one the player then took back isn't listed, though its row is kept. Leave it so: that they declined is theirs to tell.

Send `akle-export.json` with the reply, then delete it. Times such as `received_at` and `created_at` are milliseconds since 1970 (UTC), `pool_key` is the free-play or itinerary link's payload, and `1`/`0` are yes/no. If every list is empty, nothing is stored under that hash: it was never sent, has been erased, was merged into an account, or expired: after 12 months unseen, or two years for an account.

## Delete

The same erasure as _Lämna global statistik_, or as _Radera kontot_ for an account: the `players` row with its name and every result row, in one transaction. Deleting an account's row takes the account with it: its sessions, passkeys, history, friends, requests, invite link and choices of who sees its profile. Its login codes are emptied rather than deleted, so that they still count towards the caps on sent codes; the daily cleanup removes them. The daily trips' counts in `daily_histogram` stay, as anonymous numbers ([ADR 0009](adr/0009-results-api-on-the-worker-with-d1.md)).

```sh
bunx cf d1 query "$database" --sql "UPDATE login_codes SET email_hash = '', used_at = coalesce(used_at, unixepoch() * 1000)
WHERE email_hash = (SELECT email_hash FROM accounts WHERE player_hash = '$hash');
DELETE FROM daily_results WHERE player_hash = '$hash';
DELETE FROM trip_results WHERE player_hash = '$hash';
DELETE FROM itinerary_results WHERE player_hash = '$hash';
DELETE FROM players WHERE id_hash = '$hash';"
```

Run the export's queries again to check that every list is now empty.

- **A player ID** stays on the player's device if they still have it: anything it sends later starts a new record under the same hash, so tell them to tap _Lämna global statistik_ there, or clear the site's data, if they get the device back.
- **An account's** devices are signed out, but each keeps its statistics until the site's data is cleared. A passkey also stays on the player's device or in their password manager, where only they can remove it.
- **Cloudflare** keeps an address it couldn't deliver to on a suppression list. For an account, look for the address under Email Service → Email Sending → **Suppressions** and remove it if it's there. The Activity log also shows recipients and can't be cleared.

D1 Time Travel can still restore deleted rows for up to 30 days (the backups the privacy notice mentions). Restoring production to an earlier point would bring back every player erased since, and the request log holds no IDs to erase them again, so don't restore production across an erasure.

## Finding a player by Smeknamn

An abusive player is found by the hash, worked out from their ID if you have it, or by the name shown on a leaderboard, which is a username for an account and a Smeknamn for anyone else. A username is unique among accounts, but players without one may have the same name as their Smeknamn, so the query lists every player with that exact name, whether they have an account, and how many results each has stored; pick the one the report is about.

```sh
nickname='<name as shown on the leaderboard>'
bunx cf d1 query "$database" --sql "SELECT id_hash, nickname, first_seen, last_seen,
  EXISTS (SELECT 1 FROM accounts WHERE player_hash = id_hash) AS has_account,
  (SELECT COUNT(*) FROM daily_results WHERE player_hash = id_hash) AS daily_results,
  (SELECT COUNT(*) FROM trip_results WHERE player_hash = id_hash) AS trip_results,
  (SELECT COUNT(*) FROM itinerary_results WHERE player_hash = id_hash) AS itinerary_results
FROM players WHERE nickname = '$nickname';"
hash='<id_hash of the player>'
```

Neither kind of name can contain `'`, so it's safe inside the quotes.

## Renaming an account

For an offensive username on an account that otherwise plays fairly. With `$hash` set, choose a neutral name of 2–24 letters and digits:

```sh
username='<new username>'
username_key=$(username="$username" bun --eval 'import { usernameKey } from "./src/engine/usernameKey.ts"; console.log(usernameKey(process.env.username ?? ""));')
bunx cf d1 query "$database" --sql "UPDATE accounts SET username_key = '$username_key' WHERE player_hash = '$hash';
UPDATE players SET nickname = '$username' WHERE id_hash = '$hash' AND EXISTS (SELECT 1 FROM accounts WHERE player_hash = '$hash');"
```

It fails with nothing changed if another account has the name. The leaderboards show the new name at once, and the player's devices after their next sync. Links to the profile under the old name stop working. The player can change it again, so [remove the account](#removing-an-abusive-player) if they go back to the old one.

## Removing an abusive player

For a player who floods the pools with fake results or keeps an offensive name. Unlike a deletion, this also takes their daily results out of the counts, the one time anything subtracts from `daily_histogram`: each daily result counted one in its trip's row (Perfekt, +0 … +8, 1 ifrån, 2 ifrån or 3+ ifrån, the outcome worked out as the `daily_results_count_in_histogram` trigger in [`migrations/0001_players_and_daily_results.sql`](../migrations/0001_players_and_daily_results.sql) does), and one in that row's results with hints if it used any. Rows left at zero are removed, so the counts end as if the player's daily results had never been sent. Then their result rows go, taking them off every leaderboard, and their `players` row with the name and, for an account, the account with everything it has.

With `$hash` set, from the ID or from the name above, export first if you want a record of what was removed, then:

```sh
bunx cf d1 query "$database" --sql "UPDATE daily_histogram
SET results = daily_histogram.results - removed.results,
  results_with_hints = daily_histogram.results_with_hints - removed.results_with_hints
FROM (
  SELECT trip_number, scoring_version,
    CASE
      WHEN perfect = 1 THEN 'Perfekt'
      WHEN won = 1 THEN '+' || extra
      WHEN away >= 3 THEN '3+ ifrån'
      ELSE away || ' ifrån'
    END AS outcome,
    COUNT(*) AS results,
    SUM(hints_used > 0) AS results_with_hints
  FROM daily_results WHERE player_hash = '$hash'
  GROUP BY trip_number, scoring_version, outcome
) AS removed
WHERE daily_histogram.trip_number = removed.trip_number
  AND daily_histogram.scoring_version = removed.scoring_version
  AND daily_histogram.outcome = removed.outcome;
DELETE FROM daily_histogram WHERE results = 0;
UPDATE login_codes SET email_hash = '', used_at = coalesce(used_at, unixepoch() * 1000)
WHERE email_hash = (SELECT email_hash FROM accounts WHERE player_hash = '$hash');
DELETE FROM daily_results WHERE player_hash = '$hash';
DELETE FROM trip_results WHERE player_hash = '$hash';
DELETE FROM itinerary_results WHERE player_hash = '$hash';
DELETE FROM players WHERE id_hash = '$hash';"
```

It all runs in one transaction, and the subtraction reads the very rows the deletes then remove, so running it twice subtracts nothing the second time. The player's device keeps its ID: if it sends again, its results start a new record and count again, and you'll need to repeat this. Someone whose account was removed can likewise create a new one with the same address: nothing blocks an address.

## Opening accounts

Accounts are open while `LOGIN_EMAIL_SENDER` in [`src/accounts/loginEmailSender.ts`](../src/accounts/loginEmailSender.ts) is set. While it is `null`, nothing in the game leads to them and no code can be sent.

Steps 2–4 were done on 2026-12-30 for `akle.grehn.net`, and a test email from it reached an inbox. To open accounts again after [closing](#closing-accounts) them, steps 1, 6 and 7 are enough. For another domain or Cloudflare account, do them all:

1. **Approve the texts** a player agrees to: the privacy notice at `/integritet` and the sign-up at `/konto`. Each account stores the notice's date (`LAST_CHANGED` in [`src/ui/privacyNoticeDate.ts`](../src/ui/privacyNoticeDate.ts)), so it must be the day the wording last changed.
2. **Check that the Cloudflare account has Workers Paid.** On the free plan, mail goes only to addresses verified in the account. Paid includes 3,000 emails a month, then $0.35 per 1,000.
3. **Onboard a sending subdomain.** Cloudflare dashboard → Compute → Email Service → Email Sending → Onboard Domain: `akle.grehn.net`. The records Cloudflare lists for sending all go on names below it, such as `cf-bounce.akle.grehn.net`, so none should touch the site's own; check the list before adding them. **Never `grehn.net` itself:** other mail is sent from it, and spam reports about login codes could then count against that mail too. DNS can take up to a day, but usually takes minutes.
4. **Turn off email preview** for that domain: its Settings → _Enable email preview_. It's on for new domains, and keeps every message, with its address and login code, readable in the dashboard for about a week. The privacy notice says messages aren't kept.
5. **Mind the daily sending quota.** Åkle's own cap is 1,000 codes a day, but Cloudflare gives new senders a lower quota that it doesn't publish and raises over time. If the Activity log shows sends refused for it, [ask for a higher one](https://developers.cloudflare.com/email-service/platform/limits/). Players who meet either limit are told to try again later.
6. **Set the sender** in a PR of its own, and merge it:

   ```ts
   export const LOGIN_EMAIL_SENDER: LoginEmailSender | null = {
     address: "inloggning@akle.grehn.net",
     name: "Åkle",
   };
   ```

   A test accepts only an address on a subdomain of `grehn.net`. The deploy gives the Worker its email binding, which needs no extra token permission. The deploy doesn't check the domain: if step 3 isn't done, it succeeds and sending fails.

7. **Try it** on [akle.grehn.net/konto](https://akle.grehn.net/konto): create your own account, check that the email arrives and isn't marked as spam, add a passkey, log out and log in with it. The Activity log under Email Sending shows what became of each message. It keeps the address and the subject line, which has the code, for about a month, and the privacy notice says so.

If codes don't arrive, [close accounts](#closing-accounts) again while you look into it. The game isn't affected either way.

## Closing accounts

Set `LOGIN_EMAIL_SENDER` back to `null` in a PR and merge it, or revert the PR that opened them. Then:

- The icon is gone and `/konto` says accounts aren't open, except on devices that are signed in.
- Nobody can ask for or use a login code, create an account or change an account's address.
- **Signed-in devices keep working:** they sync, count and show friends as before. Nothing is deleted, but unused accounts still expire after two years.
- **A signed-out player can't get back in,** as nothing leads them to the login.
- **Deleting an account or adding a passkey needs a login from the last 10 minutes,** which without codes takes a passkey the player already has. Everyone else must email, so watch the mailbox and [handle requests by hand](#handling-a-request-by-email). If accounts are to stay closed, tell players how before you close them.

The sending domain can stay onboarded: without the binding nothing is sent. Opening again is step 6 above.

## Resetting the preview database

Every PR preview shares one database, and each preview deploy applies its own branch's [`migrations/`](../migrations/) to it. When two open PRs both change the schema, the second one's migrations meet the first one's tables, and its deploy fails or its preview misbehaves. Reset the database, then deploy the preview you want again. Preview rows are test data, so nothing is lost that matters.

Point `$database` at the **preview** database, never production:

```sh
database="$(bun --eval 'import { DATABASE_IDS } from "./src/server/databases.ts"; console.log(DATABASE_IDS.preview)')"
```

List the tables (`_cf_` tables are D1's own and can't be dropped):

```sh
bunx cf d1 query "$database" --sql "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY name;"
```

Drop them all, each table before the ones it refers to, and `d1_migrations` last, so the migrations run again from the first. The list below is `main`'s schema, plus the table a preview keeps its login codes in: add any other table the listing shows, such as one an open PR created.

```sh
bunx cf d1 query "$database" --sql "DROP TABLE IF EXISTS preview_login_outbox;
DROP TABLE IF EXISTS friend_invites;
DROP TABLE IF EXISTS friend_requests;
DROP TABLE IF EXISTS friendships;
DROP TABLE IF EXISTS history_entries;
DROP TABLE IF EXISTS claimed_players;
DROP TABLE IF EXISTS passkey_challenges;
DROP TABLE IF EXISTS passkeys;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS login_codes;
DROP TABLE IF EXISTS profile_visibility;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS daily_results;
DROP TABLE IF EXISTS trip_results;
DROP TABLE IF EXISTS itinerary_results;
DROP TABLE IF EXISTS daily_histogram;
DROP TABLE IF EXISTS players;
DROP TABLE IF EXISTS d1_migrations;"
```

List the tables again to check none is left, then re-run the _Deploy preview_ job of the PR whose preview you want (Actions → the PR's latest CI run → Re-run jobs), which applies its migrations to the empty database before deploying. The other PR's preview breaks until its own next deploy, which applies its migrations on top; if the two schemas still clash, reset again whenever you switch between them.

# Maintainer runbook

Åkle has no admin API, so the maintainer handles data requests and abusive players by hand, with SQL run on the D1 databases through the [`cf` CLI](https://developers.cloudflare.com/cf/) (`wrangler` isn't installed; `cf d1 query` replaces `wrangler d1 execute`). The schema is in [`migrations/`](../migrations/), and [`src/server/runbook.test.ts`](../src/server/runbook.test.ts) runs every statement here against it, so keep the two in step: a change to the commands below needs a matching change to the test.

## Handling a request by email

A player who has lost their device, or can't use _Din data_, can email their saved player ID to the address in the privacy notice (`CONTACT_MAILBOX` and `CONTACT_DOMAIN_LABELS` in [`src/ui/PrivacyNotice.tsx`](../src/ui/PrivacyNotice.tsx), kept apart so scrapers can't find the address) and ask for an export, a deletion or both. Answer within one month of receiving it.

1. [Work out the hash](#working-out-the-hash) from the ID in the email.
2. [Export](#export), [delete](#delete) or both, exporting first. Without an ID nothing can be found: the server knows no names or email addresses, so tell the player only the ID identifies their data.
3. Reply, attaching the export if they asked for one, and say what was done.
4. Delete the whole email thread: their request, your reply and the export, from the inbox, sent mail and trash, plus `akle-export.json` on your machine. The privacy notice promises emails with an ID are deleted once answered.
5. Add one line to the request log, which has no ID, hash, name or email address in it: the date received, the request type and the date handled, such as `2027-02-03 export+delete 2027-02-05`. Keep the log privately, not in this repo, which is public.

## Before you start

Run the commands from the repo root, signed in to Cloudflare with `cf` on an account that can edit D1. Pick the database: production for players' requests and abuse, the preview database only to reset it.

```sh
database="$(bun --eval 'import { DATABASE_IDS } from "./src/server/databases.ts"; console.log(DATABASE_IDS.production)')"
```

When a `--sql` holds several statements, `cf d1 query` sends them as one batch, which D1 commits as one transaction: either all of them take effect or none does.

## Working out the hash

The database never holds a player ID, only its hash: the SHA-256 of the ID in lowercase, as lowercase hex. Work it out from the ID in the email:

```sh
id='<player ID from the email>'
hash=$(printf %s "$id" | tr 'A-F' 'a-f' | sha256sum | cut -d' ' -f1)
```

A player ID is a UUID (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`, hex digits). If the email's ID isn't one, ask the player to copy it again from _Din data_.

## Export

Everything stored under the hash: the `players` row (first and last seen, Smeknamn) and every result row, the same data _Exportera_ in _Din data_ downloads.

```sh
bunx cf d1 query "$database" --sql "SELECT * FROM players WHERE id_hash = '$hash';
SELECT * FROM daily_results WHERE player_hash = '$hash' ORDER BY trip_number, scoring_version;
SELECT * FROM trip_results WHERE player_hash = '$hash' ORDER BY received_at, pool_key;
SELECT * FROM itinerary_results WHERE player_hash = '$hash' ORDER BY received_at, pool_key;" > akle-export.json
```

Send `akle-export.json` with the reply, then delete it. `received_at` is milliseconds since 1970 (UTC), `pool_key` is the free-play or itinerary link's payload, and `1`/`0` are yes/no. If every list is empty, nothing is stored under that ID: it was never sent, has been erased, or expired after 12 months unseen.

## Delete

The same erasure as _Lämna global statistik_: the `players` row with its Smeknamn and every result row, in one transaction. The daily trips' counts in `daily_histogram` stay, as anonymous numbers ([ADR 0009](adr/0009-results-api-on-the-worker-with-d1.md)).

```sh
bunx cf d1 query "$database" --sql "DELETE FROM daily_results WHERE player_hash = '$hash';
DELETE FROM trip_results WHERE player_hash = '$hash';
DELETE FROM itinerary_results WHERE player_hash = '$hash';
DELETE FROM players WHERE id_hash = '$hash';"
```

Run the export's queries again to check that every list is now empty. The ID stays on the player's device if they still have it: anything it sends later starts a new record under the same hash, so tell them to tap _Lämna global statistik_ there, or clear the site's data, if they get the device back.

D1 Time Travel can still restore deleted rows for up to 30 days (the backups the privacy notice mentions). Restoring production to an earlier point would bring back every player erased since, and the request log holds no IDs to erase them again, so don't restore production across an erasure.

## Finding a player by Smeknamn

An abusive player is found by the hash, worked out from their ID if you have it, or by the Smeknamn shown on a leaderboard. Names need not be unique, so the query lists every player with that exact name, with how many results each has stored; pick the one the report is about.

```sh
nickname='<Smeknamn as shown on the leaderboard>'
bunx cf d1 query "$database" --sql "SELECT id_hash, nickname, first_seen, last_seen,
  (SELECT COUNT(*) FROM daily_results WHERE player_hash = id_hash) AS daily_results,
  (SELECT COUNT(*) FROM trip_results WHERE player_hash = id_hash) AS trip_results,
  (SELECT COUNT(*) FROM itinerary_results WHERE player_hash = id_hash) AS itinerary_results
FROM players WHERE nickname = '$nickname';"
hash='<id_hash of the player to remove>'
```

A Smeknamn can't contain `'`, so it's safe inside the quotes.

## Removing an abusive player

For a player who floods the pools with fake results or keeps an offensive Smeknamn. Unlike a deletion, this also takes their daily results out of the counts, the one time anything subtracts from `daily_histogram`: each daily result counted one in its trip's row (Perfekt, +0 … +8, 1 ifrån, 2 ifrån or 3+ ifrån, the outcome worked out as the `daily_results_count_in_histogram` trigger in [`migrations/0001_players_and_daily_results.sql`](../migrations/0001_players_and_daily_results.sql) does), and one in that row's results with hints if it used any. Rows left at zero are removed, so the counts end as if the player's daily results had never been sent. Then their result rows go, taking them off every leaderboard, and their `players` row with the Smeknamn.

With `$hash` set, from the ID or from the Smeknamn above, export first if you want a record of what was removed, then:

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
DELETE FROM daily_results WHERE player_hash = '$hash';
DELETE FROM trip_results WHERE player_hash = '$hash';
DELETE FROM itinerary_results WHERE player_hash = '$hash';
DELETE FROM players WHERE id_hash = '$hash';"
```

It all runs in one transaction, and the subtraction reads the very rows the deletes then remove, so running it twice subtracts nothing the second time. The player's device keeps its ID: if it sends again, its results start a new record and count again, and you'll need to repeat this.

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
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS daily_results;
DROP TABLE IF EXISTS trip_results;
DROP TABLE IF EXISTS itinerary_results;
DROP TABLE IF EXISTS daily_histogram;
DROP TABLE IF EXISTS players;
DROP TABLE IF EXISTS d1_migrations;"
```

List the tables again to check none is left, then re-run the _Deploy preview_ job of the PR whose preview you want (Actions → the PR's latest CI run → Re-run jobs), which applies its migrations to the empty database before deploying. The other PR's preview breaks until its own next deploy, which applies its migrations on top; if the two schemas still clash, reset again whenever you switch between them.

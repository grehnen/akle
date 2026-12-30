# The akle Worker replays results and stores them in D1

Global stats and leaderboards need a server, so Åkle is no longer a static, client-only app. The `akle` Worker that serves the app gains an API under `/api/*`, backed by a D1 database. The app sends the game (guesses, hints, give-up, timestamps), never its outcome, and the Worker replays it with the same engine and graph versions the app uses. We chose this over trusting a reported outcome so every stored result is consistent with the rules; it doesn't prove the result is honest, because the schedule and the graph ship to every player.

[ADR 0010](./0010-optional-accounts-own-a-player.md) adds optional accounts. What it changes here is marked below; for a device without an account everything still holds.

The API is an add-on. When it's down or blocked, every trip still plays and personal stats still work.

- **Same Worker, TypeScript, shared engine.** Server code lives in `src/server/` and imports the engine directly. The schedule and the graph versions, without their shapes, are bundled into the Worker, so the app and the server agree within a deploy. Only `/api/*` runs Worker code; pages and assets stay static and free.
- **One way in.** `POST /api/results` takes a list: one item for a finished game, many for a backfill, each answered as accepted, duplicate or rejected. `GET /api/daily/<number>` returns a pool's counts, from which the app works out the percentile. Every daily trip and free-play link has a leaderboard route under `/api/boards/`, each free-play link its counts under `/api/pools/`, and `/api/player` exports and deletes a player's data. `PUT /api/player/nickname` sets the Smeknamn, creating the player's row if missing: 200 with the cleaned name, 400 for a rules break, 422 for a blocklisted name. `DELETE /api/player/nickname` clears it with a 204. Board replies carry the caller's `nickname`. The player ID travels in a header, never in a URL; a device signed in to an account sends the account's ID in another header instead, and `/api/player` refuses it.
- **Errors say whether to retry.** Any 4xx except 429 means never; 429 and 5xx mean later.
- **One table per kind:** `daily_results`, `trip_results` and `itinerary_results`. They hold calculated values only; the submitted game is thrown away.
- **Triggers keep the counters, and the counts are permanent.** The daily distribution is pre-counted in `daily_histogram`, so reads don't grow with the pool. A trigger on `daily_results` adds on insert, because a D1 batch can't branch, so a duplicate never counts. Nothing subtracts for a player without an account: when a player's rows are deleted, by leaving or by expiry, their daily results stay in the counts as anonymous numbers. Leaving keeps the device's daily sent markers, so a rejoin backfills only free-play and itinerary saved games and a daily result is never counted twice. Merging a player into an account takes away the count of every daily trip both had ([ADR 0010](./0010-optional-accounts-own-a-player.md)). The one other exception is manual: removing a spamming player by hand subtracts their daily rows from the counts before deleting them, so a flood of fake results doesn't stay forever.
- **Free-play pools are counted as they're read.** They're small, so they need no triggers, and unlike the daily counts they follow their players: a deleted player's results leave the distribution as they leave the leaderboard.
- **Daily leaderboards rank by the server's clock last.** Results equal in outcome and hints rank by when the server received them, never by the device's clock, so a result sent late, from an offline device or in a backfill, ranks as finished late. A player who leaves and rejoins is off the daily leaderboards they were on, since their daily results are never sent again.
- **Players expire after a year.** Any request carrying the player ID updates its last seen, at most once a day. A daily Cron Trigger deletes every player last seen more than 12 months ago, with all their result rows and their nickname. One that an account owns is kept for two years ([ADR 0010](./0010-optional-accounts-own-a-player.md)).
- **Databases are created by hand, in the EU jurisdiction,** which can't be changed afterwards, and bound by ID. Production has its own database; all PR previews share a second one.
- **Migrations run in CI before the deploy, and only add.** Each must work with the Worker version already live, so removing a column takes two deploys. An emergency rollback restores an older Worker but never the database.

## Considered Options

- **Trusting the outcome the app reports:** far less server code, but anyone could post any score. Daily results backfilled from history are the exception: they have no guesses, so they only get plausibility checks and are flagged. They are ranked all the same: leaving them out left past trips' leaderboards nearly empty beside their distributions.
- **A server in Rust:** measured on a 20-trip itinerary in Cloudflare's local runtime, cold. Today's engine took 13 ms for typical games, against 1.3 ms in TypeScript with a better route search and 1.1 ms in Rust with the same search. The gain is in the algorithm, and Rust would mean a second copy of the rules that must always match the app's.
- **One Durable Object per pool:** isolates previews on its own, but a backfill becomes hundreds of object calls and queries across pools are lost.
- **A database per PR preview:** full isolation, but CI would have to create, migrate and delete one for every PR.
- **Lowering the counts when a player is deleted:** pools would only ever hold current players, but past pools would shift as players leave or expire, and a rejoin would count every old daily result twice unless the device kept its daily markers anyway.

## Consequences

- The Worker runs on Workers Paid. On the Free plan's 10 ms of CPU per request, a submission needed a cap on its total guesses, and a long itinerary couldn't be ranked; Paid lifted that cap. The body size limit now bounds the guesses one request replays: the largest itinerary takes about 60 ms, and a CPU limit of 1 s caps what any request can cost.
- A change to the engine changes what the server accepts. The score rules are frozen when global stats launch, and each row records its scoring version.
- PRs share preview rows, and two PRs that both change the schema can conflict; the fix is to reset the preview database.
- Both deploy tokens need D1 edit permission ([ADR 0005](./0005-separate-preview-cloudflare-token.md)).

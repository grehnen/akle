# Which Cloudflare store fits global stats and leaderboards

Research for [#185](https://github.com/grehnen/akle/issues/185), part of the [global stats map (#184)](https://github.com/grehnen/akle/issues/184). Docs read on 2026-12-14. Every number below comes from the linked Cloudflare page; numbers marked **estimate** are my arithmetic from stated assumptions, and **inference** marks a conclusion the docs do not state outright.

## Recommendation

**Use D1 as the single store.** Keep one result row per player per pool (idempotent, so the backfill can be retried), plus pre-aggregated histogram counters per pool, all updated in one `db.batch()`. Leaderboards are indexed `ORDER BY ... LIMIT` queries on the same database.

**Stay on the Workers Free plan.** The expected audience is at most 50 players, and at that size even the worst case fits: if all 50 backfill on the same day, they write about 90k of the 100k rows allowed per day (estimate, see [Capacity](#capacity-estimate)). Move to the **Workers Paid plan ($5/month)** if the audience grows past about 50 players, because the free write allowance runs out at roughly 55 full backfills in one day. Keep the histograms from day one even though 50 players don't need them: they double the rows written per result, but they keep reads flat as the audience grows, so scaling up later is a plan change, not a schema change.

For previews, bind a **separate D1 database** when `isPreview` is true in `cloudflare.config.ts`. Previews bound to the same `database_id` share rows, so isolation is something we have to set up, not something we get for free.

**Runner-up: one SQLite-backed Durable Object per pool.** It isolates previews automatically and gives strongly consistent counters, but makes the backfill a fan-out of hundreds of object calls per player and loses cross-pool queries. Choose it instead if zero-ops preview isolation matters more than backfill simplicity.

**Ruled out:** KV (write limits, eventual consistency) and Workers Analytics Engine (sampled estimates, 3-month retention). Neither can be the source of truth for counters or rankings.

## Comparison

|                        | D1                                                                     | Durable Objects (SQLite)                                                    | KV                                                                  | Analytics Engine                                           |
| ---------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| Free tier              | 5M rows read/day, 100k rows written/day, 5 GB                          | same row allowances, 100k requests/day, 5 GB                                | 100k reads/day, **1,000 writes/day**                                | 100k data points/day, 10k queries/day                      |
| Paid                   | 25B reads + 50M writes/month included, then $0.001 / $1.00 per million | same rows rates, plus 1M requests/month included then $0.15/M, and duration | 10M reads, 1M writes/month included, then $0.50 / $5.00 per million | 10M points + 1M queries/month included, **not billed yet** |
| Counters               | atomic SQL (`n = n + 1`), serialised per database                      | atomic, serialised per object, strongly consistent                          | no atomic ops, 1 write/s per key                                    | sampled, approximate                                       |
| Rankings               | indexed SQL                                                            | indexed SQL, per object only                                                | no                                                                  | no (estimates only)                                        |
| Preview isolation      | **manual**: bind a different database                                  | **automatic** per Preview                                                   | **manual**: bind a different namespace                              | **manual**: different dataset name                         |
| Fit with `akle` Worker | one `bindings.d1(...)` plus SQL migrations                             | one `exports.durableObject(...)` and one binding                            | trivial binding, wrong semantics                                    | trivial binding, wrong semantics                           |

## The existing setup

- `cloudflare.config.ts` declares an assets-only Worker `akle` with `workersDev: true` and `previewUrls: true`. Production deploys with `cf deploy`, previews with `cf previews deploy` (`.github/workflows/ci.yml`). [docs/adr/0005](../adr/0005-separate-preview-cloudflare-token.md) records that both deploys use a token scoped to _Workers Scripts: Edit_.
- `cf` config: bindings go in `worker.env` using builders such as `bindings.d1`, `bindings.kv`, `bindings.analyticsEngineDataset` and `bindings.durableObject`. [cf config reference](https://developers.cloudflare.com/cf/projects/cloudflare-config/). The defining type file (`@cloudflare/config` `public-*.d.mts`) shows `d1({ id?, name?, dev? })`, `analyticsEngineDataset({ name? })` and `kv()`. Entries set to `false`, `null` or `undefined` are omitted, so bindings can be conditional.
- Durable Object classes are declared under `exports` with `exports.durableObject({ storage: "sqlite" })` and bound with `bindings.durableObject({ worker, exportName })` (type definitions of `@cloudflare/config`).
- The config function receives `{ isPreview, mode }`. "Programmatic configuration does not merge environment blocks": return one complete config per mode. [cf config reference](https://developers.cloudflare.com/cf/projects/cloudflare-config/)
- Static assets stay free and unlimited. Only requests that reach the Worker script bill as Worker requests, and requests matching `run_worker_first` count even when an asset exists. On the free plan, `run_worker_first` requests get a 429 once limits are exceeded, so only API paths should be routed to the Worker. [Static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- Installed tooling note: the main checkout's `node_modules` has `cf` beta.20 and `@cloudflare/config` 0.28.0, while `package.json` pins beta.29. The type facts above come from the older install and need a recheck against beta.29.

## Store by store

### D1

- **Limits.** 500 MB per database and 5 GB per account on free, 10 GB per database on paid. 50 queries per Worker invocation on free, 1,000 on paid. 100 bound parameters per query, 100 KB per statement, 30 s per query. Each database is single-threaded and processes one query at a time, so "a 1 ms average query allows at most 1,000 queries per second". A `db.batch()` counts as one query toward the invocation limit. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- **Pricing.** Free: 5M rows read/day, 100k rows written/day, 5 GB. Paid: 25B reads and 50M writes per month included, then $0.001 and $1.00 per million. Storage $0.75/GB-month after 5 GB. Rows read count rows scanned, not rows returned, and a write that touches an indexed column adds a row written for the index. On free, hitting a daily limit makes D1 return errors until 00:00 UTC. [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- **Consistency.** A batch runs "in order in one SQLite transaction and commits them together", all or nothing. [D1 Worker API](https://developers.cloudflare.com/d1/worker-api/d1-database/) Writes always go to the primary. Read replicas exist through the Sessions API (sequential consistency, replicas "may be arbitrarily out of date") and add no cost. [Read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/) We do not need replicas at this scale.
- **Fit.** Two writes (result row, counter upsert) fit one atomic batch, which makes a retried backfill safe with `INSERT ... ON CONFLICT DO NOTHING` on `(pool, device)`. Migrations are SQL files applied with `cf d1 migrations apply <DATABASE_ID>`, compatible with Wrangler's bookkeeping table. [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)
- **Gaps.** The docs give no write throughput figure, only the one-query-at-a-time model. Hot counter rows (everyone finishing today's daily trip increments the same few rows) serialise, which should be fine at tens of writes per second but needs a load test.

### Durable Objects (SQLite backend)

- **Limits.** Unlimited objects, soft limit of 1,000 requests/s per object, 10 GB per object (the docs' FAQ says 1 GB on free, which conflicts with the table). Free plan supports only the SQLite backend. [DO limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
- **Pricing.** Free: 100k requests/day, 5M rows read/day, 100k rows written/day, 5 GB. Paid: 1M requests/month included then $0.15/M, duration 400,000 GB-s/month included, rows read/written at the same rates as D1, stored data $0.20/GB-month after 5 GB. [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- **Consistency.** Each object has "its own private, transactional, and strongly consistent storage" and runs single-threaded. [Storage](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/) Cloudflare says "do not create a single 'global' Durable Object that handles all requests"; the natural shard here is one object per pool (daily trip, free-play link, itinerary link). [Rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)
- **Previews.** Cloudflare "automatically provisions a new Durable Object namespace and storage for each Preview"; state is deleted with the Preview. Classes stay at the top level of config. [Resources and isolation](https://developers.cloudflare.com/workers/previews/resources/), [Previews configuration](https://developers.cloudflare.com/workers/previews/configuration/)
- **Costs of the model.** The backfill touches up to ~450 distinct pools per player, so it becomes ~450 object calls instead of a few batches. The subrequest page defines a subrequest as a Fetch call or a call "to Cloudflare services like R2, KV, or D1" and does not say whether Durable Object stub calls count; the free limit is 50 per invocation, paid 10,000. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/#subrequests) Each object also has to run its own schema migration (the docs show `blockConcurrencyWhile()` in the constructor), and queries across pools (for example a player's history) are impossible without a second store. A Durable Object request counts toward the 100k/day free request limit.

### KV

- **Free tier:** 1,000 key writes/day. Paid: 1M writes/month then $5.00/M; 1 write per second per key. [KV pricing](https://developers.cloudflare.com/kv/platform/pricing/), [KV limits](https://developers.cloudflare.com/kv/platform/limits/)
- **Consistency:** eventually consistent; other locations can show changes "up to 60 seconds or more" later, and the docs say KV is not ideal where atomic operations are needed. A key updated "tens or hundreds of times per second" is a poor fit and the page points to Durable Objects. [How KV works](https://developers.cloudflare.com/kv/concepts/how-kv-works/)
- **Verdict:** no atomic increments, no ranking. The only plausible use is a read cache of finished pools, which this scale does not need.

### Workers Analytics Engine

- Up to 250 data points per invocation, 20 blobs, 20 doubles and 1 index (96 bytes) per point, data kept three months. [Limits](https://developers.cloudflare.com/analytics/analytics-engine/limits/)
- Results are sampled estimates, not exact counts: "Unique counts of fields outside your index may be inaccurate" and "you cannot be sure of retrieving any individual record". [Sampling](https://developers.cloudflare.com/analytics/analytics-engine/sampling/)
- Querying is a SQL API call with an `Account Analytics Read` API token, not a binding. [Get started](https://developers.cloudflare.com/analytics/analytics-engine/get-started/) Pricing: 10M writes and 1M queries/month on paid, "currently, you will not be billed". [Pricing](https://developers.cloudflare.com/analytics/analytics-engine/pricing/)
- **Verdict:** wrong tool for a leaderboard, an exact win rate or idempotent backfill. At most useful for operational metrics (submissions per hour).

## Capacity (estimate)

Assumptions for both tables: results cost about 4 rows written each (result row, its unique-index entry, histogram bucket upsert, total upsert); a full backfill is about 450 results per player (the ticket's "hundreds of daily trips plus 100 free-play plus 50 itineraries"); each finish reads one pool histogram (~30 rows) and, for free-play or itinerary, one leaderboard (~100 rows).

### Expected audience: at most 50 players

| Quantity                        | Estimate                                                      | Compared with free plan           |
| ------------------------------- | ------------------------------------------------------------- | --------------------------------- |
| Launch-day backfill, worst case | all 50 players back-fill the same day: 50 x 1,800 = ~90k rows | 100k rows written/day (90%, once) |
| Steady-state writes             | ~5 finishes per player-day: 50 x 5 x 4 = ~1k rows/day         | 100k rows written/day (1%)        |
| Reads                           | 50 x 5 x ~130 = ~33k rows/day                                 | 5M rows read/day (under 1%)       |
| Worker API requests             | a few dozen per player-day                                    | 100k requests/day (1-2%)          |
| Storage                         | ~22k result rows plus histogram rows                          | 500 MB per database               |
| Monthly bill                    | $0                                                            |                                   |

The free plan covers this. If a launch day overshoots, D1 returns errors until 00:00 UTC; because submissions are idempotent per `(pool, device)`, the client can retry the remaining batches the next day with no double counting. Free-plan limits that shape the backfill: at most 50 D1 queries per Worker invocation, where a `db.batch()` counts as one query ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)), and 10 ms of CPU per invocation ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)). So send the backfill as a few batched requests rather than one result per query.

### Scaling reference: 20,000 daily players

| Quantity                                                             | Estimate                                                                                         | Compared with                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Steady-state writes                                                  | 20k finishes x 4 = ~80k to 100k rows/day, ~3M/month                                              | free 100k/day (at the limit), paid 50M/month (6%)                                      |
| One full backfill                                                    | 450 x 4 = ~1,800 rows                                                                            | free allowance exhausted by ~55 backfilling players per day; paid allowance by ~27,000 |
| Reading a pool                                                       | ~30 histogram rows                                                                               | trivial                                                                                |
| Percentile via `COUNT(*)` over a result index instead of a histogram | up to pool size rows per finish: 20k x 20k = ~400M rows/day, ~12B/month                          | half the paid read allowance, and 80x the free daily one                               |
| Worker API requests                                                  | ~3 per player-day (submit, pool, leaderboard)                                                    | free 100k/day covers ~30k players before backfill traffic                              |
| Monthly bill at this scale                                           | $5 base plus overage from backfill: 100k full backfills = 180M rows, ~$130 of write overage once | most players will have far fewer than 450 results                                      |

This scale needs the Workers Paid plan. The `COUNT(*)` row above is why histograms are kept from day one: at 50 players a `COUNT(*)` over at most 50 rows would cost nothing, but at this scale it would eat half the paid read allowance.

Consequences for the design, whichever store wins: pre-aggregate histograms and update them in the same transaction as the result row; upload backfill in batches; make submissions idempotent per `(pool, device)`; and consider capping or skipping the oldest daily entries to bound the one-off write cost. Daily trips that never get a leaderboard only need the result row for idempotency, not for ranking.

## Preview isolation

- **D1:** "Two Previews sharing the same `database_id` share rows". Isolation means binding previews to a different database, for example `isPreview ? bindings.d1({ id: PREVIEW_DB }) : bindings.d1({ name: "akle-stats" })`. One shared preview database is cheap but concurrent PRs share rows and schema; a database per PR needs create, migrate and delete steps in CI and the preview cleanup workflow. The docs say to "apply migrations before deploying the Preview". [Resources and isolation](https://developers.cloudflare.com/workers/previews/resources/), [Previews configuration](https://developers.cloudflare.com/workers/previews/configuration/)
- **Token scope (inference):** ADR 0005's tokens are _Workers Scripts: Edit_. Creating or migrating D1 databases from CI likely needs a D1 edit permission as well (the read replication page names `D1:Edit` for its REST call). Unconfirmed; check when the preview job is built.
- **Durable Objects:** isolated automatically and deleted with the Preview, with no extra CI.
- **KV and Analytics Engine:** shared unless you bind a different namespace or dataset name.
- The Preview limit is 100 per Worker on free and 500 on paid; the least recently deployed Preview is deleted when it is reached. [Previews](https://developers.cloudflare.com/workers/previews/)

## Trade-offs of the recommendation

- **For D1:** exact counters and rankings from plain SQL; atomic batch for result plus counter; backfill is a few batches; cross-pool queries stay possible (personal stats, abuse checks, retention jobs); standard migrations through `cf d1 migrations`; the 10 GB database limit is far above expected data.
- **Against D1:** preview isolation is manual and a design decision of its own (shared preview database vs one per PR); every database serialises queries, so a viral day needs a load test; there is no documented write throughput number; past about 50 players, the free plan cannot absorb a day of backfills.
- **If Durable Objects are chosen instead:** previews isolate for free and counters are naturally per pool, but expect 450-call backfill fan-out, per-object migrations, no cross-pool SQL and more difficult inspection and ops.

## Open items to verify before building

1. Whether `cf` beta.29 auto-provisions a D1 database by `name` on deploy or needs `cf d1 create` first. The cf docs fetched do not say, and `D1BindingOptions.id` is "not required" in the types.
2. D1 write throughput on a hot counter row, by a load test at peak (for example 20k finishes in an hour). Not needed at 50 players; do it before scaling up.
3. Whether Durable Object stub calls count toward the subrequest limit (matters only for the runner-up).
4. D1 create/migrate permission needed in the preview token (see ADR 0005).
5. Recheck type-level facts against `cf` 1.0.0-beta.29, since only beta.20 was installed locally.
